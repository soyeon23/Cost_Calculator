/**
 * 신규 과제 검토 (개편 4차 G3, D68): 새 과제 기간에 사람마다 참여율을 얼마나 더 넣을 수 있는지, 필요 인력을 채울 수 있는지. 순수 함수.
 * 시뮬레이션이다. 실제 과제·배정은 바꾸지 않는다([이 구성으로 과제 만들기]의 reviewToProject도 새 값을 돌려주기만 함).
 *
 * 사람마다
 * - 참여 가능한 달 = 과제 기간 ∩ 재직 기간 중 휴직이 아닌 달
 * - 투입 가능 참여율 = 상한 − (그 기간에 겹치는 기존 과제 참여율 합이 가장 높은 날의 값). 외부 과제 포함, 미정은 0%
 * - 늘어나는 시점 = 그날부터 끝까지는 더 많이 넣을 수 있는 날
 * - 3책5공 = 달마다 센 과제 수의 최댓값. 검증(CONCURRENT_OVER·PI_OVER)·기존 여력과 같은 함수로 세고 판정
 * - 편성 가능 인건비 = 달마다 연봉 ÷ 12 × 투입 가능 참여율의 합(월 중 시작·종료는 일할), 사람마다 프리셋 반올림 1회
 * - 재원: 회사가 전문연구사업자로 신고했으면 과제 기간에 재직하는 전원 현금 가능(제65조④제2호, 입사일·공고일이 없어도, D76).
 *   아니면 공고일 기준 신규채용 요건에 맞는 사람만 현금 가능 (engine/suggest.ts). 현금 가능이 아니면 현물 고정
 * - 지급구분 = 검토안에서 고른 값, 없으면 제안값(engine/fundKind.ts, D77). 요약의 현물·현금 합계는 이 값으로 나누고, 과제를 만들 때 배정의 재원이 된다
 * 제외 사유는 하나만, 이 순서: 입사 전·퇴사 후 → 휴직 → 3책5공 → 여유 부족
 */
import type { Assignment, CapacityScenario, Dataset, Person, Project, ReviewStaffing, Role, YearMonth } from '../domain/types';
import { daysInMonth, endDateOf, isYmOrDate, monthRange, startDateOf, ymOf } from '../domain/yearMonth';
import { resolvePreset } from '../rules';
import { excludedLeave, limitReached, scenarioProject, type LimitReached } from './capacity';
import { annualTotal, applyRounding, FINE_SCALE, leaveAt, rateToBp, salaryForMonth } from './cost';
import { reviewFundSource, suggestFundKind, type FundKind } from './fundKind';
import { setPairRate } from './pairRate';
import { asStart } from './periods';
import { dayAfter } from './split';
import { FUND_SOURCE_BASIS, suggestFundSource } from './suggest';
import { computePersonMonthRates, countLimitedProjects, strictestLimits } from './validate';
import { autoSpan, type Span } from './yearRates';

export type ReviewReason = 'beforeHire' | 'afterResign' | 'leave' | 'limit' | 'low';

export interface ReviewPerson {
  personId: string;
  name: string;
  position: string;
  /** 투입 가능 참여율 (bp). 제외된 사람도 값은 있음(재직하지 않으면 0) */
  usableBp: number;
  /** 여유가 늘어나는 시점들: 그날부터 끝까지 넣을 수 있는 참여율 */
  later: { from: string; bp: number }[];
  /** 재직 기간이 과제 기간의 일부일 때만: 참여할 수 있는 기간 */
  span?: Span;
  /** 과제 기간 중 가장 많은 달의 기존 과제 수 */
  concurrent: number;
  pi: number;
  maxConcurrent: number;
  maxPI: number;
  /** 새 과제를 더하면 넘는 3책5공 상한 (산입 과제일 때만) */
  limit?: LimitReached;
  /** 과제 기간에 참여율 미정 배정이 있음 (0%로 보고 계산) */
  undecided: boolean;
  /** 지급구분: 고른 값, 없으면 제안값. 현금 가능이 아니면 늘 현물 */
  fund: FundKind;
  /** 현금 가능 (아니면 현물 고정) */
  canCash: boolean;
  /** 현금 가능의 근거가 전문연구사업자 신고 */
  specialist?: true;
  /** 현금 가능의 근거 */
  fundReason?: string;
  /** 지급구분 제안과 이유 (현금 가능한 사람만) */
  suggested?: { kind: FundKind; why: string };
  /** 편성 가능 인건비(원). 없으면 연봉 미입력 */
  amount?: number;
  /** 제외 사유 */
  reason?: ReviewReason;
  canPI: boolean;
  canMember: boolean;
}

export interface ReviewPick {
  personId: string;
  role: Role;
  /** 참여율(%) */
  rate: number;
  /** 지급구분. 없으면 재원 제안값(engine/suggest.ts) */
  fund?: FundKind;
}

export interface ReviewResult {
  project: Project;
  /** 과제 기간 개월 수 (월 중 시작·종료도 한 달로 셈, 표시용) */
  months: number;
  persons: ReviewPerson[];
  summary: {
    /** 제외하지 않은 인원 = 최소 참여율 조건을 만족하는 인원 */
    people: number;
    /** 그 인원의 투입 가능 참여율 합. 인원 환산 = 합 ÷ 100% */
    usableBp: number;
    inKind: number;
    cash: number;
    noSalary: number;
    undecided: number;
  };
  /** 필요 인력을 넣었을 때만 */
  verdict?: { ok: boolean; short: { pi: number; member: number; rateBp: number } };
  /** 배정 제안: 필요 인력을 채울 수 있을 때만 */
  proposal?: ReviewPick[];
}

const minOf = (x: { minRate: number } | undefined) => (x ? Math.max(1, rateToBp(x.minRate)) : undefined);

export function computeReview(d: Dataset, s: CapacityScenario): ReviewResult {
  const project = scenarioProject(s);
  const whole = autoSpan(project, {});
  const empty: ReviewResult = { project, months: 0, persons: [], summary: { people: 0, usableBp: 0, inKind: 0, cash: 0, noSalary: 0, undecided: 0 } };
  if (!whole) return empty;
  const months = monthRange(ymOf(whole.start), ymOf(whole.end));
  const chosen = s.personIds ? new Set(s.personIds) : undefined;
  const items = new Map(computePersonMonthRates(d).map((r) => [`${r.personId}|${r.month}`, r.items]));
  const persons = d.persons.filter((p) => !chosen || chosen.has(p.id)).map((p) => reviewPerson(d, s, project, whole, months, items, p));

  const fit = persons.filter((p) => !p.reason);
  const sum = (list: readonly ReviewPerson[], of: (p: ReviewPerson) => number) => list.reduce((n, p) => n + of(p), 0);
  return {
    project,
    months: months.length,
    persons,
    summary: {
      people: fit.length,
      usableBp: sum(fit, (p) => p.usableBp),
      inKind: sum(fit.filter((p) => p.fund === 'inKind'), (p) => p.amount ?? 0),
      cash: sum(fit.filter((p) => p.fund === 'cash'), (p) => p.amount ?? 0),
      noSalary: fit.filter((p) => p.amount === undefined).length,
      undecided: fit.filter((p) => p.undecided).length,
    },
    ...(s.staffing && (s.staffing.kind === 'total' || s.staffing.pi || s.staffing.member) ? judge(fit, s.staffing) : {}),
  };
}

type Items = ReturnType<typeof computePersonMonthRates>[number]['items'];

function reviewPerson(d: Dataset, s: CapacityScenario, project: Project, whole: Span, months: YearMonth[], items: ReadonlyMap<string, Items>, p: Person): ReviewPerson {
  const mine = autoSpan(project, p); // 재직 기간과 겹치지 않으면 null
  const from = startDateOf((mine ?? whole).start);
  const to = endDateOf((mine ?? whole).end);
  const active = mine ? monthRange(ymOf(from), ymOf(to)).filter((m) => !excludedLeave(p, m)) : [];
  const activeSet = new Set(active);
  const own = resolvePreset(d.presets, s.rulePresetId);
  const presetOf = (projectId: string) => resolvePreset(d.presets, d.projects.find((x) => x.id === projectId)?.rulePresetId);

  // 투입 가능 참여율: 참여율이 바뀌는 날마다 잔여를 보고 가장 낮은 값
  const rows = [
    ...d.assignments.filter((a) => a.personId === p.id && d.projects.some((x) => x.id === a.projectId)).map((a) => ({ start: a.start, end: a.end, rate: a.rate, preset: presetOf(a.projectId) })),
    ...d.externalParticipations.filter((x) => x.personId === p.id).map((x) => ({ start: x.start, end: x.end, rate: x.rate as number | null, preset: undefined })),
  ]
    .filter((x) => isYmOrDate(x.start) && isYmOrDate(x.end))
    .map((x) => ({ ...x, start: startDateOf(x.start), end: endDateOf(x.end) }))
    .filter((x) => x.start <= to && x.end >= from);
  const cuts = [...new Set([from, ...rows.flatMap((x) => [x.start, dayAfter(x.end)]), ...active.map((m) => `${m}-01`)])].filter((x) => x >= from && x <= to).sort();
  const steps = cuts
    .filter((date) => activeSet.has(ymOf(date)))
    .map((date) => {
      const now = rows.filter((x) => x.start <= date && date <= x.end);
      const { maxRate } = strictestLimits([own, ...now.flatMap((x) => x.preset ?? [])]);
      return { from: date, bp: Math.max(0, rateToBp(maxRate) - now.reduce((n, x) => n + rateToBp(x.rate ?? 0), 0)) };
    });
  const usableBp = steps.length === 0 ? 0 : Math.min(...steps.map((x) => x.bp));
  // 그날부터 끝까지의 최솟값이 커지는 날
  const later: ReviewPerson['later'] = [];
  steps.forEach((x, i) => {
    const bp = Math.min(...steps.slice(i).map((y) => y.bp));
    if (bp > (later.at(-1)?.bp ?? usableBp)) later.push({ from: asStart(x.from), bp });
  });

  // 3책5공: 달마다
  let concurrent = 0;
  let pi = 0;
  let maxConcurrent = own.maxConcurrentProjects;
  let maxPI = own.maxPIProjects;
  const limit: LimitReached = {};
  for (const m of active) {
    const list = items.get(`${p.id}|${m}`) ?? [];
    const counts = countLimitedProjects(list);
    const limits = strictestLimits([own, ...list.filter((i) => i.kind === 'project').map((i) => presetOf(i.id))]);
    concurrent = Math.max(concurrent, counts.concurrent);
    pi = Math.max(pi, counts.pi);
    maxConcurrent = Math.min(maxConcurrent, limits.maxConcurrent);
    maxPI = Math.min(maxPI, limits.maxPI);
    const hit = s.countsTowardLimit ? limitReached(counts, limits) : undefined;
    if (hit?.concurrent !== undefined) limit.concurrent = Math.max(limit.concurrent ?? 0, hit.concurrent);
    if (hit?.pi !== undefined) limit.pi = Math.max(limit.pi ?? 0, hit.pi);
  }

  const roles = s.staffing?.kind === 'roles' ? s.staffing : undefined;
  const needPI = roles && minOf(roles.pi);
  const needMember = roles && minOf(roles.member);
  const open = limit.concurrent === undefined;
  const canPI = open && limit.pi === undefined && usableBp >= (needPI ?? 1);
  // 연구책임자만 필요한 검토에서는 참여연구원 자리가 없음
  const canMember = open && !(roles?.pi && !roles.member) && usableBp >= (needMember ?? 1);
  const lowest = Math.min(...[needPI, needMember].filter((x) => x !== undefined), needPI === undefined && needMember === undefined ? 1 : Infinity);
  const reason: ReviewReason | undefined = !mine
    ? p.resignDate && p.resignDate < startDateOf(whole.start)
      ? 'afterResign'
      : 'beforeHire'
    : active.length === 0
      ? 'leave'
      : !open
        ? 'limit'
        : usableBp < lowest
          ? 'low'
          : canPI || canMember
            ? undefined
            : limit.pi !== undefined
              ? 'limit'
              : 'low';

  const fund = suggestFundSource(p, project, d.company);
  const specialist = d.company.specialistRegistered && mine !== null;
  const reasons = [specialist ? `전문연구사업자 신고 · 고시 ${FUND_SOURCE_BASIS.cashSpecialist}` : '', fund.reason ? (specialist ? `신규채용 요건에도 맞음: ${fund.reason}` : fund.reason) : ''].filter(Boolean);
  const canCash = specialist || fund.source === 'cashNewHire';
  const suggested = suggestFundKind(d, p);
  const amount = reviewAmount(d, p, active, from, to, usableBp);
  const partial = mine && (startDateOf(mine.start) !== startDateOf(whole.start) || endDateOf(mine.end) !== endDateOf(whole.end));
  return {
    personId: p.id,
    name: p.name,
    position: p.position,
    usableBp,
    later,
    ...(partial ? { span: mine } : {}),
    concurrent,
    pi,
    maxConcurrent,
    maxPI,
    ...(limit.concurrent !== undefined || limit.pi !== undefined ? { limit } : {}),
    undecided: rows.some((x) => x.rate === null),
    fund: canCash ? (s.funds?.[p.id] ?? suggested.kind) : 'inKind',
    canCash,
    ...(canCash ? { suggested } : {}),
    ...(specialist ? { specialist } : {}),
    ...(reasons.length > 0 ? { fundReason: reasons.join('\n') } : {}),
    ...(amount !== undefined ? { amount } : {}),
    ...(reason ? { reason } : {}),
    canPI: !reason && canPI,
    canMember: !reason && canMember,
  };
}

/** Σ 달마다 연봉 ÷ 12 × 참여율 × (그 달 참여 일수 ÷ 그 달 일수). 적용할 연봉이 한 달도 없으면 undefined */
function reviewAmount(d: Dataset, p: Person, active: readonly YearMonth[], from: string, to: string, bp: number): number | undefined {
  let raw = 0n;
  let known = p.salaryHistory.length > 0 && active.length === 0;
  for (const m of active) {
    const pay = leaveAt(p, m)?.monthlyPay; // 출산전후휴가는 회사 지급액 기준 (D36)
    const salary = salaryForMonth(p, m);
    const annual = pay !== undefined ? pay * 12 : salary && annualTotal(salary.components);
    if (annual === undefined) continue;
    known = true;
    const days = daysInMonth(m);
    const first = ymOf(from) === m ? Number(from.slice(8)) : 1;
    const last = ymOf(to) === m ? Number(to.slice(8)) : days;
    raw += (BigInt(annual) * BigInt(bp) * BigInt(last - first + 1) * FINE_SCALE) / BigInt(days);
  }
  return known ? applyRounding(raw, resolvePreset(d.presets, undefined).rounding) : undefined;
}

/** 투입 가능 참여율이 큰 순 (같으면 등록 순) */
const byUsable = (list: readonly ReviewPerson[]) => [...list].sort((a, b) => b.usableBp - a.usableBp);

function judge(fit: readonly ReviewPerson[], need: ReviewStaffing): Pick<ReviewResult, 'verdict' | 'proposal'> {
  if (need.kind === 'total') {
    let left = Math.round(need.rate * 100); // 총 필요 참여율은 100%를 넘을 수 있어 rateToBp를 쓰지 않음
    const picks: ReviewPick[] = [];
    for (const p of byUsable(fit)) {
      if (left <= 0) break;
      const bp = Math.min(left, p.usableBp);
      picks.push({ personId: p.personId, role: 'member', rate: bp / 100 });
      left -= bp;
    }
    const ok = left <= 0;
    return { verdict: { ok, short: { pi: 0, member: 0, rateBp: Math.max(0, left) } }, ...(ok ? { proposal: picks } : {}) };
  }
  const pick = (leaders: readonly ReviewPerson[]) => {
    const pis = leaders.slice(0, need.pi?.count ?? 0);
    const members = byUsable(fit.filter((p) => p.canMember && !pis.includes(p))).slice(0, need.member?.count ?? 0);
    return { pis, members, short: { pi: (need.pi?.count ?? 0) - pis.length, member: (need.member?.count ?? 0) - members.length, rateBp: 0 } };
  };
  const leaders = byUsable(fit.filter((p) => p.canPI));
  let best = pick(leaders);
  // 큰 순으로 고른 책임자 때문에 참여연구원이 모자라면, 책임자만 할 수 있는 사람부터
  if (best.short.member > 0) {
    const other = pick([...leaders.filter((p) => !p.canMember), ...leaders.filter((p) => p.canMember)]);
    if (other.short.member < best.short.member) best = other;
  }
  const ok = best.short.pi === 0 && best.short.member === 0;
  const picks: ReviewPick[] = [
    ...best.pis.map((p) => ({ personId: p.personId, role: 'PI' as const, rate: need.pi!.minRate })),
    ...best.members.map((p) => ({ personId: p.personId, role: 'member' as const, rate: need.member!.minRate })),
  ];
  return { verdict: { ok, short: best.short }, ...(ok ? { proposal: picks } : {}) };
}

/** [이 구성으로 과제 만들기]: 과제 1개 + 사람마다 총 사업기간 참여율 배정 한 줄(과제 기간 ∩ 재직 기간). 재원은 고른 지급구분에 맞는 값 (D77) */
export function reviewToProject(d: Dataset, s: CapacityScenario, picks: readonly ReviewPick[], opts: { projectId: string; newId: () => string }): { project: Project; assignments: Assignment[] } {
  const project: Project = { ...scenarioProject(s), id: opts.projectId, code: '', name: s.name.trim() };
  let next: Dataset = { ...d, projects: [...d.projects, project] };
  for (const x of picks) {
    const person = d.persons.find((p) => p.id === x.personId);
    const fund = x.fund && person ? { fundSource: reviewFundSource(person, project, d.company, x.fund) } : {};
    const assignments = setPairRate(next, { personId: x.personId, projectId: project.id, rate: x.rate, newId: opts.newId, attrs: { role: x.role, ...fund } });
    if (assignments) next = { ...next, assignments };
  }
  return { project, assignments: next.assignments.filter((a) => a.projectId === project.id) };
}
