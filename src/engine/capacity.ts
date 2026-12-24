/**
 * 추가 과제 여력 (fix-batch-2, D44): 지금 인력의 남은 참여율로 새 과제에 인건비를 최대 얼마까지 편성할 수 있는지.
 * 시뮬레이션이다. 입력 데이터는 바꾸지 않는다(순수 함수).
 *
 * 사람 × 달마다 (명세 F2)
 * 1. 제외 판정(한 달에 사유 1개, 이 순서): 입사 전·퇴사 후 → 휴직(계상 제외 휴직, 출산전후휴가는 월 지급액이 있으면 계산)
 *    → 3책5공(산입일 때만: 가상 과제를 더하면 동시수행·책임 과제 상한 초과) → 여유 0% → 여유 부족(여유 < 최소 참여율)
 *    3책5공에는 참여율 미정 배정도 센다. 계산기 '잔여'의 [3책5공 상한]도 같은 함수(limitReached)의 결과다.
 * 2. 여유 = 월 상한 − 그 달 다른 과제의 월 계상률(금액 기준, 외부 과제 포함). 검증(RATE_OVER)과 같은 값을 쓴다.
 *    참여율 미정 배정은 0%로 본다(계산기 '잔여'와 같음, D58). 미정이 정해지면 줄어들 수 있어 '미정 없는 인원만 합계'를 함께 낸다.
 * 3. 사용 가능 참여율 = min(여유, 사람별 최대 참여율), 0.01% 단위 내림
 * 4. 금액: 가상 과제와 사람별 가상 배정만 담은 임시 데이터를 기존 엔진(computeCostLines·computeCells)으로 계산.
 *    급여 이력·월 중 계산·반올림·출산전후휴가 지급액이 실제 계상과 같다. 급여 이력이 없는 달은 [연봉 미입력] 0원.
 * 5. 재원: engine/suggest.ts의 제안(공고일·신규채용 인정 기간·기업 유형)
 *
 * 같은 규칙을 새로 만들지 않는다: 월 판정(cost.ts), 3책5공 개수·상한(validate.ts), 연차 분할(periods.ts)을 그대로 쓴다.
 */
import type { Assignment, CapacityScenario, Dataset, FundSource, Person, Project, RulePreset, YearMonth } from '../domain/types';
import { monthRange, ymOf } from '../domain/yearMonth';
import { resolvePreset } from '../rules';
import { computeCells, EMPTY_SUMMARY, sumCells, type CostSummary } from './aggregate';
import { applyRounding, computeCostLines, computeExcludedMonths, computeUndecidedMonths, isAfterResign, isBeforeHire, leaveAt, rateToBp } from './cost';
import { splitAgreement } from './periods';
import { suggestFundSource } from './suggest';
import { computePersonMonthRates, countLimitedProjects, strictestLimits, type PersonMonthRate } from './validate';

/** 가상 과제의 id (실제 과제와 겹치지 않는 값) */
export const CAPACITY_PROJECT_ID = '__capacity__';

/** 새 과제 기본값 (D38·D40): 일할, 천 원 · 구간 행별 절사 */
export const CAPACITY_DEFAULTS = { partialMonth: 'daily', roundingOverride: { unit: 1000, position: 'row' } } as const;

/** 제외 사유 (이름표 순서 = 판정 순서). noSalary는 판정 뒤 금액만 0원 */
export type CapacityReason = 'beforeHire' | 'afterResign' | 'leave' | 'limit' | 'noHeadroom' | 'lowHeadroom' | 'noSalary';

export const CAPACITY_REASON_LABEL: Record<CapacityReason, string> = {
  beforeHire: '입사 전',
  afterResign: '퇴사 후',
  leave: '휴직',
  limit: '3책5공',
  noHeadroom: '여유 0%',
  lowHeadroom: '여유 부족',
  noSalary: '연봉 미입력',
};

export const CAPACITY_REASONS: readonly CapacityReason[] = ['beforeHire', 'afterResign', 'leave', 'limit', 'noHeadroom', 'lowHeadroom', 'noSalary'];

/** 화면 고정 안내 (명세 F2) */
export const CAPACITY_NOTICE =
  '최대 편성 가능액은 남은 참여율을 모두 쓴다고 가정한 이론상 상한입니다. 참여율은 실제 업무 비중으로 정해야 합니다(고시 제65조②). 기존 인력의 인건비는 현물로만 계상할 수 있습니다(고시 제65조④, 신규채용·전문연구사업자 등 예외 제외).';

/** 이미 닿은 3책5공 상한: 지금 과제 수 (닿지 않은 쪽은 없음) */
export interface LimitReached {
  /** 동시수행 과제 수. 새 과제에 참여할 수 없음 */
  concurrent?: number;
  /** 책임 과제 수. 새 과제의 연구책임자가 될 수 없음 */
  pi?: number;
}

/** 과제를 하나 더하면 3책5공 상한을 넘는지. 추가 과제 여력의 [3책5공] 제외와 계산기 '잔여'의 [3책5공 상한]이 함께 쓴다 (D58) */
export function limitReached(counts: { concurrent: number; pi: number }, limits: { maxConcurrent: number; maxPI: number }): LimitReached | undefined {
  const out: LimitReached = {
    ...(counts.concurrent + 1 > limits.maxConcurrent ? { concurrent: counts.concurrent } : {}),
    ...(counts.pi + 1 > limits.maxPI ? { pi: counts.pi } : {}),
  };
  return out.concurrent === undefined && out.pi === undefined ? undefined : out;
}

export interface CapacityMonth {
  month: YearMonth;
  /** 여유 (bp, 1% = 100). 음수면 0 */
  headroomBp: number;
  /** 사용 가능 참여율 (bp). 제외된 달은 0 */
  usableBp: number;
  /** 제외 사유 (금액 0) */
  reason?: CapacityReason;
  /** 그 달 다른 과제만으로 이미 닿은 3책5공 상한 (가상 과제의 산입 여부와 관계없음) */
  limit?: LimitReached;
  /** 그 달 금액(원 미만 버림, 월별 여력 줄용 참고치) */
  amount: number;
}

export interface CapacityPerson {
  personId: string;
  name: string;
  position: string;
  /** 가상 과제 기간 중 다른 과제의 동시수행 과제 수 최댓값 (3책5공 산입 기준) */
  concurrent: number;
  /** 연구책임자로 지정했는지 */
  pi: boolean;
  /** 가상 과제 기간에 참여율 미정 배정이 있음 (0%로 보고 계산) */
  undecided: boolean;
  months: CapacityMonth[];
  /** 합계 금액 (가상 과제 반올림 적용, 셀의 합) */
  amount: number;
  fundSource: FundSource;
  /** 재원 제안 근거 (현금-신규채용일 때) */
  fundReason?: string;
}

export interface CapacityYear {
  year: number;
  start: string;
  end: string;
  total: CostSummary;
}

export interface CapacityTarget {
  target: number;
  available: number;
  /** available − target (음수 = 부족, 양수 = 남음) */
  diff: number;
}

export interface CapacityResult {
  /** 계산에 쓴 가상 과제 (기간 → 연차 분할, 기본값 채움) */
  project: Project;
  months: YearMonth[];
  persons: CapacityPerson[];
  total: CostSummary;
  /** 미정 없는 인원만 합계: 미정이 정해져도 줄지 않는 보수적인 값 */
  decidedOnly: CostSummary;
  /** total에 금액이 들어 있는 참여율 미정 인원 수 */
  undecidedCount: number;
  byYear: CapacityYear[];
  /** 월별 여력 줄: 달마다 전체 사용 가능 금액 (원 미만 버림 참고치. 천 원·구간 행별 등은 합계와 다를 수 있음) */
  monthly: { month: YearMonth; amount: number }[];
  /** 제외 인원 목록: 사유별 (판정 순서), 사람마다 해당 달 */
  excluded: { reason: CapacityReason; persons: { personId: string; name: string; months: YearMonth[] }[] }[];
  targets?: { cash?: CapacityTarget; inKind?: CapacityTarget };
}

/**
 * 실제 과제로 등록 (명세 F6): 가상 과제 → 과제 1개 + 고른 사람의 배정.
 * - 기본(fill = false): 사람마다 재직 달(입사 전·퇴사 후 제외) 전체에 참여율 0% 배정 1건. 참여율은 사용자가 정한다.
 * - fill = true('사용 가능 참여율로 채우기'): 사용 가능 참여율이 같은 연속된 달마다 배정 1건(0%인 달은 넣지 않음).
 * 가상 과제 첫·마지막 달은 가상 과제의 시작·종료일을 그대로 쓴다(월 중 시작·종료). 역할은 연구책임자 지정에 따름,
 * 재원은 여력 계산의 제안값. 반영 뒤에는 일반 과제와 같이 검증한다.
 */
export function scenarioToProject(
  s: CapacityScenario,
  r: CapacityResult,
  opts: { projectId: string; personIds: readonly string[]; fill: boolean; newId: () => string },
): { project: Project; assignments: Assignment[] } {
  const project: Project = { ...r.project, id: opts.projectId, code: '', name: s.name };
  const first = r.months[0];
  const last = r.months.at(-1);
  const startOf = (m: YearMonth) => (m === first ? s.start : m);
  const endOf = (m: YearMonth) => (m === last ? s.end : m);
  const chosen = new Set(opts.personIds);
  const assignments: Assignment[] = [];
  for (const p of r.persons) {
    if (!chosen.has(p.personId)) continue;
    const base = { personId: p.personId, projectId: opts.projectId, role: p.pi ? ('PI' as const) : ('member' as const), fundSource: p.fundSource };
    if (!opts.fill) {
      const employed = p.months.filter((m) => m.reason !== 'beforeHire' && m.reason !== 'afterResign');
      if (employed.length === 0) continue;
      assignments.push({ id: opts.newId(), ...base, start: startOf(employed[0]!.month), end: endOf(employed.at(-1)!.month), rate: 0 });
      continue;
    }
    let run: { start: YearMonth; end: YearMonth; bp: number } | undefined;
    const flush = () => {
      if (run && run.bp > 0) assignments.push({ id: opts.newId(), ...base, start: startOf(run.start), end: endOf(run.end), rate: run.bp / 100 });
      run = undefined;
    };
    for (const m of p.months) {
      if (run && run.bp === m.usableBp) run.end = m.month;
      else {
        flush();
        run = { start: m.month, end: m.month, bp: m.usableBp };
      }
    }
    flush();
  }
  return { project, assignments };
}

/** 가상 과제 → 계산용 과제. 기간이 잘못됐으면 연차 없음 */
export function scenarioProject(s: CapacityScenario): Project {
  return {
    id: CAPACITY_PROJECT_ID,
    code: '(가상 과제)',
    name: s.name,
    agency: '',
    periods: splitAgreement(s.start, s.end) ?? [],
    rulePresetId: s.rulePresetId,
    projectType: 'rnd',
    countsTowardLimit: s.countsTowardLimit,
    ...(s.announceDate ? { announceDate: s.announceDate } : {}),
    partialMonth: s.partialMonth ?? CAPACITY_DEFAULTS.partialMonth,
    roundingOverride: s.roundingOverride ?? { ...CAPACITY_DEFAULTS.roundingOverride },
  };
}

/** 기간 중 한 번이라도 재직하는 사람 (입사 ≤ 종료월, 퇴사 ≥ 시작월) */
function employedDuring(p: Person, first: YearMonth, last: YearMonth): boolean {
  return !isBeforeHire(p, last) && !isAfterResign(p, first);
}

/** 대상 인력: 지정한 사람(없는 id는 무시) 또는 전체, 그중 기간 중 재직자. 인력 입력 순서 */
export function capacityTargets(data: Pick<Dataset, 'persons'>, s: Pick<CapacityScenario, 'personIds'>, first: YearMonth, last: YearMonth): Person[] {
  const chosen = s.personIds ? new Set(s.personIds) : undefined;
  return data.persons.filter((p) => (!chosen || chosen.has(p.id)) && employedDuring(p, first, last));
}

/** 계상 제외 휴직 (출산전후휴가는 월 지급액이 있으면 계산, D36) */
export function excludedLeave(p: Person, month: YearMonth): boolean {
  const l = leaveAt(p, month);
  return l !== undefined && !(l.type === '출산전후휴가' && l.monthlyPay !== undefined);
}

export function computeCapacity(data: Dataset, s: CapacityScenario): CapacityResult {
  const project = scenarioProject(s);
  const empty: CapacityResult = { project, months: [], persons: [], total: EMPTY_SUMMARY, decidedOnly: EMPTY_SUMMARY, undecidedCount: 0, byYear: [], monthly: [], excluded: [] };
  if (project.periods.length === 0) return empty;
  const first = ymOf(project.periods[0]!.start);
  const last = ymOf(project.periods.at(-1)!.end);
  const months = monthRange(first, last);

  const vPreset = resolvePreset(data.presets, s.rulePresetId);
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  const rateTable = new Map<string, PersonMonthRate>();
  for (const r of computePersonMonthRates(data)) rateTable.set(`${r.personId}|${r.month}`, r);
  const presetOf = (r: PersonMonthRate): RulePreset[] =>
    r.items.filter((i) => i.kind === 'project').map((i) => resolvePreset(data.presets, projects.get(i.id)?.rulePresetId));

  const minBp = s.minRate !== undefined ? rateToBp(s.minRate) : 0;
  const targets = capacityTargets(data, s, first, last);
  const inPeriod = new Set(months);
  const undecided = new Set(computeUndecidedMonths(data).filter((u) => inPeriod.has(u.month)).map((u) => u.personId));

  // 1~3. 사람 × 달: 제외 판정 · 여유 · 사용 가능 참여율
  const plan = targets.map((p) => {
    const pi = s.piPersonId === p.id;
    const maxBp = rateToBp(s.maxRates?.[p.id] ?? 100);
    let concurrent = 0;
    const ms = months.map((month): Omit<CapacityMonth, 'amount'> => {
      const r = rateTable.get(`${p.id}|${month}`);
      // 가상 과제를 더한 달의 상한: 내부 과제(가상 과제 포함) 프리셋 중 가장 엄격한 값 (검증과 같은 규칙)
      const limits = strictestLimits([vPreset, ...(r ? presetOf(r) : [])]);
      const otherBp = r?.totalBp ?? 0;
      const headroomBp = Math.max(0, rateToBp(limits.maxRate) - otherBp);
      const counts = r ? countLimitedProjects(r.items) : { concurrent: 0, pi: 0 };
      concurrent = Math.max(concurrent, counts.concurrent);
      const limit = limitReached(counts, limits);

      const reason: CapacityReason | undefined = isBeforeHire(p, month)
        ? 'beforeHire'
        : isAfterResign(p, month)
          ? 'afterResign'
          : excludedLeave(p, month)
            ? 'leave'
            : s.countsTowardLimit && limit && (limit.concurrent !== undefined || (pi && limit.pi !== undefined))
              ? 'limit'
              : headroomBp === 0
                ? 'noHeadroom'
                : headroomBp < minBp
                  ? 'lowHeadroom'
                  : undefined;
      return { month, headroomBp, usableBp: reason ? 0 : Math.min(headroomBp, maxBp), ...(reason ? { reason } : {}), ...(limit ? { limit } : {}) };
    });
    const fund = suggestFundSource(p, project, data.company);
    return { person: p, pi, concurrent, months: ms, fund };
  });

  // 4. 금액: 사용 가능 참여율이 같은 연속된 달을 가상 배정 1건으로 → 기존 엔진
  const assignments: Assignment[] = [];
  for (const x of plan) {
    let run: { start: YearMonth; end: YearMonth; bp: number } | undefined;
    const flush = () => {
      if (run && run.bp > 0)
        assignments.push({
          id: `${CAPACITY_PROJECT_ID}:${x.person.id}:${run.start}`,
          personId: x.person.id,
          projectId: CAPACITY_PROJECT_ID,
          role: x.pi ? 'PI' : 'member',
          start: run.start,
          end: run.end,
          rate: run.bp / 100,
          fundSource: x.fund.source,
        });
      run = undefined;
    };
    for (const m of x.months) {
      if (run && run.bp === m.usableBp) run.end = m.month;
      else {
        flush();
        run = { start: m.month, end: m.month, bp: m.usableBp };
      }
    }
    flush();
  }
  const temp = { persons: targets, projects: [project], assignments, presets: data.presets };
  const lines = computeCostLines(temp);
  const cells = computeCells(temp, lines);
  const noSalary = new Set(computeExcludedMonths(temp).filter((e) => e.reason === 'NO_SALARY').map((e) => `${e.personId}|${e.month}`));
  const monthAmount = new Map<string, bigint>();
  for (const l of lines) monthAmount.set(`${l.personId}|${l.month}`, (monthAmount.get(`${l.personId}|${l.month}`) ?? 0n) + l.raw);
  const won = (raw: bigint) => applyRounding(raw, { unit: 1, mode: 'floor' });

  const persons: CapacityPerson[] = plan.map((x) => ({
    personId: x.person.id,
    name: x.person.name,
    position: x.person.position,
    concurrent: x.concurrent,
    pi: x.pi,
    undecided: undecided.has(x.person.id),
    months: x.months.map((m) => {
      const key = `${x.person.id}|${m.month}`;
      const reason = m.reason ?? (noSalary.has(key) ? 'noSalary' : undefined);
      return { ...m, ...(reason ? { reason } : {}), amount: won(monthAmount.get(key) ?? 0n) };
    }),
    amount: sumCells(cells.filter((c) => c.personId === x.person.id)).total,
    fundSource: x.fund.source,
    ...(x.fund.reason ? { fundReason: x.fund.reason } : {}),
  }));

  const total = sumCells(cells);
  const byYear = project.periods.map((pd) => ({ year: pd.year, start: pd.start, end: pd.end, total: sumCells(cells.filter((c) => c.projectYear === pd.year)) }));
  const monthly = months.map((month) => ({ month, amount: persons.reduce((s2, p) => s2 + p.months.find((m) => m.month === month)!.amount, 0) }));

  const excluded = CAPACITY_REASONS.map((reason) => ({
    reason,
    persons: persons
      .map((p) => ({ personId: p.personId, name: p.name, months: p.months.filter((m) => m.reason === reason).map((m) => m.month) }))
      .filter((p) => p.months.length > 0),
  })).filter((g) => g.persons.length > 0);

  const target = (t: number | undefined, available: number): CapacityTarget | undefined =>
    t === undefined ? undefined : { target: t, available, diff: available - t };
  const cash = target(s.targetCash, total.cash);
  const inKind = target(s.targetInKind, total.inKind);

  return {
    project,
    months,
    persons,
    total,
    decidedOnly: sumCells(cells.filter((c) => !undecided.has(c.personId))),
    undecidedCount: persons.filter((p) => p.undecided && p.amount > 0).length,
    byYear,
    monthly,
    excluded,
    ...(cash || inKind ? { targets: { ...(cash ? { cash } : {}), ...(inKind ? { inKind } : {}) } } : {}),
  };
}
