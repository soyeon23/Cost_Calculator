/**
 * 가상컴퍼니 예상값 엑셀이 만들어질 때 있던 검증 코드 14개 (fix-batch-1 이전).
 * 예상값과의 비교는 이 코드들만 한다. 이후 새로 생긴 코드는 비교에서 빼고
 * '이 데이터에서 나오는 새 코드 목록'으로 따로 고정한다 (fix-batch-1 질문 3 (a), D35). 기대값은 바꾸지 않는다.
 */
import type { Issue, IssueCode } from '../../src/domain/types';

export const LEGACY_CODES: ReadonlySet<IssueCode> = new Set<IssueCode>([
  'RATE_OVER',
  'CONCURRENT_OVER',
  'PI_OVER',
  'OUT_OF_PERIOD',
  'BEFORE_HIRE',
  'NO_SALARY',
  'CAP_OVER',
  'CASH_RATIO',
  'CAP_NOT_SET',
  'AFTER_RESIGN',
  'ON_LEAVE',
  'ZERO_RATE',
  'SALARY_STALE',
  'ESTIMATED_INPUT',
]);

export const isLegacy = (i: Issue) => LEGACY_CODES.has(i.code);

/** 기존 코드만 센 오류·경고·참고 건수 */
export function legacyCounts(issues: readonly Issue[]) {
  const l = issues.filter(isLegacy);
  return {
    errorCount: l.filter((i) => i.level === 'error').length,
    warningCount: l.filter((i) => i.level === 'warning').length,
    infoCount: l.filter((i) => i.level === 'info').length,
  };
}

/** 새 코드 항목을 비교용 한 줄로 (수준|코드|인력|과제|배정) */
export const newCodeKeys = (issues: readonly Issue[]) =>
  issues.filter((i) => !isLegacy(i)).map((i) => `${i.level}|${i.code}|${i.personId ?? ''}|${i.projectId ?? ''}|${i.assignmentId ?? ''}`);
