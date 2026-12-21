import type { Dataset, IssueCode } from '../domain/types';
import type { ExcludeReason } from '../engine/cost';
import { computeReport, type CostReport } from '../engine/report';

export const fmtWon = (n: number) => `${n.toLocaleString('ko-KR')}원`;
export const fmtNum = (n: number) => n.toLocaleString('ko-KR');

export function newId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return `${prefix}-${uuid ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}`;
}

export const ISSUE_LABEL: Record<IssueCode, string> = {
  RATE_OVER: '참여율 합계 초과',
  CONCURRENT_OVER: '동시수행 과제 수 초과',
  PI_OVER: '책임자 과제 수 초과',
  OUT_OF_PERIOD: '과제 기간 밖 배정',
  BEFORE_HIRE: '입사 전 배정',
  NO_SALARY: '급여 미입력',
  CAP_OVER: '인건비 한도 초과',
  CASH_RATIO: '현금 비율 미달',
  CAP_NOT_SET: '연차 인건비 한도 미입력',
  AFTER_RESIGN: '퇴사 후 배정',
  ON_LEAVE: '휴직 중 배정',
  ZERO_RATE: '참여율 0% 배정',
  SALARY_STALE: '급여 갱신 누락',
};

export const EXCLUDE_LABEL: Record<ExcludeReason, string> = {
  BEFORE_HIRE: '입사 전',
  AFTER_RESIGN: '퇴사 후',
  ON_LEAVE: '휴직',
  OUT_OF_PERIOD: '과제 기간 밖',
  NO_SALARY: '급여 없음',
};

export type ReportResult = { ok: true; report: CostReport } | { ok: false; message: string };

const cache = new WeakMap<Dataset, ReportResult>();

/** dataset 객체별로 1회만 계산 (여러 컴포넌트에서 호출해도 재계산 없음) */
export function getReport(dataset: Dataset): ReportResult {
  let r = cache.get(dataset);
  if (!r) {
    try {
      r = { ok: true, report: computeReport(dataset) };
    } catch (e) {
      r = { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
    cache.set(dataset, r);
  }
  return r;
}

export const btn = {
  base: 'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50',
  primary: 'bg-blue-600 text-white hover:bg-blue-700',
  secondary: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
  danger: 'border border-red-300 bg-white text-red-700 hover:bg-red-50',
  link: 'text-sm text-blue-700 hover:underline',
};
export const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ');
export const inputCls =
  'rounded-md border border-slate-300 bg-white px-2 py-1 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500';
