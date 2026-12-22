/**
 * 배정 기간 나누기 (C4·C5, D40). 순수 함수: 저장은 팝오버의 '적용'에서만.
 * - 나누는 날 at = 둘째 배정의 시작. YYYY-MM이면 그 달 1일(첫째는 전달까지, 월로), YYYY-MM-DD면 그 날(첫째는 전날까지, 날짜로).
 * - 참여율·역할·재원은 그대로 복사. 첫째는 원래 id를 유지한다.
 */
import type { Assignment, YearMonth } from '../../domain/types';
import { DATE_RE, endDateOf, indexToYm, isYmOrDate, startDateOf, ymToIndex } from '../../domain/yearMonth';

function dayBefore(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** at에서 나눌 수 있는지: 시작보다 뒤이고 끝 이전(같은 날 포함) */
export function canSplitAt<T extends { start: string; end: string }>(a: T, at: string): boolean {
  if (!isYmOrDate(at)) return false;
  const cut = startDateOf(at);
  return startDateOf(a.start) < cut && cut <= endDateOf(a.end);
}

export function splitAt<T extends { id: string; start: string; end: string }>(a: T, at: string, newId: string): [T, T] | null {
  if (!canSplitAt(a, at)) return null;
  const firstEnd = DATE_RE.test(at) ? dayBefore(at) : indexToYm(ymToIndex(at) - 1);
  return [
    { ...a, end: firstEnd },
    { ...a, id: newId, start: at },
  ];
}

/**
 * 초과 기간만 나누기 (C5): 초과 구간의 시작 달과 끝 다음 달에서 나눔(배정 안에 있을 때만).
 * 결과 배정 중 초과 구간과 겹치는 것을 overIds로 알려 준다 (참여율은 사용자가 정함).
 */
export function cutsForRanges(a: Pick<Assignment, 'start' | 'end'>, ranges: readonly { start: YearMonth; end: YearMonth }[]): string[] {
  const cuts = new Set<string>();
  for (const r of ranges) {
    for (const c of [r.start, indexToYm(ymToIndex(r.end) + 1)]) if (canSplitAt(a, c)) cuts.add(c);
  }
  return [...cuts].sort((x, y) => (startDateOf(x) < startDateOf(y) ? -1 : 1));
}

export function splitByCuts<T extends { id: string; start: string; end: string }>(a: T, cuts: readonly string[], newId: () => string): T[] {
  let rest = a;
  const out: T[] = [];
  for (const c of cuts) {
    const s = splitAt(rest, c, newId());
    if (!s) continue;
    out.push(s[0]);
    rest = s[1];
  }
  return [...out, rest];
}

/** 배정이 구간들과 겹치는지 (월 단위) */
export const overlapsRanges = (a: Pick<Assignment, 'start' | 'end'>, ranges: readonly { start: YearMonth; end: YearMonth }[]) =>
  ranges.some((r) => startDateOf(a.start) <= endDateOf(r.end) && startDateOf(r.start) <= endDateOf(a.end));
