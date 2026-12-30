import type { Dataset, IssueCode } from '../domain/types';
import type { ExcludeReason } from '../engine/cost';
import { computeReport, type CostReport } from '../engine/report';

export const todayDate = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

export const fmtWon = (n: number) => `${n.toLocaleString('ko-KR')}원`;
export const fmtNum = (n: number) => n.toLocaleString('ko-KR');
/** 참여율 표시 (bp): '20%', '33.33%', '1,704.38%' */
export const fmtPct = (bp: number) => `${(bp / 100).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}%`;

export function newId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return `${prefix}-${uuid ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}`;
}

export const ISSUE_LABEL: Record<IssueCode, string> = {
  RATE_OVER: '참여율 합계 초과',
  RATE_OVERLAP_DAY: '같은 날 참여율 겹침',
  FINAL_RATE_MISMATCH: '최종 참여율 불일치',
  FINAL_RATE_ADJUST_FAILED: '끝자리 조정 안 됨',
  AGREEMENT_CASH_CHANGED: '협약 대비 현금 인건비 변경',
  AGREEMENT_NEW_HIRE_DECREASED: '협약 대비 신규채용 현금 감액',
  CONCURRENT_OVER: '동시수행 과제 수 초과',
  PI_OVER: '책임자 과제 수 초과',
  OUT_OF_PERIOD: '과제 기간 밖 배정',
  BEFORE_HIRE: '입사 전 배정',
  NO_SALARY: '연봉 미입력',
  CAP_OVER: '협약 인건비 초과',
  CASH_RATIO: '현금 비율 미달',
  CAP_NOT_SET: '협약 인건비 미입력',
  LABOR_COST_REVIEW: '협약 인건비 확인 필요',
  AFTER_RESIGN: '퇴사 후 배정',
  ON_LEAVE: '휴직 중 배정',
  ZERO_RATE: '참여율 0% 배정',
  RATE_UNDECIDED: '참여율 미정',
  HIRE_DATE_MISSING: '입사일 확인 필요',
  SALARY_STALE: '급여 갱신 누락',
  ESTIMATED_INPUT: '추정값 확인 필요',
  ANNOUNCE_DATE_MISSING: '공고일 미입력',
  NEW_HIRE_OUT_OF_WINDOW: '신규채용 인정 기간 밖',
  SPECIALIST_NOT_REGISTERED: '전문연구사업자 미신고',
  SPECIALIST_AVAILABLE: '전문연구사업자 재원 가능',
  FUND_MIXED_IN_PROJECT: '같은 과제에 현금·현물 섞임',
  UNASSIGNED_RECENT_HIRE: '입사 후 미배정',
  LEAVE_PAY_MISSING: '출산전후휴가 월 지급액 미입력',
  PARENTAL_LEAVE_INDIRECT: '육아휴직 간접비 안내',
};

export const EXCLUDE_LABEL: Record<ExcludeReason, string> = {
  BEFORE_HIRE: '입사 전',
  AFTER_RESIGN: '퇴사 후',
  ON_LEAVE: '휴직',
  LEAVE_PAY_MISSING: '출산휴가 지급액 없음',
  OUT_OF_PERIOD: '과제 기간 밖',
  NO_SALARY: '연봉 미입력',
};

export type ReportResult = { ok: true; report: CostReport } | { ok: false; message: string };

const cache = new WeakMap<Dataset, ReportResult>();

/** dataset 객체별로 1회만 계산 (여러 컴포넌트에서 호출해도 재계산 없음) */
export function getReport(dataset: Dataset): ReportResult {
  let r = cache.get(dataset);
  if (!r) {
    try {
      // 기준일(오늘): 입사 3개월 이내 미배정 안내(UNASSIGNED_RECENT_HIRE)에만 쓰임
      r = { ok: true, report: computeReport(dataset, { asOf: todayDate() }) };
    } catch (e) {
      r = { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
    cache.set(dataset, r);
  }
  return r;
}

export const btn = {
  base: 'inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-medium disabled:opacity-50',
  primary: 'bg-brand-700 text-white hover:bg-brand-800',
  secondary: 'border border-sage-300 bg-white text-slate-700 hover:bg-sage-100',
  danger: 'border border-red-300 bg-white text-red-700 hover:bg-red-50',
  link: 'text-sm text-brand-600 hover:underline',
};
export const cx = (...parts: (string | false | undefined | null)[]) => parts.filter(Boolean).join(' ');
export const inputCls =
  'h-7 rounded-md border border-sage-300 bg-white px-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500';

/**
 * 참여율 합계의 상태 (D82): 상한의 80% 미만 · 80% 이상 · 정확히 상한 · 초과. 초과만 빨강이고, 상한까지 찬 것은 정상이라 회색으로만 구분한다.
 * 주황은 주의에만 쓴다 (D103). 꽉 찬 상태를 좋아 보이는 초록으로 표시하지 않는다.
 */
export type RateTone = 'normal' | 'warn' | 'full' | 'over';
export const rateTone = (totalBp: number, limitBp: number): RateTone => (totalBp > limitBp ? 'over' : totalBp === limitBp ? 'full' : totalBp >= limitBp * 0.8 ? 'warn' : 'normal');
export const RATE_TONE_TEXT: Record<RateTone, string> = { normal: '', warn: '', full: 'rounded px-1 text-slate-900 ring-1 ring-slate-600', over: 'text-red-700' };
export const RATE_TONE_FILL: Record<RateTone, string> = { normal: 'bg-slate-400', warn: 'bg-slate-500', full: 'bg-slate-700', over: 'bg-red-700' };

/** 오류·경고 색 (빨강·주황만) */
export const LEVEL_TEXT = { error: 'text-red-700', warning: 'text-orange-700', info: 'text-slate-500' } as const;
export const LEVEL_BADGE = {
  error: 'bg-red-100 text-red-800',
  warning: 'bg-orange-100 text-orange-800',
  info: 'bg-slate-100 text-slate-700',
} as const;
export const LEVEL_LABEL = { error: '오류', warning: '경고', info: '참고' } as const;
