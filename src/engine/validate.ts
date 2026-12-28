/**
 * 규정 검증 (순수 함수). 규정 수치는 모두 RulePreset에서 읽는다.
 *
 * 인력×월 단위 규정(RATE_OVER, CONCURRENT_OVER, PI_OVER)
 * - 내부 배정과 외부 참여 과제를 함께 본다. 외부 참여 과제는 금액 계산 없이 이 검증에만 쓴다.
 * - 참여율 합계: 모든 배정·외부 과제 포함 (3책5공 미산입 과제, 0% 배정 포함).
 * - 과제 수(동시수행·책임자): 3책5공 미산입 과제(countsTowardLimit=false)와 참여율 0%(불참)는 제외.
 * - 참여율 미정(rate=null): 참여율 합계에는 0%로, 과제 수에는 참여로 넣는다 (D50).
 * - 상한은 그 달 참여한 내부 과제들의 프리셋 중 가장 엄격한 값(최솟값). 외부 과제는 기본 프리셋으로 본다.
 */
import type { Assignment, Dataset, Issue, IssueCode, IssueLevel, Person, Project, RulePreset, YearMonth } from '../domain/types';
import { compareYm, dateToYm, daysInMonth, monthRange, ymToIndex } from '../domain/yearMonth';
import { resolvePreset } from '../rules';
import {
  computeCostLines,
  dayBounds,
  findPeriod,
  FINE_SCALE,
  partialMonthOf,
  rateFraction,
  isAfterResign,
  isBeforeHire,
  leaveAt,
  rateToBp,
  salaryForMonth,
  type CostLine,
} from './cost';
import { ESTIMATED_FIELD_LABEL } from './estimate';
import { fundAdjustList } from './fundAdjust';
import { mixedFundPairs, specialistCandidates } from './fundKind';
import { addMonthsToDate, COMPANY_SIZE_LABEL, FUND_SOURCE_LABEL, hiredInWindow, newHireWindow } from './suggest';
import { computeCellsFromData, sumCells, type CostCell } from './aggregate';
import { validateAgreements } from './agreement';
import { compareLaborCost } from './laborCost';

const fmtWon = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const fmtRate = (bp: number) => `${(bp / 100).toString()}%`;

/** 인력·월별 참여율 항목 1건 */
export interface RateItem {
  kind: 'project' | 'external';
  /** 내부 과제 id 또는 외부 과제 id */
  id: string;
  assignmentId?: string;
  role: Assignment['role'];
  /** 배정 참여율 (bp) */
  rateBp: number;
  /** 그 달 계상 비율 (0~1, 표시용). 일 단위 배정이 아니면 1 */
  fraction: number;
  /** 동시수행·책임자 과제 수에 산입 (3책5공 산입 과제이고 0%가 아님. 참여율 미정은 산입) */
  counted: boolean;
  /** 참여율 미정: rateBp는 0 (D50) */
  undecided?: true;
}

/**
 * 인력·월별 참여율 합계 (외부 과제 포함). RATE_OVER 판정과 같은 값.
 * totalBp = Σ 참여율 × 그 달 계상 비율 (금액 기준, 고시 제65조①, D37). 소수가 생기면 1bp 단위로 올림
 * (올림해도 상한 초과 여부는 정확값 판정과 같음). 일 단위 배정이 없으면 참여율의 단순 합.
 */
export interface PersonMonthRate {
  personId: string;
  month: YearMonth;
  totalBp: number;
  items: RateItem[];
}

interface PersonMonthEntry {
  item: RateItem;
  preset: RulePreset;
  /** 그 달 계상 비율 (분모 FINE_SCALE) */
  fraction: bigint;
  /** 그 달 안의 배정 일 (같은 날 겹침 판정용) */
  startDay: number;
  endDay: number;
}

/** Σ bp × 비율 (분모 FINE_SCALE) */
const exactTotal = (entries: readonly PersonMonthEntry[]) => entries.reduce((s, e) => s + BigInt(e.item.rateBp) * e.fraction, 0n);
const ceilBp = (exact: bigint) => Number((exact + FINE_SCALE - 1n) / FINE_SCALE);

/** 같은 날 참여율 합계의 최댓값 (bp). 그 달 모든 날이 같으면 단순 합 */
function maxDailyBp(entries: readonly PersonMonthEntry[], dim: number): number {
  let max = 0;
  for (let d = 1; d <= dim; d++) {
    const sum = entries.reduce((s, e) => s + (e.startDay <= d && d <= e.endDay ? e.item.rateBp : 0), 0);
    if (sum > max) max = sum;
  }
  return max;
}

/** personId → month → 항목. 존재하는 인력·과제만 */
function buildPersonMonthTable(data: Dataset): Map<string, Map<YearMonth, PersonMonthEntry[]>> {
  const persons = new Set(data.persons.map((p) => p.id));
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  const defaultPreset = resolvePreset(data.presets, undefined);
  const table = new Map<string, Map<YearMonth, PersonMonthEntry[]>>();
  const add = (
    personId: string,
    start: string,
    end: string,
    base: Omit<PersonMonthEntry, 'fraction' | 'startDay' | 'endDay'>,
    fractionOf: (month: YearMonth) => bigint,
  ) => {
    let byMonth = table.get(personId);
    if (!byMonth) table.set(personId, (byMonth = new Map()));
    for (const month of monthRange(start, end)) {
      const fraction = fractionOf(month);
      const entry: PersonMonthEntry = {
        ...base,
        item: { ...base.item, fraction: Number(fraction) / Number(FINE_SCALE) },
        fraction,
        ...dayBounds(month, start, end),
      };
      const entries = byMonth.get(month);
      if (entries) entries.push(entry);
      else byMonth.set(month, [entry]);
    }
  };

  for (const a of data.assignments) {
    const project = projects.get(a.projectId);
    if (!project || !persons.has(a.personId)) continue;
    const undecided = a.rate === null;
    const rateBp = rateToBp(a.rate ?? 0);
    const mode = partialMonthOf(project);
    add(
      a.personId,
      a.start,
      a.end,
      {
        item: {
          kind: 'project',
          id: project.id,
          assignmentId: a.id,
          role: a.role,
          rateBp,
          fraction: 1,
          counted: project.countsTowardLimit && (undecided || rateBp > 0),
          ...(undecided ? { undecided: true as const } : {}),
        },
        preset: resolvePreset(data.presets, project.rulePresetId),
      },
      (month) => rateFraction(mode, month, a),
    );
  }
  for (const x of data.externalParticipations) {
    if (!persons.has(x.personId)) continue;
    const rateBp = rateToBp(x.rate);
    add(
      x.personId,
      x.start,
      x.end,
      { item: { kind: 'external', id: x.id, role: x.role, rateBp, fraction: 1, counted: rateBp > 0 }, preset: defaultPreset },
      () => FINE_SCALE,
    );
  }
  return table;
}

/** 인력·월별 참여율 합계 목록 (인력 입력 순서, 월 오름차순) */
export function computePersonMonthRates(data: Dataset): PersonMonthRate[] {
  const table = buildPersonMonthTable(data);
  const out: PersonMonthRate[] = [];
  for (const p of data.persons) {
    const byMonth = table.get(p.id);
    if (!byMonth) continue;
    for (const month of [...byMonth.keys()].sort(compareYm)) {
      const entries = byMonth.get(month)!;
      out.push({ personId: p.id, month, totalBp: ceilBp(exactTotal(entries)), items: entries.map((e) => e.item) });
    }
  }
  return out;
}

/**
 * 그 달 적용할 상한: 참여한 과제들의 프리셋 중 가장 엄격한 값(최솟값). 내부 과제가 없으면 넘긴 프리셋(외부 과제 = 기본 프리셋).
 * 검증(RATE_OVER·CONCURRENT_OVER·PI_OVER)과 추가 과제 여력(D44)이 함께 쓴다.
 */
export function strictestLimits(presets: readonly Pick<RulePreset, 'maxTotalRate' | 'maxConcurrentProjects' | 'maxPIProjects'>[]) {
  return {
    maxRate: Math.min(...presets.map((p) => p.maxTotalRate)),
    maxConcurrent: Math.min(...presets.map((p) => p.maxConcurrentProjects)),
    maxPI: Math.min(...presets.map((p) => p.maxPIProjects)),
  };
}

/** 3책5공 산정: 그 달 산입 항목(미산입 과제·0% 제외, 외부 과제 포함)의 과제 수와 책임자 과제 수 */
export function countLimitedProjects(items: readonly RateItem[]): { concurrent: number; pi: number } {
  const keyOf = (i: RateItem) => `${i.kind}:${i.id}`;
  const counted = items.filter((i) => i.counted);
  return { concurrent: new Set(counted.map(keyOf)).size, pi: new Set(counted.filter((i) => i.role === 'PI').map(keyOf)).size };
}

function validatePersonMonths(data: Dataset, persons: Map<string, Person>): Issue[] {
  const issues: Issue[] = [];
  const table = buildPersonMonthTable(data);

  for (const [personId, byMonth] of table) {
    const name = persons.get(personId)?.name ?? personId;
    const months = [...byMonth.keys()].sort(compareYm);
    for (const month of months) {
      const entries = byMonth.get(month)!;
      const internal = entries.filter((e) => e.item.kind === 'project');
      const { maxRate, maxConcurrent, maxPI } = strictestLimits((internal.length > 0 ? internal : entries).map((e) => e.preset));
      const extNote = entries.some((e) => e.item.kind === 'external') ? ', 외부 과제 포함' : '';

      // 금액 기준: Σ 참여율 × 그 달 계상 비율 (일 단위 배정이 없으면 단순 합과 같음)
      const exact = exactTotal(entries);
      const limit = BigInt(rateToBp(maxRate)) * FINE_SCALE;
      const totalBp = ceilBp(exact);
      if (exact > limit) {
        issues.push({
          level: 'error',
          code: 'RATE_OVER',
          message: `${name}: ${month} 참여율 합계 ${fmtRate(totalBp)} (상한 ${maxRate}%${extNote})`,
          personId,
          month,
        });
      } else {
        // 금액 기준으로는 통과해도 같은 날 겹친 참여율이 상한을 넘으면 경고 (D37)
        const dayMax = maxDailyBp(entries, daysInMonth(month));
        if (dayMax > rateToBp(maxRate)) {
          issues.push({
            level: 'warning',
            code: 'RATE_OVERLAP_DAY',
            message: `${name}: ${month} 특정 기간 참여율 겹침 ${maxRate}% 초과 (같은 날 최대 ${fmtRate(dayMax)}, 상한 ${maxRate}%${extNote} · 금액 기준 ${fmtRate(totalBp)})`,
            personId,
            month,
          });
        }
      }

      const counts = countLimitedProjects(entries.map((e) => e.item));
      if (counts.concurrent > maxConcurrent) {
        issues.push({
          level: 'warning',
          code: 'CONCURRENT_OVER',
          message: `${name}: ${month} 동시수행 과제 ${counts.concurrent}개 (상한 ${maxConcurrent}개${extNote})`,
          personId,
          month,
        });
      }

      if (counts.pi > maxPI) {
        issues.push({
          level: 'warning',
          code: 'PI_OVER',
          message: `${name}: ${month} 책임자 과제 ${counts.pi}개 (상한 ${maxPI}개${extNote})`,
          personId,
          month,
        });
      }
    }
  }
  return issues;
}

/** 참여율 미정 안내 문구. 3책5공 미산입 과제는 과제 수에 넣지 않으므로 뒷부분이 다름 (D50) */
export const undecidedNotice = (countsTowardLimit: boolean) =>
  `참여율 미정 — 금액 제외, 3책5공 과제 수에${countsTowardLimit ? '는 포함' : '도 미산입(산입 안 하는 과제)'}`;

function validateAssignment(a: Assignment, person: Person, project: Project): Issue[] {
  const issues: Issue[] = [];
  const base = { personId: person.id, projectId: project.id, assignmentId: a.id };
  const months = monthRange(a.start, a.end);
  const tag = `${person.name}: [${project.name}]`;

  const outMonths = months.filter((m) => !findPeriod(project, m));
  if (outMonths.length > 0) {
    issues.push({
      level: 'error',
      code: 'OUT_OF_PERIOD',
      message: `${tag} 배정 기간 중 과제 기간 밖 ${outMonths.length}개월 (${outMonths[0]} 등)`,
      month: outMonths[0],
      ...base,
    });
  }

  if (person.hireDate && compareYm(a.start, dateToYm(person.hireDate)) < 0) {
    issues.push({
      level: 'error',
      code: 'BEFORE_HIRE',
      message: `${tag} 배정 시작 ${a.start}이(가) 입사일 ${person.hireDate}보다 앞섬`,
      month: a.start,
      ...base,
    });
  }

  const afterResign = months.filter((m) => isAfterResign(person, m));
  if (afterResign.length > 0) {
    issues.push({
      level: 'error',
      code: 'AFTER_RESIGN',
      message: `${tag} 퇴사일 ${person.resignDate} 이후 배정 ${afterResign.length}개월 (${afterResign[0]}부터, 계상 제외)`,
      month: afterResign[0],
      ...base,
    });
  }

  for (const leave of person.leaves) {
    const s = ymToIndex(leave.start);
    const e = ymToIndex(leave.end);
    const overlap = months.filter((m) => s <= ymToIndex(m) && ymToIndex(m) <= e);
    if (overlap.length === 0) continue;
    if (leave.type === '출산전후휴가') {
      // 계상 가능. 월 지급액이 없을 때만 오류 (D36)
      if (leave.monthlyPay === undefined) {
        issues.push({
          level: 'error',
          code: 'LEAVE_PAY_MISSING',
          message: `${tag} 출산전후휴가(${leave.start}~${leave.end}) 월 지급액 미입력 ${overlap.length}개월 (계상 제외) · 회사 지급 의무 금액(정부 지원분 제외)을 입력`,
          month: overlap[0],
          ...base,
        });
      }
      continue;
    }
    const note = leave.type === '육아휴직' ? '' : ' · 사내 규정 확인';
    issues.push({
      level: 'error',
      code: 'ON_LEAVE',
      message: `${tag} ${leave.type} 기간(${leave.start}~${leave.end}) 중 배정 ${overlap.length}개월 (계상 제외${note})`,
      month: overlap[0],
      ...base,
    });
  }

  // 급여는 계상 대상이 될 달(과제 기간 안, 재직, 휴직 아님)에만 요구한다
  const noSalary = months.filter(
    (m) =>
      findPeriod(project, m) &&
      !isBeforeHire(person, m) &&
      !isAfterResign(person, m) &&
      !leaveAt(person, m) &&
      !salaryForMonth(person, m),
  );
  if (noSalary.length > 0) {
    issues.push({
      level: 'error',
      code: 'NO_SALARY',
      message: `${tag} 연봉 미입력 ${noSalary.length}개월 (${noSalary[0]}부터, 계상 제외)`,
      month: noSalary[0],
      ...base,
    });
  }

  if (a.rate === null) {
    issues.push({
      level: 'info',
      code: 'RATE_UNDECIDED',
      message: `${tag} ${a.start}~${a.end} ${undecidedNotice(project.countsTowardLimit)}`,
      ...base,
    });
  } else if (rateToBp(a.rate) === 0) {
    issues.push({
      level: 'info',
      code: 'ZERO_RATE',
      message: `${tag} 참여율 0% 배정 (과제 수 산정 제외, 계상액 0원)`,
      ...base,
    });
  }
  return issues;
}

/**
 * 급여 갱신 누락 (SALARY_STALE, info)
 * 계상된 달(CostLine)마다 적용 급여의 시작월이 그 달보다 salaryStaleMonths개월 이상 앞서는지 본다.
 * 기준 개월 수는 그 달 계상된 과제들의 프리셋 중 가장 엄격한 값. 사람별·급여 이력별 1건(첫 달~마지막 달).
 */
function validateSalaryStale(data: Dataset, persons: Map<string, Person>, lines: readonly CostLine[]): Issue[] {
  const projectPreset = new Map(data.projects.map((p) => [p.id, resolvePreset(data.presets, p.rulePresetId)]));
  const openStart = new Set(data.persons.flatMap((p) => p.salaryHistory.filter((r) => r.openStart).map((r) => `${p.id}|${r.effectiveFrom}`)));
  // personId|month → 최소 기준 개월 수, 적용 급여 시작월
  const months = new Map<string, { personId: string; month: YearMonth; salaryFrom: YearMonth; threshold: number }>();
  for (const l of lines) {
    if (l.leavePay) continue; // 출산전후휴가 달은 급여 이력이 아니라 휴가의 월 지급액으로 계산
    if (openStart.has(`${l.personId}|${l.salaryFrom}`)) continue; // 언제부터의 급여인지 모르는 연봉 (D50)
    const threshold = projectPreset.get(l.projectId)!.salaryStaleMonths;
    const key = `${l.personId}|${l.month}`;
    const cur = months.get(key);
    if (!cur) months.set(key, { personId: l.personId, month: l.month, salaryFrom: l.salaryFrom, threshold });
    else cur.threshold = Math.min(cur.threshold, threshold);
  }

  // personId|salaryFrom → 해당 달 범위
  const ranges = new Map<string, { personId: string; salaryFrom: YearMonth; first: YearMonth; last: YearMonth; threshold: number }>();
  for (const m of months.values()) {
    if (ymToIndex(m.month) - ymToIndex(m.salaryFrom) < m.threshold) continue;
    const key = `${m.personId}|${m.salaryFrom}`;
    const r = ranges.get(key);
    if (!r) ranges.set(key, { personId: m.personId, salaryFrom: m.salaryFrom, first: m.month, last: m.month, threshold: m.threshold });
    else {
      if (compareYm(m.month, r.first) < 0) r.first = m.month;
      if (compareYm(m.month, r.last) > 0) r.last = m.month;
      r.threshold = Math.min(r.threshold, m.threshold);
    }
  }

  const order = new Map(data.persons.map((p, i) => [p.id, i]));
  return [...ranges.values()]
    .sort((a, b) => order.get(a.personId)! - order.get(b.personId)! || compareYm(a.salaryFrom, b.salaryFrom))
    .map((r) => ({
      level: 'info' as const,
      code: 'SALARY_STALE' as const,
      message: `${persons.get(r.personId)?.name ?? r.personId}: ${r.salaryFrom}부터 적용된 급여가 ${r.first}~${r.last}에도 적용 중 (${r.threshold}개월 이상 갱신 없음)`,
      personId: r.personId,
      month: r.first,
      monthEnd: r.last,
      salaryFrom: r.salaryFrom,
    }));
}

/**
 * 입사일 미입력 (HIRE_DATE_MISSING, info)과 추정·기본값 입력 (ESTIMATED_INPUT, info). 각각 사람별 1건.
 * 입사일 기본값(hireDateEstimated)과 급여 이력의 추정 항목(estimated)을 함께 알린다.
 */
function validateEstimatedInputs(data: Dataset): Issue[] {
  const issues: Issue[] = [];
  for (const p of data.persons) {
    if (!p.hireDate) {
      issues.push({
        level: 'info',
        code: 'HIRE_DATE_MISSING',
        message: `${p.name || p.id}: 입사일 확인 필요 (비어 있음 · 입사 전 배정과 신규채용은 판정하지 않음)`,
        personId: p.id,
      });
    }
    const parts: string[] = [];
    if (p.hireDateEstimated) parts.push(`입사일 기본값(${p.hireDate})`);
    for (const r of p.salaryHistory) {
      if (r.estimated && r.estimated.length > 0) {
        parts.push(`${r.effectiveFrom} 급여의 ${r.estimated.map((f) => ESTIMATED_FIELD_LABEL[f]).join('·')} 추정값`);
      }
    }
    if (parts.length === 0) continue;
    issues.push({
      level: 'info',
      code: 'ESTIMATED_INPUT',
      message: `${p.name || p.id}: 확인 필요 - ${parts.join(', ')}`,
      personId: p.id,
    });
  }
  return issues;
}

/**
 * 재원 점검 (D35)
 * - ANNOUNCE_DATE_MISSING(info): 중소·중견기업이고 배정이 있는 과제에 공고일·신규채용 인정 시작이 없음 (과제 1건)
 * - NEW_HIRE_OUT_OF_WINDOW(warning): 현금-신규채용 배정인데 대기업이거나 입사일이 인정 기간 밖 (배정 1건, 판정 불가면 보고 안 함)
 * - SPECIALIST_NOT_REGISTERED(warning): 현금-전문연구사업자 배정인데 회사 설정의 신고가 꺼져 있음 (배정 1건)
 * - SPECIALIST_AVAILABLE(info): 신고가 켜져 있는데 현금-중앙행정기관 인정 배정 (사람 × 과제 1건, D79). 자동으로 바꾸지 않음
 * - FUND_MIXED_IN_PROJECT(warning): 같은 사람·같은 과제의 배정에 재원이 둘 이상 (사람 × 과제 1건, D78). 과제가 다르면 보지 않음
 */
function validateFundSources(data: Dataset, persons: Map<string, Person>, projects: Map<string, Project>): Issue[] {
  const issues: Issue[] = [];
  const company = data.company;
  if (company.size !== 'large') {
    for (const project of data.projects) {
      if (project.announceDate || project.newHireFrom) continue;
      if (!data.assignments.some((a) => a.projectId === project.id && persons.has(a.personId))) continue;
      issues.push({
        level: 'info',
        code: 'ANNOUNCE_DATE_MISSING',
        message: `[${project.name}] 공고일 미입력: 신규채용 판정 불가`,
        projectId: project.id,
      });
    }
  }
  for (const a of data.assignments) {
    const person = persons.get(a.personId);
    const project = projects.get(a.projectId);
    if (!person || !project) continue;
    const base = { personId: person.id, projectId: project.id, assignmentId: a.id };
    const tag = `${person.name}: [${project.name}]`;
    if (a.fundSource === 'cashNewHire') {
      if (company.size === 'large') {
        issues.push({
          level: 'warning',
          code: 'NEW_HIRE_OUT_OF_WINDOW',
          message: `${tag} ${FUND_SOURCE_LABEL.cashNewHire} 재원이지만 회사가 ${COMPANY_SIZE_LABEL.large}로 설정됨 (공고문 확인)`,
          ...base,
        });
      } else {
        const w = newHireWindow(project);
        if (w && person.hireDate && !hiredInWindow(person, w)) {
          issues.push({
            level: 'warning',
            code: 'NEW_HIRE_OUT_OF_WINDOW',
            message: `${tag} ${FUND_SOURCE_LABEL.cashNewHire} 재원이지만 입사일 ${person.hireDate}이(가) 신규채용 인정 시작 ${w.from}보다 앞섬`,
            ...base,
          });
        }
      }
    }
    if (a.fundSource === 'cashSpecialist' && !company.specialistRegistered) {
      issues.push({
        level: 'warning',
        code: 'SPECIALIST_NOT_REGISTERED',
        message: `${tag} ${FUND_SOURCE_LABEL.cashSpecialist} 재원이지만 회사 설정의 전문연구사업자 신고가 꺼져 있음`,
        ...base,
      });
    }
  }
  const told = new Set<string>();
  for (const a of specialistCandidates(data)) {
    const person = persons.get(a.personId);
    const project = projects.get(a.projectId);
    const key = JSON.stringify([a.personId, a.projectId]);
    if (!person || !project || told.has(key)) continue;
    told.add(key);
    issues.push({
      level: 'info',
      code: 'SPECIALIST_AVAILABLE',
      message: `${person.name}: [${project.name}] 전문연구사업자 신고 상태 — ${FUND_SOURCE_LABEL.cashSpecialist}로 바꿀 수 있음 (지금 ${FUND_SOURCE_LABEL.cashMinistry})`,
      personId: person.id,
      projectId: project.id,
    });
  }
  for (const rows of mixedFundPairs(data.assignments)) {
    const person = persons.get(rows[0]!.personId);
    const project = projects.get(rows[0]!.projectId);
    if (!person || !project) continue;
    const list = [...rows].sort((a, b) => (a.start < b.start ? -1 : 1)).map((a) => `${a.start}~${a.end} ${FUND_SOURCE_LABEL[a.fundSource]}`);
    issues.push({
      level: 'warning',
      code: 'FUND_MIXED_IN_PROJECT',
      message: `${person.name}: [${project.name}] 지급구분(재원)이 섞여 있음: ${list.slice(0, 3).join(', ')}${list.length > 3 ? ` 외 ${list.length - 3}구간` : ''} · 같은 과제는 모든 연차에서 하나여야 함`,
      personId: person.id,
      projectId: project.id,
    });
  }
  return issues;
}

/**
 * 입사 3개월 이내 미배정 (UNASSIGNED_RECENT_HIRE, info). 판정 기준일(asOf, YYYY-MM-DD)이 있을 때만.
 * 기준일에 재직 중(입사일 ≤ 기준일, 퇴사 전)이고 입사일이 기준일 3개월 전 이후인데 내부 배정이 0건.
 */
function validateUnassignedRecentHires(data: Dataset, asOf: string | undefined): Issue[] {
  if (!asOf) return [];
  const since = addMonthsToDate(asOf, -3);
  return data.persons
    .filter(
      (p) =>
        p.hireDate !== undefined &&
        p.hireDate <= asOf &&
        p.hireDate >= since &&
        (p.resignDate === undefined || p.resignDate >= asOf) &&
        !data.assignments.some((a) => a.personId === p.id),
    )
    .map((p) => ({
      level: 'info' as const,
      code: 'UNASSIGNED_RECENT_HIRE' as const,
      message: `${p.name || p.id}: 입사(${p.hireDate}) 3개월 이내인데 과제 배정 없음`,
      personId: p.id,
    }));
}

/**
 * 육아휴직 간접비 안내 (PARENTAL_LEAVE_INDIRECT, info). 사람 × 육아휴직 1건, 내부 배정과 겹칠 때만 (D36).
 * 직접비 인건비는 계상 제외(ON_LEAVE)이고, 4대보험 기관부담금·퇴직급여충당금은 간접비로 계상 가능(고시 제69조⑤).
 */
function validateParentalLeaves(data: Dataset): Issue[] {
  const issues: Issue[] = [];
  for (const p of data.persons) {
    const mine = data.assignments.filter((a) => a.personId === p.id);
    for (const l of p.leaves) {
      if (l.type !== '육아휴직') continue;
      if (!mine.some((a) => compareYm(a.start, l.end) <= 0 && compareYm(l.start, a.end) <= 0)) continue;
      issues.push({
        level: 'info',
        code: 'PARENTAL_LEAVE_INDIRECT',
        message: `${p.name || p.id}: 육아휴직(${l.start}~${l.end}) 직접비 인건비 계상 제외 · 4대보험 기관부담금·퇴직급여충당금은 간접비로 계상 가능(제69조⑤)`,
        personId: p.id,
        month: l.start,
        monthEnd: l.end,
      });
    }
  }
  return issues;
}

function validateProjectTotals(data: Dataset, cells: readonly CostCell[]): Issue[] {
  const issues: Issue[] = [];
  for (const project of data.projects) {
    const projectCells = cells.filter((c) => c.projectId === project.id);

    // 연차별 협약 인건비 (D46): 재원별 비교, 재원별 값이 다 없으면 기존 합계와 비교
    for (const period of [...project.periods].sort((a, b) => a.year - b.year)) {
      const sum = sumCells(projectCells.filter((c) => c.projectYear === period.year));
      const c = compareLaborCost(project, period.year, sum);
      const add = (level: IssueLevel, code: IssueCode, text: string) =>
        issues.push({ level, code, message: `[${project.name}] ${period.year}차년도 ${text}`, projectId: project.id, projectYear: period.year });
      // 연차를 다시 나눠 기간이 바뀐 연차: 남겨 둔 값을 확인하라는 안내 (D40)
      if (!c.empty && project.laborCostReviewYears?.includes(period.year)) {
        issues.push({
          level: 'info',
          code: 'LABOR_COST_REVIEW',
          message: `[${project.name}] ${period.year}차년도(${period.start}~${period.end}): 기간이 바뀐 연차 — 협약 인건비 확인 필요`,
          projectId: project.id,
          projectYear: period.year,
        });
      }
      if (c.empty) add('info', 'CAP_NOT_SET', '협약 인건비 미입력');
      if (c.over.cash) add('warning', 'CAP_OVER', `현금 인건비 ${fmtWon(sum.cash)} > 협약 인건비(현금) ${fmtWon(c.cash!)}`);
      if (c.over.inKind) add('warning', 'CAP_OVER', `현물 인건비 ${fmtWon(sum.inKind)} > 협약 인건비(현물) ${fmtWon(c.inKind!)}`);
      // 재원별 값이 모두 있으면 합계 초과는 재원별 경고에 이미 들어 있음
      if (!c.replaced && c.over.total) add('warning', 'CAP_OVER', `인건비 ${fmtWon(sum.total)} > 협약 인건비(기존 합계) ${fmtWon(c.total!)}`);
      for (const f of c.missing) add('info', 'CAP_NOT_SET', `협약 인건비(${f === 'cash' ? '현금' : '현물'}) 미입력`);
    }

    // 전체 기간 협약 인건비 (선택, 합계 비교)
    if (project.laborCostCap !== undefined) {
      const total = sumCells(projectCells).total;
      if (total > project.laborCostCap) {
        issues.push({
          level: 'warning',
          code: 'CAP_OVER',
          message: `[${project.name}] 전체 기간 인건비 ${fmtWon(total)} > 협약 인건비(전체 기간) ${fmtWon(project.laborCostCap)}`,
          projectId: project.id,
        });
      }
    }

    if (project.cashRatioMin !== undefined) {
      const { cash, total } = sumCells(projectCells);
      // cash / total < min% ⇔ cash × 10000 < minBp × total (정수 비교)
      const cashN = BigInt(cash);
      const totalN = BigInt(total);
      if (totalN > 0n && cashN * 10000n < BigInt(rateToBp(project.cashRatioMin)) * totalN) {
        const ratioBp = Number((cashN * 10000n) / totalN);
        issues.push({
          level: 'warning',
          code: 'CASH_RATIO',
          message: `[${project.name}] 현금 비율 ${fmtRate(ratioBp)} < 최소 ${project.cashRatioMin}%`,
          projectId: project.id,
        });
      }
    }
  }
  return issues;
}

/**
 * 규정 검증. 한도·현금 비율은 계상표와 같은 금액(반올림된 셀의 합)으로 판정한다.
 * cells를 넘기지 않으면 data로부터 계산한다.
 */
export interface ValidateOptions {
  /** 판정 기준일 YYYY-MM-DD (화면이 오늘 날짜를 넘김). 없으면 기준일이 필요한 알림(UNASSIGNED_RECENT_HIRE)은 보고하지 않음 */
  asOf?: string;
}

export function validate(
  data: Dataset,
  cells: readonly CostCell[] = computeCellsFromData(data),
  lines: readonly CostLine[] = computeCostLines(data),
  options: ValidateOptions = {},
): Issue[] {
  const persons = new Map(data.persons.map((p) => [p.id, p]));
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  const issues: Issue[] = [];

  for (const a of data.assignments) {
    const person = persons.get(a.personId);
    const project = projects.get(a.projectId);
    if (person && project) issues.push(...validateAssignment(a, person, project));
  }
  for (const x of data.externalParticipations) {
    const person = persons.get(x.personId);
    if (person && rateToBp(x.rate) === 0) {
      issues.push({
        level: 'info',
        code: 'ZERO_RATE',
        message: `${person.name}: 외부 과제 [${x.title}] 참여율 0% (과제 수 산정 제외)`,
        personId: person.id,
        externalId: x.id,
      });
    }
  }
  issues.push(...validatePersonMonths(data, persons));
  issues.push(...validateProjectTotals(data, cells));
  issues.push(...validateSalaryStale(data, persons, lines));
  issues.push(...validateEstimatedInputs(data));
  issues.push(...validateFundSources(data, persons, projects));
  issues.push(...validateUnassignedRecentHires(data, options.asOf));
  issues.push(...validateParentalLeaves(data));
  issues.push(...validateFinalRates(data, persons, cells));
  issues.push(...validateAgreements(data, cells));
  return issues;
}

const pct = (bp: number) => `${(bp / 100).toFixed(2)}%`;

/**
 * 최종 참여율 방식 (D39)
 * - FINAL_RATE_MISMATCH(warning, 셀 1건): 끝자리 조정으로 역산한 최종 참여율이 구간 가중 평균과 다름
 * - FINAL_RATE_ADJUST_FAILED(warning, 과제 × 연차 1건): 조정 인원의 계상액이 없음 · 재원이 둘 이상 · 목표가 다른 인원 합계보다 작음
 */
function validateFinalRates(data: Dataset, persons: Map<string, Person>, cells: readonly CostCell[]): Issue[] {
  const out: Issue[] = [];
  for (const p of data.projects) {
    if (p.costMethod !== 'finalRate') continue;
    for (const c of cells) {
      if (c.projectId !== p.id || !c.finalRate?.adjusted || c.finalRate.finalBp === c.finalRate.weightedBp) continue;
      out.push({
        level: 'warning',
        code: 'FINAL_RATE_MISMATCH',
        message: `${persons.get(c.personId)?.name ?? c.personId}: [${p.name}] ${c.projectYear}차년도 구간 참여율과 최종 참여율 불일치 (구간 가중 평균 ${pct(c.finalRate.weightedBp)} · 최종 ${pct(c.finalRate.finalBp)}, 끝자리 조정)`,
        personId: c.personId,
        projectId: p.id,
        projectYear: c.projectYear,
      });
    }
    for (const { year, kind, target, personId } of fundAdjustList(p.fundAdjust)) {
      const own = cells.filter((c) => c.projectId === p.id && c.projectYear === year && c.fundType === kind);
      const mine = own.filter((c) => c.personId === personId);
      const label = kind === 'cash' ? '현금' : '현물';
      const reason =
        mine.length === 0
          ? `조정 인원의 이 연차 ${label} 계상액이 없음`
          : mine.length > 1
            ? '조정 인원의 재원이 둘 이상 (한 재원만 조정 가능)'
            : !mine[0]!.finalRate?.adjusted
              ? `목표 금액 ${target.toLocaleString('ko-KR')}원이 다른 인원 합계보다 작음`
              : own.reduce((n, c) => n + c.amount, 0) !== target
                ? `조정 인원의 참여율 상한까지 올려도 목표 금액 ${target.toLocaleString('ko-KR')}원보다 모자람`
                : undefined;
      if (reason) out.push({ level: 'warning', code: 'FINAL_RATE_ADJUST_FAILED', message: `[${p.name}] ${year}차년도 ${label} 끝자리 조정 안 됨: ${reason}`, personId, projectId: p.id, projectYear: year });
    }
    for (const [yearKey, adj] of Object.entries(p.finalRateAdjust ?? {})) {
      const year = Number(yearKey);
      if (p.fundAdjust?.[year]) continue; // 현금·현물별 조정이 먼저 (D96)
      const mine = cells.filter((c) => c.projectId === p.id && c.projectYear === year && c.personId === adj.personId);
      const reason =
        mine.length === 0
          ? '조정 인원의 이 연차 계상액이 없음'
          : mine.length > 1
            ? '조정 인원의 재원이 둘 이상 (한 재원만 조정 가능)'
            : !mine[0]!.finalRate?.adjusted
              ? `목표 금액 ${adj.target.toLocaleString('ko-KR')}원이 다른 인원 합계보다 작음`
              : undefined;
      if (!reason) continue;
      out.push({
        level: 'warning',
        code: 'FINAL_RATE_ADJUST_FAILED',
        message: `[${p.name}] ${year}차년도 끝자리 조정 안 됨: ${reason}`,
        personId: adj.personId,
        projectId: p.id,
        projectYear: year,
      });
    }
  }
  return out;
}
