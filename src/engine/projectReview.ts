/**
 * 신규 과제 검토 (개편 4차 G3, D68): 새 과제 기간에 사람마다 참여율을 얼마나 더 넣을 수 있는지, 필요 인력을 채울 수 있는지. 순수 함수.
 * 시뮬레이션이다. 실제 과제·배정은 바꾸지 않는다([이 구성으로 과제 만들기]의 reviewToProject도 새 값을 돌려주기만 함).
 *
 * 사람마다
 * - 참여 가능한 달 = 과제 기간 ∩ 재직 기간 중 휴직이 아닌 달
 * - 투입 가능 참여율 = 상한 − max(공고일에 진행 중인 기존 과제 참여율 합, 사업기간 중 가장 높은 날의 합). 외부 과제 포함, 미정은 0%.
 *   공고일(신청 기준일)이 비면 오늘. 공고일에 진행 중이면 사업기간 전에 끝나는 과제도 들어감 (D92). 연차마다 볼 때도 같음. 3책5공은 사업기간만 봄
 * - 기존 과제 종료 시점(later) = 그날부터 끝까지는 더 많이 넣을 수 있는 날. 신청 때는 못 쓰고 협약변경으로 늘릴 수 있음
 * - 3책5공 = 달마다 센 과제 수의 최댓값. 검증(CONCURRENT_OVER·PI_OVER)·기존 여력과 같은 함수로 세고 판정
 * - 최대 인건비 =달마다 연봉 ÷ 12 × 투입 가능 참여율의 합(월 중 시작·종료는 일할). 사람 × 연차마다 프리셋 반올림 1회 후 더함(D86, 이번 배정 금액도 같음)
 * - 재원: 회사가 전문연구사업자로 신고했으면 과제 기간에 재직하는 전원 현금 가능(제65조④제2호, 입사일·공고일이 없어도, D76).
 *   아니면 공고일 기준 신규채용 요건에 맞는 사람만 현금 가능 (engine/suggest.ts). 현금 가능이 아니면 현물 고정
 * - 지급구분 = 검토안에서 고른 값, 없으면 제안값(engine/fundKind.ts, D77). 요약의 현물·현금 합계는 이 값으로 나누고, 과제를 만들 때 배정의 재원이 된다
 * - 이번 배정 최대 = 1인 상한(배정 후 총 참여율, 모두 같은 값)까지 적용한 값 (D81). 투입 가능 참여율은 그대로 둠
 * - 배정 참여율 = 직접 넣은 값(fixedRates, D84). 상한이 아니라 고정값. 이번 배정 최대를 넘거나 3책5공·재직 때문에 넣을 수 없으면
 *   깎지 않고 fixedErrors로 알리고, 고칠 때까지 제안을 만들지 않음. 필요 인력의 최소 참여율보다 작아도 넣을 수 있음(필요 인원으로는 안 셈)
 * 제외 사유는 하나만, 이 순서: 입사 전·퇴사 후 → 휴직 → 3책5공 → 여유 부족 → 1인 상한
 * 연구책임자는 사용자가 고른 사람만(piPersonId, D81). 고르기 전에는 '책임자 미지정'이고 제안이 없다.
 * 배정 제안(최소로 / 목표 금액에 맞춰 / 최대로 배정)은 reviewPlan.ts가 만든다.
 */
import type { Assignment, CapacityScenario, Dataset, Person, Project, ReviewPick, YearMonth } from '../domain/types';
import { daysInMonth, endDateOf, isYmOrDate, monthRange, startDateOf, ymOf } from '../domain/yearMonth';
import { resolvePreset } from '../rules';
import { excludedLeave, limitReached, scenarioProject, type LimitReached } from './capacity';
import { annualTotal, FINE_SCALE, leaveAt, rateToBp, salaryForMonth } from './cost';
import { reviewFundSource, suggestFundKind, type FundKind } from './fundKind';
import { directMinRate, scenarioMinRate } from './minRate';
import { setPairRate } from './pairRate';
import { asStart } from './periods';
import { CHECK_YEARS_BP } from './rateStatus';
import { blockedAfter, leftAfter, present, runPlan, segAmount, type PlanOptions, type PlanPerson, type PlanRun, type PlanSeg } from './reviewPlan';
import { dayAfter, dayBefore } from './split';
import { FUND_SOURCE_BASIS, suggestFundSource } from './suggest';
import { computePersonMonthRates, countLimitedProjects, strictestLimits } from './validate';
import { autoSpan, setPairAttrs, setYearRate, type Span } from './yearRates';

/** cap = 여유는 있지만 1인 상한 때문에 최소 참여율에 못 미침 */
export type ReviewReason = 'beforeHire' | 'afterResign' | 'leave' | 'limit' | 'low' | 'cap';
/** 책임자로 정할 수 없는 이유. unset = 아직 고르지 않음, missing = 대상 인원이 아님, rateLow·rateHigh = 넣은 책임자 참여율이 최소보다 작음·최대보다 큼 */
export type LeadProblem = 'unset' | 'missing' | 'absent' | 'limit' | 'low' | 'cap' | 'rateLow' | 'rateHigh';

/** '이번 배정 최대'의 근거: 1인 상한 − 기존 참여율. 공고일(신청 기준일)과 사업기간 중 남은 참여율이 더 적은 쪽, 같으면 공고일 (D84·D92) */
export interface MaxWhy {
  capBp: number;
  usedBp: number;
  /** 공고일이 기준일 때: 그날과 그날 진행 중인 기존 과제의 참여율. today = 공고일이 비어 오늘로 계산 */
  base?: { date: string; today?: true; projects: { name: string; bp: number }[] };
  /** 사업기간 중의 달이 기준일 때: 그 값이 이어지는 달. 처음 나오는 구간. more = 떨어져 더 있음 */
  span?: { from: YearMonth; to: YearMonth; more?: true };
}

/** 직접 넣은 배정 참여율을 쓸 수 없는 이유. over = 이번 배정 최대를 넘음, under = 최소 참여율보다 작음 (D99) */
export interface FixedError {
  personId: string;
  rateBp: number;
  maxBp: number;
  /** under일 때만: 지켜야 하는 최소 참여율 */
  minBp?: number;
  kind: 'over' | 'under' | 'limit' | 'absent';
}

/** 여유가 늘어난 이유인 기존 과제(외부 과제 포함). reduced = 끝난 것이 아니라 참여율이 줄어듦(연차별로 다른 배정) */
export interface LaterProject {
  name: string;
  reduced?: true;
}

export interface ReviewPerson {
  personId: string;
  name: string;
  position: string;
  /** 투입 가능 참여율 (bp). 제외된 사람도 값은 있음(재직하지 않으면 0) */
  usableBp: number;
  /** 이번 배정 최대 (bp): 투입 가능 참여율에 1인 상한을 적용 */
  assignBp: number;
  /** 이번 배정 최대의 근거. 참여할 수 있는 달이 없으면 없음 */
  maxWhy?: MaxWhy;
  /** 연차마다의 투입 가능 참여율과 이번 배정 최대 */
  byYear: { year: number; usableBp: number; assignBp: number; maxWhy?: MaxWhy; /** 협약변경을 하면 늘어나는 이번 배정 최대. 늘어나는 연차(2차부터)만 (D92) */ amendBp?: number }[];
  /** 인력 정보에서 '연구책임자 가능'으로 체크 */
  piCapable?: true;
  /** 기존 과제가 끝나 협약변경으로 늘릴 수 있는 시점들: 그날부터 끝까지 넣을 수 있는 참여율(1인 상한까지, D95)과 늘어난 이유인 과제. 같은 달에 끝나면 하나로 묶음.
   *  공고일 뒤 새 과제가 시작하기 전에 끝나는 과제도 들어감 (D88·D92) */
  later: { from: string; bp: number; projects: LaterProject[] }[];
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
  /** 최대 인건비(원): 투입 가능 참여율을 모두 넣었을 때. 없으면 연봉 미입력 */
  amount?: number;
  /** 과제 기간에 적용되는 연봉(연간 금액). 급여 이력에 기간 중 변경이 있으면 바뀌는 달마다 한 줄, 그 달부터 바뀐 연봉으로 계산 (D87).
   *  참여할 수 있는 달이 없으면 과제 종료월 기준. 비어 있으면 연봉 미입력 */
  salaries: { from: YearMonth; annual: number }[];
  /** 제외 사유 */
  reason?: ReviewReason;
  canPI: boolean;
  canMember: boolean;
}

export type { ReviewPick };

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
  verdict?: { ok: boolean; short: { pi: number; member: number; rateBp: number }; lead?: LeadProblem };
  /** 직접 넣은 배정 참여율의 오류. 있으면 제안을 만들지 않음 (D84) */
  fixedErrors?: FixedError[];
  /** 배정 제안: 고른 배정 방식의 결과. 필요 인력을 채울 수 있을 때만 */
  proposal?: ReviewPick[];
  /** 제안대로 배정했을 때의 금액과 상태 */
  plan?: ReviewPlan;
}

export interface ReviewTargetResult {
  /** 연차별 목표면 연차 */
  year?: number;
  kind: FundKind;
  target: number;
  got: number;
  /** got에 들어 있는 끝자리 조정 금액 (engine/reviewTail.ts, D98) */
  tail?: number;
  /** 목표를 못 채움. 원인별 금액의 합 = amount (reserve 회사 예비 여유 · cap 1인 상한 · min 과제의 최소 참여율(있을 때만, D99) · people 인력 부족) */
  short?: { amount: number; reserve: number; cap: number; min?: number; people: number };
  /** 필요 인력과 직접 배정만으로 목표를 넘음 */
  over?: true;
}

export interface ReviewPlanYear {
  year: number;
  start: string;
  end: string;
  /** 연차의 개월 수 (월 중 시작·종료도 한 달로 셈, 표시용) */
  months: number;
  cash: number;
  inKind: number;
  /** 배정한 사람마다: 참여율, 참여하는 달 수, 금액(연봉 미입력이면 없음). 참여하지 않는 연차는 0%·0원 */
  people: Record<string, { rateBp: number; months: number; amount?: number }>;
}

/** 협약변경 반영 계획 (D92): 신청 계획에서 시작해, 기존 과제가 끝난 뒤의 연차를 늘어난 최대까지 목표를 향해 올린 것. 1차는 늘 신청 계획 그대로 */
export interface AmendedPlan {
  cash: number;
  inKind: number;
  years: ReviewPlanYear[];
  /** 사람마다 이번 금액 합 */
  people: Record<string, { amount?: number }>;
  /** 신청 계획보다 참여율이 늘어 협약변경이 필요한 연차와 사람 */
  changed: { year: number; personIds: string[] }[];
}

/** 주의 인원: 수, 이번 배정으로 늘어난 수, 사람 */
export interface Tally {
  people: number;
  added: number;
  ids: string[];
}

export interface ReviewPlan {
  method: PlanOptions['method'];
  targets: ReviewTargetResult[];
  /** 현금 목표가 모자랄 때: 이 사람들을 현물에서 현금으로 바꾸면 더 채워지는 금액 */
  toCash?: { personIds: string[]; gain: number; short: number; inKindLoss: number };
  /** 제안의 지급구분별 금액 (연봉 미입력 제외) */
  cash: number;
  inKind: number;
  /** 그중 직접 넣은 배정 참여율의 금액. 나머지가 자동 배정 (D84) */
  direct: { cash: number; inKind: number };
  /** 그중 끝자리 조정으로 더한 금액 (engine/reviewTail.ts, D98) */
  tail?: { cash: number; inKind: number };
  /** 필요 인원보다 더 넣은 참여연구원 */
  extra: number;
  noSalary: number;
  /** 사람별 배정 후 총 참여율(기간 중 최고)과 잔여, 이번 금액 */
  people: Record<string, { totalBp: number; leftBp: number; amount?: number }>;
  /** 연차별 배정 금액 (D86). 세로 합 = cash·inKind, 사람마다 연차 금액의 합 = people의 amount */
  years: ReviewPlanYear[];
  /** 연차별 목표에서 '협약변경 반영 계획 보기'를 켰을 때만. 위의 값들은 늘 신청 계획 */
  amended?: AmendedPlan;
  after: {
    /** 과제 기간에 재직하는 전원의 배정 전 잔여 합 (이번 배정이 없을 때, D100) */
    beforeBp: number;
    /** 과제 기간에 재직하는 전원의 배정 후 잔여 합 */
    leftBp: number;
    /** 그중 동시수행 상한이라 새 과제에 쓸 수 없는 잔여 */
    blockedBp: number;
    reserveBp: number;
    /** 쓸 수 있는 잔여가 예비 여유보다 모자란 만큼 */
    reserveShortBp: number;
    /** 총 참여율 95% 이상 / 동시수행 상한에 닿은 인원과 그중 이번 배정으로 늘어난 인원 */
    busy: Tally;
    full: Tally;
  };
}

/** 연구책임자는 한 명 (이전에 저장한 검토안의 2명 이상도 한 명으로 봄, D81) */
const minOf = (s: CapacityScenario, role: 'PI' | 'member') => Math.max(1, rateToBp(scenarioMinRate(s, role)));

/** 신청 기준일 (D92): 공고일, 비어 있으면 오늘. 사업기간이 끝난 뒤의 날짜는 기준이 될 수 없어 쓰지 않음 */
export interface ReviewBase {
  date: string;
  today?: true;
}
export const reviewBase = (s: Pick<CapacityScenario, 'announceDate'>, today: string | undefined): ReviewBase | undefined => (s.announceDate ? { date: s.announceDate } : today ? { date: today, today: true } : undefined);

/** today = 공고일이 비었을 때의 기준일(YYYY-MM-DD). 앱의 모든 호출이 넘긴다. 둘 다 없으면 사업기간 안만 봄 */
export function computeReview(d: Dataset, s: CapacityScenario, today?: string): ReviewResult {
  const project = scenarioProject(s);
  const whole = autoSpan(project, {});
  const empty: ReviewResult = { project, months: 0, persons: [], summary: { people: 0, usableBp: 0, inKind: 0, cash: 0, noSalary: 0, undecided: 0 } };
  if (!whole) return empty;
  const months = monthRange(ymOf(whole.start), ymOf(whole.end));
  const chosen = s.personIds ? new Set(s.personIds) : undefined;
  const items = new Map(computePersonMonthRates(d).map((r) => [`${r.personId}|${r.month}`, r.items]));
  // 회사 전체 잔여는 대상 인원이 아닌 사람까지 봄
  const base = reviewBase(s, today);
  const look = (over: CapacityScenario) => d.persons.map((p) => reviewPerson(d, over, project, whole, months, items, p, base && base.date <= endDateOf(whole.end) ? base : undefined));
  const all = look(s);
  const persons = all.filter((x) => !chosen || chosen.has(x.review.personId)).map((x) => x.review);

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
    ...propose(d, s, project, persons, all, () => look({ ...s, margin: { ...s.margin, personCap: 100 } })),
  };
}

/** 책임자 참여율(%): 표에 직접 넣은 값 → 책임자 칸 → 최소 참여율 (D84) */
export const leadRate = (s: Pick<CapacityScenario, 'fixedRates' | 'piPersonId' | 'plan'>, minRate: number): number => (s.piPersonId === undefined ? undefined : s.fixedRates?.[s.piPersonId]) ?? s.plan?.piRate ?? minRate;

type Items = ReturnType<typeof computePersonMonthRates>[number]['items'];
/** 사람 한 명의 검토 결과와, 구간(기간 전체 / 연차)마다 배정에 쓰는 값 */
interface Look {
  review: ReviewPerson;
  whole: PlanSeg;
  years: YearSeg[];
  annual: number;
}
/** months = 그 연차에 참여할 수 있는 달 수 (재직 중이고 휴직이 아닌 달) */
type YearSeg = PlanSeg & { months: number; /** 협약변경을 하면 늘어나는 값 (2차부터, D92) */ amend?: Pick<PlanSeg, 'usableBp' | 'assignBp' | 'usedBp'> };

function reviewPerson(d: Dataset, s: CapacityScenario, project: Project, whole: Span, months: YearMonth[], items: ReadonlyMap<string, Items>, p: Person, announce: ReviewBase | undefined): Look {
  const mine = autoSpan(project, p); // 재직 기간과 겹치지 않으면 null
  const from = startDateOf((mine ?? whole).start);
  const to = endDateOf((mine ?? whole).end);
  const active = mine ? monthRange(ymOf(from), ymOf(to)).filter((m) => !excludedLeave(p, m)) : [];
  const activeSet = new Set(active);
  const own = resolvePreset(d.presets, s.rulePresetId);
  const presetOf = (projectId: string) => resolvePreset(d.presets, d.projects.find((x) => x.id === projectId)?.rulePresetId);

  const personCapBp = rateToBp(s.margin?.personCap ?? 100);
  /** 신청 기준일. 그날 재직하지 않으면 진행 중인 과제가 없는 것과 같아 쓰지 않음 */
  const basis = announce && mine && !(p.hireDate && announce.date < p.hireDate) && !(p.resignDate && announce.date > p.resignDate) ? announce : undefined;
  const onDay = (x: { start: string; end: string }, date: string) => x.start <= date && date <= x.end;
  // 투입 가능 참여율: 신청 기준일과, 사업기간 중 참여율이 바뀌는 날마다 잔여를 보고 가장 낮은 값 (D92)
  const rows = [
    ...d.assignments
      .filter((a) => a.personId === p.id)
      .flatMap((a) => {
        const x = d.projects.find((y) => y.id === a.projectId);
        return x ? [{ key: `project:${x.id}`, name: x.name || x.code, start: a.start, end: a.end, rate: a.rate, preset: presetOf(x.id) }] : [];
      }),
    ...d.externalParticipations.filter((x) => x.personId === p.id).map((x) => ({ key: `external:${x.id}`, name: x.title, start: x.start, end: x.end, rate: x.rate as number | null, preset: undefined })),
  ]
    .filter((x) => isYmOrDate(x.start) && isYmOrDate(x.end))
    .map((x) => ({ ...x, start: startDateOf(x.start), end: endDateOf(x.end) }))
    // 공고일 뒤에 시작해 사업기간 전에 끝나는 과제는 어느 쪽에도 걸리지 않음
    .filter((x) => (x.start <= to && x.end >= from) || (basis && onDay(x, basis.date)));
  const stepAt = (date: string) => {
    const now = rows.filter((x) => onDay(x, date));
    const { maxRate } = strictestLimits([own, ...now.flatMap((x) => x.preset ?? [])]);
    const used = now.reduce((n, x) => n + rateToBp(x.rate ?? 0), 0);
    return { from: date, used, bp: Math.max(0, rateToBp(maxRate) - used), cap: Math.min(rateToBp(maxRate), personCapBp) };
  };
  const changes = rows.flatMap((x) => [x.start, dayAfter(x.end)]);
  const steps = [...new Set([from, ...changes, ...active.map((m) => `${m}-01`)])]
    .filter((x) => x >= from && x <= to && activeSet.has(ymOf(x)))
    .sort()
    .map(stepAt);
  const atBase = basis && stepAt(basis.date);
  /** 신청 때 쓸 수 있는 값은 어느 구간이든 신청 기준일도 함께 봄. 참여할 달이 없는 구간은 0 */
  const withBase = (list: typeof steps) => (list.length === 0 || !atBase ? list : [atBase, ...list]);
  const usableOf = (list: typeof steps) => (list.length === 0 ? 0 : Math.min(...list.map((x) => x.bp)));
  const usableBp = usableOf(withBase(steps));
  /** 이번 배정 최대: 배정 후 총 참여율이 1인 상한을 넘지 않는 값 */
  const assignOf = (list: typeof steps) => (list.length === 0 ? 0 : Math.max(0, Math.min(...list.map((x) => x.cap - x.used))));
  /** 그 값을 정한 날: 신청 기준일, 사업기간에 남은 참여율이 더 적은 달이 있으면 그 달 (steps는 달마다 적어도 하나) */
  const whyOf = (list: typeof steps): { maxWhy?: MaxWhy } => {
    if (list.length === 0) return {};
    const least = Math.min(...list.map((x) => x.cap - x.used));
    if (basis && atBase && atBase.cap - atBase.used <= least) {
      const bpOf = new Map<string, { name: string; bp: number }>();
      for (const x of rows) if (x.rate && onDay(x, basis.date)) bpOf.set(x.key, { name: x.name, bp: (bpOf.get(x.key)?.bp ?? 0) + rateToBp(x.rate) });
      return { maxWhy: { capBp: atBase.cap, usedBp: atBase.used, base: { ...basis, projects: [...bpOf.values()] } } };
    }
    const tight = list.map((x) => x.cap - x.used === least);
    const first = tight.indexOf(true);
    const next = tight.indexOf(false, first);
    const end = next === -1 ? list.length : next;
    return { maxWhy: { capBp: list[first]!.cap, usedBp: list[first]!.used, span: { from: ymOf(list[first]!.from), to: ymOf(list[end - 1]!.from), ...(tight.includes(true, end) ? { more: true } : {}) } } };
  };
  const assignBp = assignOf(withBase(steps));
  /** 두 날 사이에 끝났거나 참여율이 줄어든 과제. 참여율이 있는 과제만, 하나도 없으면(미정·0%인데 상한이 더 엄격했던 과제) 끝난 과제 전부 */
  const freed = (before: string, date: string): LaterProject[] => {
    const at = (day: string) => rows.filter((x) => x.start <= day && day <= x.end);
    const bpOf = (list: typeof rows, key: string) => list.filter((x) => x.key === key).reduce((n, x) => n + rateToBp(x.rate ?? 0), 0);
    const [prev, now] = [at(before), at(date)];
    const all = [...new Map(prev.map((x) => [x.key, x])).values()].map((x) => ({ name: x.name, ended: !now.some((y) => y.key === x.key), less: bpOf(now, x.key) < bpOf(prev, x.key) }));
    const less = all.filter((x) => x.less);
    return (less.length > 0 ? less : all.filter((x) => x.ended)).map((x) => ({ name: x.name, ...(x.ended ? {} : { reduced: true as const }) }));
  };
  // 그날부터 끝까지의 이번 배정 최대(1인 상한까지 적용, D95)가 커지는 날. 끝나는 달이 같으면 마지막 날 기준으로 한 줄
  const later: ReviewPerson['later'] = [];
  let endMonth = '';
  let lastBp = assignBp;
  // 신청 기준일부터 사업기간 시작 전까지 바뀌는 날도 봄 (신청 때는 못 쓰지만 협약변경으로 늘릴 수 있음, D92)
  const before = basis && steps.length > 0 && basis.date < from ? [...new Set([basis.date, ...changes])].filter((x) => x >= basis.date && x < from).sort().map(stepAt) : [];
  const line = [...before, ...steps];
  line.forEach((x, i) => {
    const bp = assignOf(line.slice(i));
    if (bp <= lastBp) return;
    lastBp = bp;
    const month = ymOf(dayBefore(x.from));
    const same = month === endMonth ? later.pop() : undefined;
    endMonth = month;
    const names = [...(same?.projects ?? []), ...freed(line[i - 1]!.from, x.from)];
    later.push({ from: asStart(x.from), bp, projects: names.filter((n, j) => names.findIndex((m) => m.name === n.name && m.reduced === n.reduced) === j) });
  });

  // 3책5공: 달마다
  let concurrent = 0;
  let pi = 0;
  let maxConcurrent = own.maxConcurrentProjects;
  let maxPI = own.maxPIProjects;
  const limit: LimitReached = {};
  const loads: { month: YearMonth; concurrent: number; max: number }[] = [];
  for (const m of active) {
    const list = items.get(`${p.id}|${m}`) ?? [];
    const counts = countLimitedProjects(list);
    const limits = strictestLimits([own, ...list.filter((i) => i.kind === 'project').map((i) => presetOf(i.id))]);
    concurrent = Math.max(concurrent, counts.concurrent);
    pi = Math.max(pi, counts.pi);
    maxConcurrent = Math.min(maxConcurrent, limits.maxConcurrent);
    maxPI = Math.min(maxPI, limits.maxPI);
    loads.push({ month: m, concurrent: counts.concurrent, max: limits.maxConcurrent });
    const hit = s.countsTowardLimit ? limitReached(counts, limits) : undefined;
    if (hit?.concurrent !== undefined) limit.concurrent = Math.max(limit.concurrent ?? 0, hit.concurrent);
    if (hit?.pi !== undefined) limit.pi = Math.max(limit.pi ?? 0, hit.pi);
  }

  const roles = s.staffing?.kind === 'roles' ? s.staffing : undefined;
  // 그 역할의 필요 인력이 없어도 과제의 최소 참여율은 지킴 (D99)
  const [minPI, minMember] = [minOf(s, 'PI'), minOf(s, 'member')];
  const needPI = roles?.pi && minPI;
  const needMember = roles?.member && minMember;
  const open = limit.concurrent === undefined;
  const canPI = open && limit.pi === undefined && assignBp >= minPI;
  // '최소로 배정'에서 연구책임자만 필요하면 참여연구원 자리가 없음. 목표 맞추기(인원 추가 허용)·최대로 배정은 필요 인원보다 더 넣을 수 있음
  const onlyLead = !!roles?.pi && !roles.member;
  const more = s.plan?.method === 'max' || (s.plan?.method === 'target' && !s.plan.noExtra);
  const canMember = open && (more || !onlyLead) && assignBp >= minMember;
  const lowest = Math.min(...[needPI, needMember].filter((x) => x !== undefined), (needPI === undefined && needMember === undefined) || (onlyLead && more) ? minMember : Infinity);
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
          : assignBp < lowest
            ? 'cap'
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
  const partial = mine && (startDateOf(mine.start) !== startDateOf(whole.start) || endDateOf(mine.end) !== endDateOf(whole.end));
  const segment = (a: string, b: string): YearSeg => {
    const inside = steps.filter((x) => x.from >= a && x.from <= b);
    const load = loads.filter((x) => x.month >= ymOf(a) && x.month <= ymOf(b));
    const own = active.filter((m) => m >= ymOf(a) && m <= ymOf(b));
    const perBp = unitRaw(p, own, a > from ? a : from, b < to ? b : to);
    return {
      months: own.length,
      parts: perBp === undefined ? [] : [perBp],
      active: inside.length > 0,
      usableBp: usableOf(withBase(inside)),
      assignBp: assignOf(withBase(inside)),
      usedBp: Math.max(0, ...withBase(inside).map((x) => x.used)),
      // 협약변경은 과제가 시작한 뒤에 하므로 1차는 신청한 값 그대로
      ...(ymOf(a) > ymOf(whole.start) && assignOf(inside) > assignOf(withBase(inside)) ? { amend: { usableBp: usableOf(inside), assignBp: assignOf(inside), usedBp: Math.max(0, ...inside.map((x) => x.used)) } } : {}),
      ...(perBp !== undefined ? { perBp } : {}),
      limited: load.some((x) => x.concurrent >= x.max),
      wouldLimit: load.some((x) => x.concurrent + (s.countsTowardLimit ? 1 : 0) >= x.max),
    };
  };
  const years = project.periods.map((x) => segment(startDateOf(x.start), endDateOf(x.end)));
  // 기간 전체의 금액도 연차마다 버린 값의 합 (D86)
  const all: PlanSeg = { ...segment(startDateOf(whole.start), endDateOf(whole.end)), parts: years.flatMap((x) => x.parts) };
  const amount = all.perBp === undefined ? undefined : segAmount(all, usableBp, resolvePreset(d.presets, undefined).rounding);
  const salaries: ReviewPerson['salaries'] = [];
  for (const m of active.length > 0 ? active : months.slice(-1)) {
    const record = salaryForMonth(p, m);
    const annual = record && annualTotal(record.components);
    if (annual !== undefined && annual !== salaries.at(-1)?.annual) salaries.push({ from: m, annual });
  }
  const review: ReviewPerson = {
    personId: p.id,
    name: p.name,
    position: p.position,
    usableBp,
    assignBp,
    ...whyOf(steps),
    byYear: project.periods.map((x, i) => ({ year: x.year, usableBp: years[i]!.usableBp, assignBp: years[i]!.assignBp, ...whyOf(steps.filter((y) => y.from >= startDateOf(x.start) && y.from <= endDateOf(x.end))), ...(years[i]!.amend ? { amendBp: years[i]!.amend.assignBp } : {}) })),
    ...(p.piCapable ? { piCapable: true } : {}),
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
    salaries,
    ...(reason ? { reason } : {}),
    canPI: !reason && canPI,
    canMember: !reason && canMember,
  };
  return { review, whole: all, years, annual: active.length > 0 ? (salaries[0]?.annual ?? 0) : 0 };
}

/** 참여율 1bp(0.01%)의 금액(정확값) = Σ 달마다 연봉 ÷ 12 × (그 달 참여 일수 ÷ 그 달 일수). 적용할 연봉이 한 달도 없으면 undefined */
function unitRaw(p: Person, active: readonly YearMonth[], from: string, to: string): bigint | undefined {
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
    raw += (BigInt(annual) * BigInt(last - first + 1) * FINE_SCALE) / BigInt(days); // FINE_SCALE은 일수로 나누어떨어짐
  }
  return known ? raw : undefined;
}

/** 이 사람을 책임자로 정할 수 없는 이유. rateBp = 책임자 참여율 */
export function leadProblem(p: ReviewPerson | undefined, minBp: number, rateBp = minBp): LeadProblem | undefined {
  if (!p) return 'missing';
  if (p.reason === 'beforeHire' || p.reason === 'afterResign' || p.reason === 'leave') return 'absent';
  if (p.limit) return 'limit';
  if (p.usableBp < Math.max(1, minBp)) return 'low';
  if (p.assignBp < Math.max(1, minBp)) return 'cap';
  return rateBp < minBp ? 'rateLow' : rateBp > p.assignBp ? 'rateHigh' : undefined;
}

/** 직접 넣은 배정 참여율 중 쓸 수 없는 것 (D84). 0%는 '넣지 않음'이라 늘 쓸 수 있음. minOfPerson = 그 사람이 지켜야 하는 최소 참여율(bp, D99) */
function fixedErrorsOf(persons: readonly ReviewPerson[], fixed: ReadonlyMap<string, number>, minOfPerson: (id: string) => number): FixedError[] {
  return persons.flatMap((p): FixedError[] => {
    const rateBp = fixed.get(p.personId);
    if (!rateBp) return [];
    const absent = p.reason === 'beforeHire' || p.reason === 'afterResign' || p.reason === 'leave';
    const minBp = minOfPerson(p.personId);
    const kind = absent ? 'absent' : p.limit?.concurrent !== undefined ? 'limit' : rateBp > p.assignBp ? 'over' : rateBp < minBp ? 'under' : undefined;
    return kind ? [{ personId: p.personId, rateBp, maxBp: p.assignBp, ...(kind === 'under' ? { minBp } : {}), kind }] : [];
  });
}

/** 필요 인력 판정과 배정 제안 (D81). uncapped = 1인 상한을 뺐을 때의 값 (부족 원인을 나눌 때만 계산) */
function propose(d: Dataset, s: CapacityScenario, project: Project, persons: readonly ReviewPerson[], looks: readonly Look[], uncapped: () => Look[]): Pick<ReviewResult, 'verdict' | 'fixedErrors' | 'proposal' | 'plan'> {
  const method = s.plan?.method ?? 'min';
  const roles = s.staffing?.kind === 'roles' ? s.staffing : undefined;
  const staffed = s.staffing !== undefined && (s.staffing.kind === 'total' || !!s.staffing.pi || !!s.staffing.member);
  const byYear = method === 'target' && s.targetByYear !== undefined;
  const wished = (x: { cash?: number; inKind?: number } | undefined, seg: number) => (['cash', 'inKind'] as const).flatMap((kind) => (x?.[kind] ? [{ seg, kind, amount: x[kind]! }] : []));
  const targets = method !== 'target' ? [] : byYear ? project.periods.flatMap((x, i) => wished(s.targetByYear![x.year], i)) : wished({ cash: s.targetCash, inKind: s.targetInKind }, 0);
  const listed = new Set(persons.map((p) => p.personId));
  /** 직접 넣은 배정 참여율. 대상 인원에서 뺀 사람의 값은 쓰지 않음 */
  const fixed = new Map(Object.entries(s.fixedRates ?? {}).flatMap(([id, rate]) => (listed.has(id) ? [[id, Math.round(rate * 100)] as const] : [])));
  const errors = fixedErrorsOf(persons, fixed, (id) => rateToBp(directMinRate(s, roles?.pi && id === s.piPersonId ? 'PI' : 'member')));
  const wrong = errors.length > 0 ? { fixedErrors: errors } : {};
  const direct = [...fixed.values()].some((bp) => bp > 0);
  /** [+ 배정]으로 넣은 사람 (D104) */
  const include = new Set((s.includeIds ?? []).filter((id) => listed.has(id)));
  if (!staffed && !direct && include.size === 0 && (method === 'min' || (method === 'target' && targets.length === 0))) return {};

  // 책임자: 고른 사람만
  const leadMin = roles?.pi ? scenarioMinRate(s, 'PI') : 0;
  const minBp = rateToBp(leadMin);
  const leadBp = roles?.pi ? Math.round(leadRate(s, leadMin) * 100) : 0;
  const problem = !roles?.pi ? undefined : s.piPersonId === undefined ? 'unset' : leadProblem(persons.find((p) => p.personId === s.piPersonId), minBp, leadBp);

  const toPlan = (list: readonly Look[], cash: ReadonlySet<string> = new Set()): PlanPerson[] =>
    list.map((x) => ({
      id: x.review.personId,
      canMember: x.review.canMember && listed.has(x.review.personId),
      fund: cash.has(x.review.personId) ? 'cash' : x.review.fund,
      annual: x.annual,
      assignBp: x.review.assignBp,
      ...(fixed.has(x.review.personId) ? { fixedBp: fixed.get(x.review.personId)! } : {}),
      ...(include.has(x.review.personId) ? { include: true } : {}),
      segs: byYear ? x.years : [x.whole],
    }));
  const options: PlanOptions = {
    method,
    order: s.plan?.order ?? 'room',
    ...(s.staffing ? { staffing: s.staffing } : {}),
    minBp: rateToBp(scenarioMinRate(s, 'member')),
    ...(roles?.pi && !problem ? { lead: { id: s.piPersonId!, bp: leadBp } } : {}),
    raiseLead: s.plan?.raisePI === true,
    noExtra: s.plan?.noExtra === true,
    limitLast: s.margin?.limitLast === true,
    reserveBp: Math.round((s.margin?.reserve ?? 0) * 100), // 100%를 넘을 수 있어 rateToBp를 쓰지 않음
    targets,
    rounding: resolvePreset(d.presets, undefined).rounding,
  };
  if (errors.length > 0) return { ...(staffed ? { verdict: { ok: false, short: { pi: problem ? 1 : 0, member: 0, rateBp: 0 }, ...(problem ? { lead: problem } : {}) } } : {}), ...wrong };
  const people = toPlan(looks);
  const run = runPlan(people, options);
  const ok = !problem && run.short.member === 0 && run.short.rateBp === 0;
  const verdict = staffed ? { verdict: { ok, short: { pi: problem ? 1 : 0, ...run.short }, ...(problem ? { lead: problem } : {}) } } : {};
  if (!ok) return verdict;

  const picks = [...run.rates].map(([personId, rates]): ReviewPick => {
    const role = personId === options.lead?.id ? 'PI' : 'member';
    const rate = Math.max(...rates) / 100;
    const segs = people.find((p) => p.id === personId)!.segs;
    if (!byYear || rates.every((bp, i) => !segs[i]!.active || bp / 100 === rate)) return { personId, role, rate };
    return { personId, role, rate, years: Object.fromEntries(rates.flatMap((bp, i) => (bp > 0 ? [[project.periods[i]!.year, bp / 100]] : []))) };
  });
  return { ...verdict, ...(picks.length > 0 ? { proposal: picks } : {}), plan: { ...describe(people, run, options, project, new Map(looks.map((x) => [x.review.personId, x.years]))), ...explain(), ...amend() } };

  /** 신청 계획에서 시작해, 늘릴 수 있는 사람이 있는 연차만 목표까지 더 올림 (D92) */
  function amend(): Pick<ReviewPlan, 'amended'> {
    if (!byYear || !s.plan?.amend) return {};
    const yearsOf = new Map(looks.map((x) => [x.review.personId, x.years]));
    const wider = people.map((p) => ({ ...p, segs: yearsOf.get(p.id)!.map((x): PlanSeg => ({ ...x, ...x.amend })) }));
    const open = targets.filter((t) => people.some((p) => p.fund === t.kind && yearsOf.get(p.id)![t.seg]!.amend));
    const next = runPlan(wider, { ...options, targets: open, start: run.rates });
    const { cash, inKind, years, people: after } = describe(wider, next, options, project, yearsOf);
    const changed = project.periods.flatMap((x, i) => {
      const personIds = [...next.rates].flatMap(([id, row]) => (row[i]! > (run.rates.get(id)?.[i] ?? 0) ? [id] : []));
      return personIds.length > 0 ? [{ year: x.year, personIds }] : [];
    });
    return { amended: { cash, inKind, years, changed, people: Object.fromEntries([...next.rates.keys()].map((id) => [id, after[id]?.amount === undefined ? {} : { amount: after[id].amount }])) } };
  }

  /** 목표마다 채운 금액·부족 원인, 현물 → 현금 참고 */
  function explain(): Pick<ReviewPlan, 'targets' | 'toCash'> {
    const gaps = run.targets.some((t) => !t.done && t.got < t.amount);
    const free = gaps && options.reserveBp > 0 ? runPlan(people, { ...options, reserveBp: 0 }) : run;
    const limited = gaps && (s.margin?.personCap ?? 100) < 100;
    const loose = limited ? runPlan(toPlan(uncapped()), { ...options, reserveBp: 0 }) : free;
    // 남은 금액이 최소 참여율만큼도 안 돼 사람을 더 넣지 못한 몫: 필요 인력의 'n% 이상'만 남기고 과제의 최소를 풀어 봄 (D99)
    const floored = gaps && !!s.minRate;
    const open = floored ? runPlan(toPlan(limited ? uncapped() : looks), { ...options, reserveBp: 0, minBp: rateToBp(scenarioMinRate({ ...s, minRate: undefined }, 'member')) }) : loose;
    const list = run.targets.map((t, i): ReviewTargetResult => {
      const base = { ...(byYear ? { year: project.periods[t.seg]!.year } : {}), kind: t.kind, target: t.amount, got: t.got };
      if (t.over) return { ...base, over: true };
      if (t.done) return base;
      // 여유를 풀면 채워지는 만큼이 그 원인의 몫. 다 채워지면 끝자리 잔액까지 그 원인에 넣어 합을 맞춤
      const upTo = (r: PlanRun) => (r.targets[i]!.done ? t.amount : Math.max(t.got, r.targets[i]!.got));
      const a = free === run ? t.got : upTo(free);
      const b = loose === free ? a : Math.max(a, upTo(loose));
      const c = open === loose ? b : Math.max(b, upTo(open));
      return { ...base, short: { amount: t.amount - t.got, reserve: a - t.got, cap: b - a, ...(c > b ? { min: c - b } : {}), people: t.amount - c } };
    });
    return { targets: list, ...toCash(list) };
  }

  function toCash(list: readonly ReviewTargetResult[]): Pick<ReviewPlan, 'toCash'> {
    const got = (r: Pick<PlanRun, 'targets'>, kind: FundKind) => r.targets.reduce((n, t) => n + (t.kind === kind ? t.got : 0), 0);
    if (!list.some((t) => t.kind === 'cash' && t.short)) return {};
    const could = looks
      .filter((x) => listed.has(x.review.personId) && x.review.canMember && x.review.canCash && x.review.fund === 'inKind' && x.review.personId !== options.lead?.id && x.annual > 0)
      .sort((a, b) => Number(run.rates.has(a.review.personId)) - Number(run.rates.has(b.review.personId)) || (options.order === 'salary' ? b.annual - a.annual : 0) || b.review.assignBp - a.review.assignBp);
    const ids = new Set<string>();
    let best: PlanRun = run;
    for (const x of could) {
      const next = runPlan(toPlan(looks, new Set([...ids, x.review.personId])), options);
      if (next.short.member > 0 || got(next, 'cash') <= got(best, 'cash')) continue;
      ids.add(x.review.personId);
      best = next;
      if (best.targets.every((t) => t.kind !== 'cash' || t.done)) break;
    }
    if (ids.size === 0) return {};
    const short = best.targets.reduce((n, t) => n + (t.kind === 'cash' && !t.done ? t.amount - t.got : 0), 0);
    return { toCash: { personIds: [...ids], gain: got(best, 'cash') - got(run, 'cash'), short, inKindLoss: Math.max(0, got(run, 'inKind') - got(best, 'inKind')) } };
  }
}

/** 제안대로 배정했을 때의 금액과 배정 후 상태 */
function describe(people: readonly PlanPerson[], run: PlanRun, o: PlanOptions, project: Project, yearsOf: ReadonlyMap<string, YearSeg[]>): Omit<ReviewPlan, 'targets' | 'toCash'> {
  const out: ReviewPlan['people'] = {};
  const years = project.periods.map((x): ReviewPlanYear => ({ year: x.year, start: x.start, end: x.end, months: monthRange(ymOf(x.start), ymOf(x.end)).length, cash: 0, inKind: 0, people: {} }));
  const sums = { cash: 0, inKind: 0 };
  const direct = { cash: 0, inKind: 0 };
  const none = new Map<string, number[]>();
  const tally: { busy: Tally; full: Tally } = { busy: { people: 0, added: 0, ids: [] }, full: { people: 0, added: 0, ids: [] } };
  const count = (x: Tally, id: string, now: boolean, before: boolean) => {
    if (!now) return;
    x.people++;
    x.ids.push(id);
    if (!before) x.added++;
  };
  let beforeBp = 0;
  let leftBp = 0;
  let blockedBp = 0;
  let noSalary = 0;
  for (const p of people.filter(present)) {
    const rates = run.rates.get(p.id);
    const used = Math.max(...p.segs.map((x) => (x.active ? x.usedBp : 0)));
    const totalBp = Math.max(...p.segs.map((x, i) => (x.active ? x.usedBp + (rates?.[i] ?? 0) : 0)));
    const left = leftAfter(p, run.rates);
    const blocked = blockedAfter(p, run.rates);
    beforeBp += leftAfter(p, none);
    leftBp += left;
    if (blocked) blockedBp += left;
    count(tally.busy, p.id, totalBp >= CHECK_YEARS_BP, used >= CHECK_YEARS_BP);
    count(tally.full, p.id, blocked, blockedAfter(p, none));
    let amount: number | undefined;
    if (rates) {
      const known = p.segs.some((x) => x.active && x.perBp !== undefined);
      if (known) amount = 0;
      else noSalary++;
      yearsOf.get(p.id)!.forEach((x, i) => {
        // 구간이 하나면 기간 전체에 같은 참여율, 아니면 연차마다 (rates[i])
        const rateBp = x.active ? (rates.length === 1 ? rates[0]! : rates[i]!) : 0;
        const won = x.perBp === undefined ? undefined : segAmount(x, rateBp, o.rounding);
        years[i]!.people[p.id] = { rateBp, months: x.months, ...(won !== undefined ? { amount: won } : {}) };
        years[i]![p.fund] += won ?? 0;
        if (amount !== undefined) amount += won ?? 0;
      });
      sums[p.fund] += amount ?? 0;
      if (p.fixedBp !== undefined) direct[p.fund] += amount ?? 0;
    }
    out[p.id] = { totalBp, leftBp: left, ...(amount !== undefined ? { amount } : {}) };
  }
  return { method: o.method, ...sums, direct, extra: o.staffing ? run.extra : 0, noSalary, people: out, years, after: { beforeBp, leftBp, blockedBp, reserveBp: o.reserveBp, reserveShortBp: Math.max(0, o.reserveBp - (leftBp - blockedBp)), ...tally } };
}

/** [이 구성으로 과제 만들기]: 과제 1개 + 사람마다 총 사업기간 참여율 배정 한 줄(과제 기간 ∩ 재직 기간), 연차마다 다르면 연차별 배정. 재원은 고른 지급구분에 맞는 값 (D77) */
export function reviewToProject(d: Dataset, s: CapacityScenario, picks: readonly ReviewPick[], opts: { projectId: string; newId: () => string }): { project: Project; assignments: Assignment[] } {
  const project: Project = { ...scenarioProject(s), id: opts.projectId, code: '', name: s.name.trim() };
  let next: Dataset = { ...d, projects: [...d.projects, project] };
  for (const x of picks) {
    const person = d.persons.find((p) => p.id === x.personId);
    const fund = x.fund && person ? { fundSource: reviewFundSource(person, project, d.company, x.fund) } : {};
    if (x.years) {
      for (const [year, rate] of Object.entries(x.years)) next = { ...next, assignments: setYearRate(next, { personId: x.personId, projectId: project.id, year: Number(year), rate, newId: opts.newId }) ?? next.assignments };
      next = { ...next, assignments: setPairAttrs(next, x.personId, project.id, { role: x.role, ...fund }) };
      continue;
    }
    const assignments = setPairRate(next, { personId: x.personId, projectId: project.id, rate: x.rate, newId: opts.newId, attrs: { role: x.role, ...fund } });
    if (assignments) next = { ...next, assignments };
  }
  return { project, assignments: next.assignments.filter((a) => a.projectId === project.id) };
}
