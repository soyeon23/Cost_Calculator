/**
 * 기간 나누기 (순수 함수, 화면의 '기간 나누기'와 목표 금액 역산 도우미가 함께 씀).
 * - 나누는 날 at = 둘째 구간의 시작. YYYY-MM이면 그 달 1일(첫째는 전달까지, 월로), YYYY-MM-DD면 그 날(첫째는 전날까지, 날짜로).
 * - 나머지 속성은 그대로 복사. 첫째는 원래 id를 유지한다.
 */
import { DATE_RE, endDateOf, indexToYm, isYmOrDate, startDateOf, ymToIndex } from '../domain/yearMonth';

export function dayBefore(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

export function dayAfter(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** at에서 나눌 수 있는지: 시작보다 뒤이고 끝 이전(같은 날 포함) */
export function canSplitAt<T extends { start: string; end: string }>(a: T, at: string): boolean {
  if (!isYmOrDate(at)) return false;
  const cut = startDateOf(at);
  return startDateOf(a.start) < cut && cut <= endDateOf(a.end);
}

export function splitAt<T extends { id: string; start: string; end: string; autoYear?: number; autoSpan?: true }>(a: T, at: string, newId: string): [T, T] | null {
  if (!canSplitAt(a, at)) return null;
  const firstEnd = DATE_RE.test(at) ? dayBefore(at) : indexToYm(ymToIndex(at) - 1);
  // 나눈 기간은 직접 정한 기간이다: 연차 칸의 자동 기간 표시(autoYear·autoSpan)를 뺀다 (D50·D65)
  const base = { ...a };
  delete base.autoYear;
  delete base.autoSpan;
  return [
    { ...base, end: firstEnd },
    { ...base, id: newId, start: at },
  ];
}
