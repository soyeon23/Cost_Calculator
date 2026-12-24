/** 급여 정산 기능을 껐을 때 화면에서 빼는 검증 항목 (개편 4차 G4, D70). 계산과 데이터는 그대로이고 보이는 것만 다름 */
import type { Issue } from '../domain/types';

const SETTLEMENT_CODES: ReadonlySet<string> = new Set([
  // 월 급여로 금액을 낼 때만 필요한 것
  'NO_SALARY',
  'LEAVE_PAY_MISSING',
  'PARENTAL_LEAVE_INDIRECT',
  'SALARY_STALE',
  'ESTIMATED_INPUT',
  // 협약 인건비·계상 표기
  'CAP_OVER',
  'CAP_NOT_SET',
  'LABOR_COST_REVIEW',
  'CASH_RATIO',
  'FINAL_RATE_MISMATCH',
  'FINAL_RATE_ADJUST_FAILED',
  'AGREEMENT_CASH_CHANGED',
  'AGREEMENT_NEW_HIRE_DECREASED',
  // 현금의 세부 재원
  'ANNOUNCE_DATE_MISSING',
  'NEW_HIRE_OUT_OF_WINDOW',
  'SPECIALIST_NOT_REGISTERED',
  'SPECIALIST_AVAILABLE',
]);

export const visibleIssues = <T extends Pick<Issue, 'code'>>(issues: readonly T[], settlement: boolean): T[] => issues.filter((i) => settlement || !SETTLEMENT_CODES.has(i.code));
