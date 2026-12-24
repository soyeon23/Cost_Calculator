/** '신규 과제 검토' 화면용 순수 함수 (개편 4차 G3, D68). 계산은 engine/projectReview.ts가 하고, 여기서는 입력 읽기와 문구만. 엑셀 시트도 같은 문구를 쓴다 */
import type { CapacityScenario, CompanySettings, ReviewPick, ReviewStaffing } from '../../domain/types';
import type { AssumptionProblem } from '../../engine/assumptions';
import type { ReviewPerson, ReviewResult } from '../../engine/projectReview';
import { fmtBp } from './model';

export const REVIEW_NOTICE = '투입 가능 참여율은 남은 참여율을 모두 쓴다고 가정한 상한 · 참여율은 실제 업무 비중으로 정하세요(고시 제65조②)';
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
  piCount: string;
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
    piCount: str(roles?.pi?.count),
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
  const pi = read('연구책임자', f.piCount, f.piRate);
  const member = read('참여연구원', f.memberCount, f.memberRate);
  if (errors.length > 0 || (!pi && !member)) return { errors };
  return { staffing: { kind: 'roles', ...(pi ? { pi } : {}), ...(member ? { member } : {}) }, errors };
}

export function staffingText(s: ReviewStaffing | undefined): string {
  if (!s) return '입력 안 함';
  if (s.kind === 'total') return `총 필요 참여율 ${fmtBp(s.rate * 100)} (${headcount(s.rate * 100)})`;
  const one = (label: string, x: { count: number; minRate: number } | undefined) => (x ? [`${label} ${x.count}명 × ${x.minRate}% 이상`] : []);
  return [...one('연구책임자', s.pi), ...one('참여연구원', s.member)].join(' + ') || '입력 안 함';
}

/** 인원 환산: 36000bp → '약 3.6명분' (소수 첫째 자리 반올림). 반올림하면 0이 되는 값은 '0.1명분 미만' */
export const headcount = (bp: number) => {
  const tenths = Math.round(bp / 1000);
  return tenths === 0 && bp > 0 ? '0.1명분 미만' : `약 ${(tenths / 10).toFixed(1)}명분`;
};

export const laterText = (p: Pick<ReviewPerson, 'later'>) => p.later.map((x) => `${x.from}부터 ${fmtBp(x.bp)}`).join(', ');
export const limitText = (p: ReviewPerson) => `동시수행 ${p.concurrent}/${p.maxConcurrent} · 책임 ${p.pi}/${p.maxPI}`;
/** 현금 가능 판정 (지급구분으로 고른 값이 아님) */
export const canCashText = (p: Pick<ReviewPerson, 'canCash' | 'specialist'>) => (p.specialist ? '현금 가능(전문연구사업자)' : p.canCash ? '현금 가능(신규채용)' : '현물만');

const piOver = (p: ReviewPerson) => `책임 과제 ${p.limit!.pi! + 1}개가 됨`;

/** 판정 칸: '가능' / '참여연구원만 가능 (…)' / '제외: …' */
export function judgeText(p: ReviewPerson, s: Pick<CapacityScenario, 'staffing'>): string {
  const need = s.staffing?.kind === 'roles' ? s.staffing : undefined;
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
      const mins = [need?.pi?.minRate, need?.member?.minRate].filter((x) => x !== undefined);
      const min = mins.length > 0 ? Math.min(...mins) : 0;
      return min > 0 ? `제외: 여유 부족 (${min}% 미만)` : '제외: 여유 없음';
    }
  }
  if (!p.canPI && (!need || need.pi)) return `참여연구원만 가능 (연구책임자: ${p.limit?.pi !== undefined ? piOver(p) : `${need!.pi!.minRate}% 미만`})`;
  if (!p.canMember && need?.member) return `연구책임자만 가능 (참여연구원: ${need.member.minRate}% 미만)`;
  return '가능';
}

export function verdictText(v: NonNullable<ReviewResult['verdict']>): string {
  if (v.ok) return '충족';
  const parts = [v.short.pi > 0 ? `연구책임자 ${v.short.pi}명` : '', v.short.member > 0 ? `참여연구원 ${v.short.member}명` : '', v.short.rateBp > 0 ? `참여율 ${fmtBp(v.short.rateBp)} (${headcount(v.short.rateBp)})` : ''];
  return `부족: ${parts.filter(Boolean).join(' · ')}`;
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
  picks.map((x) => `${nameOf(x.personId)} ${x.role === 'PI' ? '책임 ' : ''}${x.rate}%${x.fund ? ` ${KIND_LABEL[x.fund]}` : ''}`).join(', ');

/** 가정으로 포함할 수 없는 이유. 제안이 있으면(필요 인력 충족) 없음 */
export const assumeBlock = (r: Pick<ReviewResult, 'verdict' | 'proposal'>): string | undefined =>
  r.proposal && r.proposal.length > 0 ? undefined : r.verdict && !r.verdict.ok ? verdictText(r.verdict) : '배정 제안 없음 · 필요 인력을 넣고 저장하세요';

const PROBLEM: Record<AssumptionProblem['kind'], string> = { missing: '지운 사람', absent: '기간에 재직하지 않거나 휴직', limit: '3책5공 상한', over: '투입 가능 참여율을 넘음', fund: '현금 근거 없음' };
export const problemText = (list: readonly AssumptionProblem[], nameOf: (id: string) => string | undefined) =>
  list.map((x) => (x.kind === 'missing' ? PROBLEM.missing : `${nameOf(x.personId) ?? ''} ${PROBLEM[x.kind]}`)).join(', ');

/** 보이는 순서: 가능한 사람(투입 가능 참여율이 큰 순) → 제외. 같으면 등록 순 */
export const sortReview = (list: readonly ReviewPerson[]): ReviewPerson[] => [...list].sort((a, b) => Number(!!a.reason) - Number(!!b.reason) || (a.reason ? 0 : b.usableBp - a.usableBp));
