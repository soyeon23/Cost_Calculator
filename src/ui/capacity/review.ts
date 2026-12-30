/** '신규 과제 검토' 화면용 순수 함수 (개편 4차 G3, D68). 계산은 engine/projectReview.ts가 하고, 여기서는 입력 읽기와 문구만. 엑셀 시트도 같은 문구를 쓴다 */
import type { CapacityScenario, CompanySettings, ReviewPick, ReviewStaffing, Role } from '../../domain/types';
import type { AssumptionProblem } from '../../engine/assumptions';
import { scenarioMinRate } from '../../engine/minRate';
import { leadProblem, type FixedError, type LaterProject, type LeadProblem, type MaxWhy, type ReviewPerson, type ReviewPlan, type ReviewResult, type ReviewTargetResult } from '../../engine/projectReview';
import { ROLE_LABEL } from '../sheet/model';
import { fmtNum } from '../util';
import { fmtBp } from './model';

/** 화면·엑셀이 함께 쓰는 세 낱말 (D100): 지금 참여율 / 더 넣을 수 있음 / 이번 배정 */
export const NOW_LABEL = '지금 참여율';
export const MORE_LABEL = '더 넣을 수 있음';
export const PICK_LABEL = '이번 배정';
export const REVIEW_NOTICE = `'${MORE_LABEL}'은 남은 참여율을 모두 쓴다고 가정한 상한 · 참여율은 실제 업무 비중으로 정하세요(고시 제65조②)`;
export const fundNote = (c: Pick<CompanySettings, 'specialistRegistered'>) =>
  c.specialistRegistered
    ? '전문연구사업자로 신고한 회사라 사업기간에 재직하는 전원 현금 가능(고시 제65조④제2호) · 지급구분 제안은 관행 기준이라 바꿀 수 있음(설정 › 현물 우선 직급)'
    : '재원은 기본 현물 · 공고일을 넣으면 6개월 전 이후 입사자만 현금 가능(고시 제65조④)';
/** 지급구분 제안과 이유: '제안 현물 · 직급 '이사': 현물 우선 직급'. 현금 가능이 아니면 고정 이유 */
export const fundWhy = (p: Pick<ReviewPerson, 'canCash' | 'suggested'>) => (p.canCash && p.suggested ? `제안 ${KIND_LABEL[p.suggested.kind]} · ${p.suggested.why}` : '현금 근거 없음 · 현물 고정');
export const KIND_LABEL = { inKind: '현물', cash: '현금' } as const;
/** 전문연구사업자로 현금 가능 판정을 했을 때, 현금 가능 합계와 함께 */
export const SPECIALIST_CAUTION = '사업 공고에 따라 전문연구사업자 현금 계상 제한이나 기관부담금 현금·현물 비율 조건이 있을 수 있음 — 공고 확인';

/** 필요 인력 입력칸의 글자 그대로 (쓰는 중인 값도 담음) */
export interface StaffingForm {
  kind: ReviewStaffing['kind'];
  /** 연구책임자 1명 필요 (한 명 고정, D81) */
  pi: boolean;
  piRate: string;
  memberCount: string;
  memberRate: string;
  total: string;
}
const str = (n: number | undefined) => (n === undefined ? '' : String(n));

export function staffingForm(s: ReviewStaffing | undefined): StaffingForm {
  const roles = s?.kind === 'roles' ? s : undefined;
  return {
    kind: s?.kind ?? 'roles',
    pi: roles?.pi !== undefined,
    piRate: str(roles?.pi?.minRate),
    memberCount: str(roles?.member?.count),
    memberRate: str(roles?.member?.minRate),
    total: str(s?.kind === 'total' ? s.rate : undefined),
  };
}

const RATE_RE = /^\d+(\.\d{1,2})?$/;

/** 입력 → 필요 인력. 비워 두면 staffing 없음(판정하지 않음). 최소 참여율을 비우면 0% = 1명당 조금이라도 여유가 있으면 됨 */
export function readStaffing(f: StaffingForm): { staffing?: ReviewStaffing; errors: string[] } {
  const errors: string[] = [];
  if (f.kind === 'total') {
    const t = f.total.trim();
    if (t === '') return { errors };
    if (!RATE_RE.test(t) || Number(t) <= 0 || Number(t) > 100_000) return { errors: ['총 필요 참여율: 0보다 큰 숫자, 소수 둘째 자리까지 (300 = 3명분)'] };
    return { staffing: { kind: 'total', rate: Number(t) }, errors };
  }
  const read = (label: string, count: string, rate: string) => {
    const [c, r] = [count.trim(), rate.trim()];
    if (c === '' && r === '') return undefined;
    if (!/^\d+$/.test(c) || Number(c) > 1000 || (Number(c) === 0 && r !== '')) errors.push(`${label}: 인원 수를 1 이상 정수로 입력하세요`);
    if (r !== '' && (!RATE_RE.test(r) || Number(r) > 100)) errors.push(`${label}: 최소 참여율은 0~100, 소수 둘째 자리까지`);
    return Number(c) === 0 ? undefined : { count: Number(c), minRate: Number(r || 0) };
  };
  const pi = f.pi ? read('연구책임자', '1', f.piRate) : undefined;
  const member = read('참여연구원', f.memberCount, f.memberRate);
  if (errors.length > 0 || (!pi && !member)) return { errors };
  return { staffing: { kind: 'roles', ...(pi ? { pi } : {}), ...(member ? { member } : {}) }, errors };
}

export function staffingText(s: ReviewStaffing | undefined): string {
  if (!s) return '입력 안 함';
  if (s.kind === 'total') return `총 필요 참여율 ${fmtBp(s.rate * 100)} (${headcount(s.rate * 100)})`;
  const one = (label: string, x: { count: number; minRate: number } | undefined) => (x ? [`${label} ${x.count}명 × ${x.minRate}% 이상`] : []);
  return [...one('연구책임자', s.pi && { ...s.pi, count: 1 }), ...one('참여연구원', s.member)].join(' + ') || '입력 안 함';
}

// ───────── 과제의 최소 참여율 (D99) ─────────
type MinRates = Pick<CapacityScenario, 'staffing' | 'minRate'>;
export const MIN_RATE_LABEL = '최소 참여율 (공고 기준)';
export const MIN_RATE_HINT = '공고에서 정한 과제별 최소 참여율';
export const MIN_RATE_RULE = '한 사람의 참여율은 0%(불참) 또는 최소 참여율 이상 · 비우면 검사 안 함';
/** 툴팁·안내에 쓰는 한 줄. 필요 인력의 'n% 이상'이 더 크면 그 값과 이유. 최소를 정하지 않았으면 빈 글자 */
export function minRateText(s: MinRates, role: Role = 'member'): string {
  if (!s.minRate) return '';
  const min = scenarioMinRate(s, role);
  return min > s.minRate ? `최소 참여율 ${min}% (② 필요 인력 기준, 이 과제의 최소 ${s.minRate}%보다 커서 우선)` : `이 과제의 최소 참여율 ${s.minRate}% (공고 기준, ① 과제 정보에서 변경)`;
}

/** 인원 환산: 36000bp → '약 3.6명분' (소수 첫째 자리 반올림). 반올림하면 0이 되는 값은 '0.1명분 미만' */
export const headcount = (bp: number) => {
  const tenths = Math.round(bp / 1000);
  return tenths === 0 && bp > 0 ? '0.1명분 미만' : `약 ${(tenths / 10).toFixed(1)}명분`;
};

/** 기존 과제 종료 시점 (D88·D92): 시점마다 한 줄 '2027-09~ 협약변경 시 최대 89% (A과제·B과제)' */
export const LATER_TITLE = '기존 과제 종료 시점';
export const LATER_MAX = '협약변경 시 최대';
export const AMEND_WHEN = '협약변경 시';
/** '더 넣을 수 있음'의 기준: 공고일을 넣지 않았으면 오늘 (D92·D100) */
export const moreBasis = (s: Pick<CapacityScenario, 'announceDate'>) => (s.announceDate ? '공고일 기준' : '오늘 기준');
/** '더 넣을 수 있음' 열 머리의 설명: 큰 숫자와 그 아래 협약변경 줄 (D95·D100) */
export const USABLE_HINT = `큰 숫자 = 신청할 때 이 과제에 넣을 수 있는 최대 참여율(1인 상한 − ${NOW_LABEL})\n'${AMEND_WHEN}' 줄 = ${LATER_TITLE}부터 협약변경으로 늘릴 수 있는 최대(1인 상한까지)`;
export const laterName = (x: LaterProject) => (x.reduced ? `${x.name} 참여율 감소` : x.name);
export const laterText = (p: Pick<ReviewPerson, 'later'>) => p.later.map((x) => `${x.from}~ ${LATER_MAX} ${fmtBp(x.bp)} (${x.projects.map(laterName).join('·')})`).join('\n');
export type LimitCounts = Pick<ReviewPerson, 'concurrent' | 'maxConcurrent' | 'pi' | 'maxPI'>;
/** 3책5공 글자: 모든 화면·엑셀이 같은 형식 (D91). 화면은 components/LimitCount.tsx */
export const limitText = (s: LimitCounts) => `책임 ${s.pi}/${s.maxPI} · 참여 ${s.concurrent}/${s.maxConcurrent}`;
/** 현금 가능 판정 (지급구분으로 고른 값이 아님) */
export const canCashText = (p: Pick<ReviewPerson, 'canCash' | 'specialist'>) => (p.specialist ? '현금 가능(전문연구사업자)' : p.canCash ? '현금 가능(신규채용)' : '현물만');

const piOver = (p: ReviewPerson) => `책임 과제 ${p.limit!.pi! + 1}개가 됨`;

/** 이름 아래 판정 칩 (D95·D100): '가능'이면 없음. 제외·조건부는 고칠 일이 아니라 회색, 최소에 못 미치는데 직접 배정한 사람만 주황 */
export function judgeChip(p: ReviewPerson, s: MinRates, direct = false): { text: string; tone: 'muted' | 'orange' } | undefined {
  const text = judgeText(p, s, direct);
  return text === '가능' ? undefined : { text, tone: p.reason && direct ? 'orange' : 'muted' };
}

/** 판정 글자(엑셀은 열, 화면은 칩): '가능' / '참여연구원만 가능 (…)' / '제외: …'. direct = 최소 참여율에 못 미쳐도 직접 넣어 배정한 사람 (D84) */
export function judgeText(p: ReviewPerson, s: MinRates, direct = false): string {
  const need = s.staffing?.kind === 'roles' ? s.staffing : undefined;
  if (direct && p.reason) return '직접 배정 (최소 참여율에 못 미침)';
  switch (p.reason) {
    case 'beforeHire':
      return '제외: 입사 전';
    case 'afterResign':
      return '제외: 퇴사 후';
    case 'leave':
      return '제외: 휴직';
    case 'limit':
      return `제외: 3책5공 (${p.limit?.concurrent !== undefined ? `동시수행 ${p.limit.concurrent + 1}개가 됨` : piOver(p)})`;
    case 'low': {
      const roles = (['PI', 'member'] as const).filter((x) => (x === 'PI' ? need?.pi : need?.member));
      const min = Math.min(...(roles.length > 0 ? roles : (['member'] as const)).map((x) => scenarioMinRate(s, x)));
      return min > 0 ? `제외: 여유 부족 (${min}% 미만)` : '제외: 여유 없음';
    }
    case 'cap':
      return `제외: 여유 부족 (1인 상한 때문에 최대 ${fmtBp(p.assignBp)})`;
  }
  if (!p.canPI && (!need || need.pi)) return `참여연구원만 가능 (연구책임자: ${p.limit?.pi !== undefined ? piOver(p) : `${scenarioMinRate(s, 'PI')}% 미만`})`;
  if (!p.canMember && need?.member) return `연구책임자만 가능 (참여연구원: ${scenarioMinRate(s, 'member')}% 미만)`;
  return '가능';
}

// ───────── 연구책임자 (D81) ─────────
const LEAD_PROBLEM: Record<Exclude<LeadProblem, 'unset'>, string> = {
  missing: '대상 인원이 아님',
  absent: '사업기간에 재직하지 않거나 휴직',
  limit: '3책5공 상한',
  low: '여유가 최소 참여율보다 적음',
  cap: '1인 상한 때문에 최소 참여율에 못 미침',
  rateLow: '책임자 참여율이 최소 참여율보다 작음',
  rateHigh: '책임자 참여율이 이번 배정 최대를 넘음',
};
/** 후보 목록의 이유: 숫자까지 */
export function leadWhy(x: LeadProblem, p: ReviewPerson | undefined): string {
  if (x === 'unset') return '';
  if (x === 'limit' && p?.limit) return p.limit.concurrent !== undefined ? `동시수행 ${p.limit.concurrent + 1}개가 됨` : piOver(p);
  if ((x === 'cap' || x === 'rateHigh') && p) return `${LEAD_PROBLEM[x]} (${fmtBp(p.assignBp)})`;
  return LEAD_PROBLEM[x];
}
/** 책임자 후보: '연구책임자 가능'으로 체크한 사람 → 고를 수 있는 사람 → 투입 가능 참여율이 큰 순 */
export function leadCandidates(persons: readonly ReviewPerson[], minRate: number): { person: ReviewPerson; problem?: LeadProblem; text: string }[] {
  return persons
    .map((person) => {
      const problem = leadProblem(person, Math.round(minRate * 100));
      const text = [`${person.piCapable ? '★ ' : ''}${person.name}`, person.position, limitText(person), `${MORE_LABEL} ${fmtBp(person.usableBp)}`].filter(Boolean).join(' · ') + (problem ? ` — ${leadWhy(problem, person)}` : '');
      return { person, ...(problem ? { problem } : {}), text };
    })
    .sort((a, b) => Number(!!b.person.piCapable) - Number(!!a.person.piCapable) || Number(!!a.problem) - Number(!!b.problem) || b.person.usableBp - a.person.usableBp);
}

// ───────── 배정 방식과 결과 (D81) ─────────
export const METHOD_LABEL = { min: '최소로 배정', target: '목표 금액에 맞춰 배정', max: '최대로 배정' } as const;
export const METHOD_HINT = { min: '필요 인력 조건만 맞춤', target: '입력한 현금·현물 금액이 될 때까지 참여율을 올림', max: '1인 상한까지 최대한 넣음' } as const;
export const ORDER_LABEL = { room: '여유 큰 순', salary: '연봉 높은 순(적은 인원)', even: '고르게 나눠서' } as const;
export const PLAN_NOTICE = '참여율은 실제 업무 비중으로 정해야 함(고시 제65조②) — 배정 결과는 계획 검토용';
/** '최대 인건비'의 뜻 (D84) */
export const maxCostHint = (months: number) => `남은 참여율을 전부 이 과제에 넣었을 때 · 사업기간 ${months}개월 합계`;

/** '최대 n%'의 근거 (D84·D92): '최대 90% = 1인 상한 100% − 기존 참여율 10% (공고일 2027-02-15 기준: A과제 10%)' */
export function maxWhyText({ assignBp, maxWhy: w }: Pick<ReviewPerson, 'assignBp' | 'maxWhy'>): string {
  if (!w) return '사업기간에 참여할 수 있는 달 없음';
  const max = `최대 ${fmtBp(assignBp)} = 1인 상한 ${fmtBp(w.capBp)}`;
  if (w.usedBp === 0) return `${max} (기존 참여 과제 없음)`;
  const why = w.base
    ? `${w.base.today ? '오늘' : '공고일'} ${w.base.date} 기준: ${w.base.projects.map((x) => `${x.name} ${fmtBp(x.bp)}`).join(', ')}`
    : `남은 참여율이 가장 적은 ${w.span!.from === w.span!.to ? w.span!.from : `${w.span!.from}~${w.span!.to}`}${w.span!.more ? ' 등' : ''} 기준`;
  return `${max} − 기존 참여율 ${fmtBp(w.usedBp)} (${why})`;
}
/** 한 사람의 '최대 n%' 근거. 연차마다 따로 배정하면 연차마다 한 줄 */
export const maxHint = (p: Pick<ReviewPerson, 'assignBp' | 'maxWhy' | 'byYear'>, byYear: boolean) =>
  byYear ? p.byYear.map((y) => `${y.year}차: ${maxWhyText(y)}${y.amendBp !== undefined ? ` · 협약변경 시 최대 ${fmtBp(y.amendBp)}` : ''}`).join('\n') : maxWhyText(p);

// ───────── 신청 기준일과 협약변경 (D92) ─────────
export const ANNOUNCE_LABEL = '공고일 (신청 기준일)';
export const ANNOUNCE_HINT = '이 날짜에 진행 중인 과제를 기준으로 신청 가능한 참여율을 계산합니다';
export const announceEmpty = (today: string) => `공고일을 넣으면 그 날짜 기준으로 계산 (지금은 오늘 ${today} 기준)`;
export const APPLY_PLAN = '신청 계획';
export const AMEND_PLAN = '협약변경 반영';
export const AMEND_TAG = '협약변경 필요';
export const AMEND_OPTION = '협약변경 반영 계획 보기';
export const AMEND_HINT = '기존 과제가 끝난 뒤의 연차(2차부터)를 늘어난 최대 참여율까지, 연차별 목표에 맞춰 올린 계획\n신청 계획은 그대로 두고 따로 보여 줌 · 과제 만들기와 가정으로 포함은 신청 계획 기준';
/** 협약변경으로 늘어난 연차의 참여율: ['2차 60%', '3~4차 70%']. 이어지는 연차의 값이 같으면 묶음 */
export function amendParts(plan: ReviewPlan | undefined, personId: string): string[] {
  const runs: { from: number; to: number; bp: number }[] = [];
  for (const { year, personIds } of plan?.amended?.changed ?? []) {
    if (!personIds.includes(personId)) continue;
    const bp = plan!.amended!.years.find((y) => y.year === year)!.people[personId]!.rateBp;
    const last = runs.at(-1);
    if (last && last.bp === bp && last.to === year - 1) last.to = year;
    else runs.push({ from: year, to: year, bp });
  }
  return runs.map((x) => `${x.from === x.to ? x.from : `${x.from}~${x.to}`}차 ${fmtBp(x.bp)}`);
}

/** 직접 넣은 배정 참여율의 오류: 칸 아래 문구 */
export const fixedErrorText = (e: FixedError) => (e.kind === 'over' ? `최대 ${fmtBp(e.maxBp)}` : e.kind === 'under' ? `최소 ${fmtBp(e.minBp!)}` : e.kind === 'limit' ? '3책5공 상한이라 배정할 수 없음' : '사업기간에 재직하지 않거나 휴직');

/** 배정 요약 한 줄 (현금·현물 각각, D84). target·left가 없으면 목표를 넣지 않은 것 */
export interface FundLine {
  kind: ReviewPerson['fund'];
  target?: number;
  direct: number;
  auto: number;
  /** 끝자리 조정으로 더한 금액. 없으면 생략 (D98) */
  tail?: number;
  /** 목표 − 직접 − 자동 − 끝자리 조정. 음수 = 목표 초과 */
  left?: number;
  over: boolean;
}
export function fundLines(plan: ReviewPlan): FundLine[] {
  return (['cash', 'inKind'] as const).map((kind) => {
    const goals = plan.targets.filter((t) => t.kind === kind);
    const tail = plan.tail?.[kind] ?? 0;
    const base = { kind, direct: plan.direct[kind], auto: plan[kind] - plan.direct[kind] - tail, ...(tail > 0 ? { tail } : {}) };
    if (goals.length === 0) return { ...base, over: false };
    const target = goals.reduce((n, t) => n + t.target, 0);
    return { ...base, target, left: target - plan[kind], over: goals.some((t) => t.over) };
  });
}
export const fundLineText = (x: FundLine) =>
  [`목표 ${x.target === undefined ? '없음' : `${fmtNum(x.target)}원`}`, `직접 배정 ${fmtNum(x.direct)}원`, `자동 배정 ${fmtNum(x.auto)}원`, ...(x.tail ? [`끝자리 조정 ${fmtNum(x.tail)}원`] : []), ...(x.left === undefined ? [] : [`남은 금액 ${fmtNum(x.left)}원`])].join(' · ');

/** 연봉 칸: '70,000,000', 기간 중 바뀌면 '70,000,000 → 2028-01 74,000,000' (D87). 표가 넓어지지 않게 변경마다 줄을 바꿈 */
export const salaryText = (p: Pick<ReviewPerson, 'salaries'>) => p.salaries.map((x, i) => (i === 0 ? fmtNum(x.annual) : `→ ${x.from} ${fmtNum(x.annual)}`)).join('\n');

// ───────── 연차별 배정 금액 (D86) ─────────
export const YEAR_COST_TITLE = '연차별 배정 금액';
/** 표 아래 한 줄. 급여 이력에 기간 중 연봉 변경이 있는 배정 인원은 예외라 이름을 적음 */
export function yearCostNote(r: Pick<ReviewResult, 'persons' | 'proposal'>): string {
  const changed = r.persons.filter((p) => p.salaries.length > 1 && r.proposal?.some((x) => x.personId === p.personId)).map((p) => p.name);
  return `연봉은 연차마다 같다고 보고 계산${changed.length > 0 ? ` · 급여 이력에 연봉 변경이 있는 ${changed.join(', ')}은(는) 그 달부터 바뀐 연봉으로 계산` : ''}`;
}

/** 한 사람의 이번 참여율: '30%' · 연차마다 다르면 '1차 20% · 2차 30%' */
export const pickRate = (x: Pick<ReviewPick, 'rate' | 'years'>) => (x.years ? Object.entries(x.years).map(([y, r]) => `${y}차 ${r}%`).join(' · ') : `${x.rate}%`);
/** 배정 제안 한 줄 */
export const proposalText = (picks: readonly ReviewPick[], s: Pick<CapacityScenario, 'staffing'>, nameOf: (id: string) => string) =>
  picks.map((x) => `${nameOf(x.personId)}(${s.staffing?.kind === 'roles' ? `${ROLE_LABEL[x.role]} ` : ''}${pickRate(x)})`).join(', ');

const targetName = (t: ReviewTargetResult) => `${t.year ? `${t.year}차년도 ` : ''}${KIND_LABEL[t.kind]} 목표`;
/** 목표 결과: 부족이면 원인을 나눠서, 채웠으면 잔액 */
export function targetTexts(t: ReviewTargetResult): { text: string; why?: string; state: 'short' | 'over' | 'ok' } {
  const got = `목표 ${fmtNum(t.target)}원 · 배정 ${fmtNum(t.got)}원${t.tail ? ` · 끝자리 조정 ${fmtNum(t.tail)}원 포함` : ''}`;
  if (t.over) return { state: 'over', text: `${targetName(t)}보다 ${fmtNum(t.got - t.target)}원 많음 (${got})`, why: '필요 인력(최소 참여율)과 직접 배정만으로 목표를 넘음' };
  if (!t.short) return { state: 'ok', text: `${targetName(t)} 채움 · ${t.got === t.target ? '잔액 없음' : `잔액 ${fmtNum(t.target - t.got)}원`} (${got})` };
  const { reserve, cap, min = 0, people } = t.short;
  return {
    state: 'short',
    text: `${targetName(t)} 대비 ${fmtNum(t.short.amount)}원 부족 (${got})`,
    why: [reserve > 0 ? `남겨둘 참여율 때문에 ${fmtNum(reserve)}원 덜 채움` : '', cap > 0 ? `1인 상한 때문에 ${fmtNum(cap)}원 덜 채움` : '', min > 0 ? `최소 참여율 때문에 ${fmtNum(min)}원 덜 채움` : '', people > 0 ? `인력 부족 ${fmtNum(people)}원` : ''].filter(Boolean).join(' · '),
  };
}

/** 배정 후 회사 전체 잔여: '311% (약 3.1명분) (그중 3책5공 상한으로 새 과제에 못 쓰는 잔여 40%)' */
export const afterLeftText = (a: ReviewPlan['after']) => `${fmtBp(a.leftBp)} (${headcount(a.leftBp)})${a.blockedBp > 0 ? ` (그중 3책5공 상한으로 새 과제에 못 쓰는 잔여 ${fmtBp(a.blockedBp)})` : ''}`;
export const reserveText = (a: ReviewPlan['after']) =>
  a.reserveBp === 0 ? '' : a.reserveShortBp > 0 ? `남겨둘 참여율 ${fmtBp(a.reserveBp)}보다 ${fmtBp(a.reserveShortBp)} 부족 (쓸 수 있는 잔여 ${fmtBp(a.leftBp - a.blockedBp)})` : `남겨둘 참여율 ${fmtBp(a.reserveBp)} 지킴 (쓸 수 있는 잔여 ${fmtBp(a.leftBp - a.blockedBp)})`;
/** 여유 남기기 입력의 문구 (화면과 엑셀이 함께 씀) */
export const MARGIN_TITLE = '여유 남기기';
export const RESERVE_LABEL = '다른 과제용으로 남겨둘 참여율(합계)';
export const LIMIT_LAST_LABEL = '이 과제로 3책5공이 꽉 차는 사람은 나중에 배정';
/** 접힌 '여유 남기기'의 한 줄 요약: '1인 상한 100% · 남길 잔여 0%'. 순서 설정은 끈 때만 */
export const marginText = (m: CapacityScenario['margin']) => [`1인 상한 ${m?.personCap ?? 100}%`, `남길 잔여 ${m?.reserve ?? 0}%`, ...(m?.limitLast ? [] : ['3책5공 순서 안 봄'])].join(' · ');
/** 주의 인원의 이름: 3명까지, 더 있으면 '외 n명' */
export const namesText = (ids: readonly string[], nameOf: (id: string) => string) => ids.slice(0, 3).map(nameOf).join(', ') + (ids.length > 3 ? ` 외 ${ids.length - 3}명` : '');
export const tallyText = (x: { people: number; added: number }) => `${x.people}명${x.added > 0 ? ` (이번 배정으로 ${x.added}명)` : ''}`;

export function verdictText(v: NonNullable<ReviewResult['verdict']>): string {
  if (v.ok) return '충족';
  if (v.lead === 'unset') return '책임자 미지정';
  if (v.lead) return `책임자 다시 확인: ${LEAD_PROBLEM[v.lead]}`;
  const parts = [v.short.pi > 0 ? `연구책임자 ${v.short.pi}명` : '', v.short.member > 0 ? `참여연구원 ${v.short.member}명` : '', v.short.rateBp > 0 ? `참여율 ${fmtBp(v.short.rateBp)} (${headcount(v.short.rateBp)})` : ''];
  return `부족: ${parts.filter(Boolean).join(' · ')}`;
}

// ───────── 한 문장 답과 목표 (D100) ─────────
/** 결과 맨 위 한 문장: '목표 달성 · 3명으로 524,572,777원'. 직접 배정 오류일 때는 오류 안내가 대신하므로 없음 */
export function headline(r: Pick<ReviewResult, 'verdict' | 'proposal' | 'plan' | 'fixedErrors'>): { text: string; ok: boolean } | undefined {
  if (r.fixedErrors) return undefined;
  if (r.verdict && !r.verdict.ok) return { ok: false, text: r.verdict.lead ? verdictText(r.verdict) : `필요 인력 ${verdictText(r.verdict)}` };
  const { plan } = r;
  const count = r.proposal?.length ?? 0;
  const goals = plan?.targets ?? [];
  const miss = (['cash', 'inKind'] as const).flatMap((kind) => {
    const list = goals.filter((t) => t.kind === kind);
    const short = list.reduce((n, t) => n + (t.short?.amount ?? 0), 0);
    const over = list.reduce((n, t) => n + (t.over ? t.got - t.target : 0), 0);
    return [...(short > 0 ? [{ short: true, text: `${KIND_LABEL[kind]} ${fmtNum(short)}원 부족` }] : []), ...(over > 0 ? [{ short: false, text: `${KIND_LABEL[kind]} ${fmtNum(over)}원 많음` }] : [])];
  });
  if (miss.length > 0) return { ok: false, text: `${miss.some((x) => x.short) ? '목표 미달' : '목표 초과'} · ${miss.map((x) => x.text).join(' · ')}` };
  if (!plan || count === 0) return { ok: false, text: '배정된 사람 없음' };
  const made = plan.noSalary === count ? `${count}명 배정 (연봉 미입력이라 금액 없음)` : `${count}명으로 ${fmtNum(plan.cash + plan.inKind)}원`;
  return { ok: true, text: goals.length > 0 ? `목표 달성 · ${made}` : r.verdict ? `필요 인력 충족 · ${made}` : made };
}

/** 목표 칸 (현금·현물 각각): 채운 비율과 못 채운 이유. 배정 금액과 남은 금액은 하단 바에만 (같은 숫자를 두 번 보이지 않게) */
export function goalLines(plan: ReviewPlan): { kind: ReviewPerson['fund']; target: number; percent: number; ok: boolean; why: string[] }[] {
  return fundLines(plan).flatMap((x) => {
    if (!x.target) return [];
    const mine = plan.targets.filter((t) => t.kind === x.kind);
    // 비율은 버림: 모자란데 100%로 보이지 않게
    return [{ kind: x.kind, target: x.target, percent: Math.floor((plan[x.kind] * 100) / x.target), ok: mine.every((t) => !t.short && !t.over), why: mine.flatMap((t) => (targetTexts(t).why ? [`${t.year ? `${t.year}차 ` : ''}${targetTexts(t).why}`] : [])) }];
  });
}

// ───────── 배정에 넣기·빼기, 지급구분 바꾸기 (D104) ─────────
export const TO_KIND: Record<ReviewPerson['fund'], string> = { cash: '현금으로', inKind: '현물로' };
/** 배정 참여율을 직접 넣음. 없으면 자동 */
export function withFixed(s: CapacityScenario, id: string, rate: number | undefined): CapacityScenario {
  const { fixedRates, ...rest } = s;
  const next = Object.fromEntries(Object.entries(fixedRates ?? {}).filter(([k]) => k !== id));
  if (rate !== undefined) next[id] = rate;
  return Object.keys(next).length > 0 ? { ...rest, fixedRates: next } : rest;
}
/** auto = 사용자가 고른 것이 아니라 앱이 배정했던 사람을 유지하려고 넣음. 이미 넣은 사람의 표시는 바꾸지 않음 (D108) */
export function withIncluded(s: CapacityScenario, id: string, on: boolean, auto = false): CapacityScenario {
  if (on && auto && s.includeIds?.includes(id)) return s;
  const { includeIds, autoIds, ...rest } = s;
  const next = [...(includeIds ?? []).filter((x) => x !== id), ...(on ? [id] : [])];
  const autos = [...(autoIds ?? []).filter((x) => x !== id), ...(on && auto ? [id] : [])];
  return { ...rest, ...(next.length > 0 ? { includeIds: next } : {}), ...(autos.length > 0 ? { autoIds: autos } : {}) };
}
/** 배정된 까닭 (D108): 참여율을 직접 넣었거나 [+ 넣기]로 고른 사람 / 앱이 목표·필요 인력에 맞춰 넣은 사람 */
export const pickedBy = (s: Pick<CapacityScenario, 'fixedRates' | 'includeIds' | 'autoIds'>, id: string): '직접 넣음' | '자동 추가' =>
  (s.fixedRates?.[id] ?? 0) > 0 || (s.includeIds?.includes(id) && !s.autoIds?.includes(id)) ? '직접 넣음' : '자동 추가';

/** 넣거나 뺀 뒤 달라진 다른 사람 (D108): '가상A 30% → 25%' · '가상B 새로 추가(20%)' · '가상C 빠짐' */
export interface PlanChange {
  personId: string;
  text: string;
}
export function planChanges(before: readonly ReviewPick[] | undefined, after: readonly ReviewPick[] | undefined, actor: string, nameOf: (id: string) => string): PlanChange[] {
  if (!before || !after) return [];
  const old = new Map(before.map((x) => [x.personId, pickRate(x)]));
  const now = new Map(after.map((x) => [x.personId, pickRate(x)]));
  return [...new Set([...old.keys(), ...now.keys()])].flatMap((personId) => {
    const [a, b] = [old.get(personId), now.get(personId)];
    if (personId === actor || a === b) return [];
    return [{ personId, text: `${nameOf(personId)} ${b === undefined ? '빠짐' : a === undefined ? `새로 추가(${b})` : `${a} → ${b}`}` }];
  });
}
const CHANGES_SHOWN = 6;
export const changesText = (list: readonly PlanChange[]) =>
  list.length === 0 ? '다른 사람은 그대로' : `함께 바뀜: ${list.slice(0, CHANGES_SHOWN).map((x) => x.text).join(', ')}${list.length > CHANGES_SHOWN ? ` 외 ${list.length - CHANGES_SHOWN}명` : ''}`;

/** 후보 목록에서 찾기·거르기: 띄어 쓴 낱말이 이름이나 직급에 모두 있어야 함 */
export function findPeople(list: readonly ReviewPerson[], query: string, fund: ReviewPerson['fund'] | 'all'): ReviewPerson[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((p) => (fund === 'all' || p.fund === fund) && words.every((w) => `${p.name} ${p.position ?? ''}`.toLowerCase().includes(w)));
}
/** 그 재원의 목표 금액이 있는지 (연차별 목표면 한 연차라도) */
export const hasTarget = (s: Pick<CapacityScenario, 'targetByYear' | 'targetCash' | 'targetInKind'>, fund: ReviewPerson['fund']): boolean =>
  s.targetByYear ? Object.values(s.targetByYear).some((x) => !!x[fund]) : !!(fund === 'cash' ? s.targetCash : s.targetInKind);

/** 목표 금액이 있거나 직접 넣은 사람이 있는데도 자동 배정이 되지 않은 까닭과 할 일 (D104) */
export function autoWhy(r: Pick<ReviewResult, 'persons' | 'proposal' | 'plan'>, s: Pick<CapacityScenario, 'fixedRates' | 'piPersonId'>): string | undefined {
  const { plan } = r;
  if (!plan || plan.method !== 'target') return undefined;
  const kinds = new Set(plan.targets.map((t) => t.kind));
  const picked = new Set(r.proposal?.map((x) => x.personId));
  if (kinds.size === 0) return '목표 금액이 없어 자동 배정하지 않음 · ③에서 현금·현물 목표 금액을 넣으면 나머지 사람의 참여율을 계산';
  if (kinds.size > 1) return undefined;
  const [kind] = [...kinds] as [ReviewPerson['fund']];
  const other = kind === 'cash' ? 'inKind' : 'cash';
  const left = r.persons.filter((p) => !p.reason && p.fund === other && !picked.has(p.personId)).length;
  const auto = r.persons.some((p) => p.fund === kind && picked.has(p.personId) && p.personId !== s.piPersonId && s.fixedRates?.[p.personId] === undefined);
  if (left === 0 || (auto && !plan.targets.some((t) => t.short))) return undefined;
  return `목표가 ${KIND_LABEL[kind]}뿐이라 지급구분이 ${KIND_LABEL[other]}인 ${left}명은 자동 배정하지 않음 · ③에 ${KIND_LABEL[other]} 목표를 넣거나 지급구분을 ${TO_KIND[kind]} 바꾸면 계산`;
}

/** 표의 묶음 (D100): 배정된 사람(제안이 없는 동안에도 직접 넣거나 [+ 배정]한 사람 포함) / 더 넣을 수 있는 사람 / 제외 */
export type ReviewGroup = 'picked' | 'more' | 'out';
export const GROUP_LABEL: Record<ReviewGroup, string> = { picked: '배정된 사람', more: '더 넣을 수 있는 사람', out: '제외' };
export const groupOf = (p: ReviewPerson, r: Pick<ReviewResult, 'proposal' | 'fixedErrors'>, s: Pick<CapacityScenario, 'fixedRates' | 'includeIds'>): ReviewGroup => {
  const fixed = s.fixedRates?.[p.personId];
  const wanted = fixed === undefined ? !p.reason && !!s.includeIds?.includes(p.personId) : fixed > 0;
  return r.proposal?.some((x) => x.personId === p.personId) || (!r.proposal && wanted) ? 'picked' : p.reason ? 'out' : 'more';
};
const OUT_LABEL: Record<NonNullable<ReviewPerson['reason']>, string> = { beforeHire: '입사 전', afterResign: '퇴사', leave: '휴직', limit: '3책5공', low: '여유 부족', cap: '여유 부족' };
/** 제외 묶음의 요약: '3책5공 1명 · 여유 부족 2명' */
export function outText(list: readonly ReviewPerson[]): string {
  const counts = new Map<string, number>();
  for (const p of list) if (p.reason) counts.set(OUT_LABEL[p.reason], (counts.get(OUT_LABEL[p.reason]) ?? 0) + 1);
  return [...counts].map(([label, n]) => `${label} ${n}명`).join(' · ');
}

/** 가정의 기간: '2027-01~12' · '2027-04~2028-12' (월까지만) */
export function periodText(s: Pick<CapacityScenario, 'start' | 'end'>): string {
  const [a, b] = [s.start.slice(0, 7), s.end.slice(0, 7)];
  return a === b ? a : `${a}~${a.slice(0, 4) === b.slice(0, 4) ? b.slice(5) : b}`;
}
/** '신규A(2027-01~12), 신규B(2027-04~2028-12)' */
export const assumedText = (list: readonly Pick<CapacityScenario, 'name' | 'start' | 'end'>[]) => list.map((s) => `${s.name}(${periodText(s)})`).join(', ');
/** 고정한 배정: '가상E 책임 30% · 현물, …' */
export const picksText = (picks: readonly ReviewPick[], nameOf: (id: string) => string) =>
  picks.map((x) => `${nameOf(x.personId)} ${x.role === 'PI' ? '책임 ' : ''}${pickRate(x)}${x.fund ? ` ${KIND_LABEL[x.fund]}` : ''}`).join(', ');

/** 배정 참여율 오류가 있어 제안이 없을 때 */
export const FIXED_ERROR_TEXT = '배정 참여율 확인 필요';
/** 가정으로 포함할 수 없는 이유. 제안이 있으면(필요 인력 충족) 없음 */
export const assumeBlock = (r: Pick<ReviewResult, 'verdict' | 'proposal' | 'fixedErrors'>): string | undefined =>
  r.proposal && r.proposal.length > 0 ? undefined : r.fixedErrors ? FIXED_ERROR_TEXT : r.verdict && !r.verdict.ok ? verdictText(r.verdict) : '배정 제안 없음 · 필요 인력을 넣고 저장하세요';

const PROBLEM: Record<AssumptionProblem['kind'], string> = { missing: '지운 사람', absent: '기간에 재직하지 않거나 휴직', limit: '3책5공 상한', over: '더 넣을 수 있는 참여율을 넘음', under: '이 과제의 최소 참여율보다 작음', fund: '현금 근거 없음' };
export const problemText = (list: readonly AssumptionProblem[], nameOf: (id: string) => string | undefined) =>
  list.map((x) => (x.kind === 'missing' ? PROBLEM.missing : `${nameOf(x.personId) ?? ''} ${PROBLEM[x.kind]}`)).join(', ');

/** 보이는 순서: 가능한 사람(투입 가능 참여율이 큰 순) → 제외. 같으면 등록 순 */
export const sortReview = (list: readonly ReviewPerson[]): ReviewPerson[] => [...list].sort((a, b) => Number(!!a.reason) - Number(!!b.reason) || (a.reason ? 0 : b.usableBp - a.usableBp));
