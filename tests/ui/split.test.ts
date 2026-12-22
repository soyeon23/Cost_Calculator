/** 기간 나누기·초과 기간만 나누기 (C4·C5) */
import { describe, expect, it } from 'vitest';
import { canSplitAt, cutsForRanges, overlapsRanges, splitAt, splitByCuts } from '../../src/ui/calculator/split';

const a = { id: 'a1', personId: 'p', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 30, role: 'PI' as const, fundSource: 'cashNewHire' as const };

describe('기간 나누기', () => {
  it('월로 나누면 첫째는 전달까지, 둘째는 그 달부터 · 참여율·역할·재원 복사', () => {
    expect(splitAt(a, '2026-07', 'a2')).toEqual([
      { ...a, end: '2026-06' },
      { ...a, id: 'a2', start: '2026-07' },
    ]);
  });
  it('날짜로 나누면 첫째는 전날까지 (월말·윤년)', () => {
    expect(splitAt(a, '2026-07-16', 'a2')!.map((x) => [x.start, x.end])).toEqual([['2026-01', '2026-07-15'], ['2026-07-16', '2026-12']]);
    expect(splitAt(a, '2026-03-01', 'a2')![0].end).toBe('2026-02-28');
    expect(splitAt({ ...a, start: '2028-01', end: '2028-12' }, '2028-03-01', 'a2')![0].end).toBe('2028-02-29');
  });
  it('시작 이전·같은 날, 끝 다음, 형식 오류는 못 나눔', () => {
    expect(canSplitAt(a, '2026-01')).toBe(false);
    expect(canSplitAt(a, '2026-01-01')).toBe(false);
    expect(canSplitAt(a, '2026-01-02')).toBe(true);
    expect(canSplitAt(a, '2026-12-31')).toBe(true);
    expect(canSplitAt(a, '2027-01')).toBe(false);
    expect(canSplitAt(a, '2026-13')).toBe(false);
    expect(splitAt(a, '2027-01', 'x')).toBeNull();
  });
});

describe('초과 기간만 나누기', () => {
  it('초과 구간 앞뒤에서 나눔 → 3개, 가운데가 초과 구간', () => {
    const cuts = cutsForRanges(a, [{ start: '2026-04', end: '2026-06' }]);
    expect(cuts).toEqual(['2026-04', '2026-07']);
    let n = 1;
    const parts = splitByCuts(a, cuts, () => `n${n++}`);
    expect(parts.map((x) => [x.id, x.start, x.end])).toEqual([['a1', '2026-01', '2026-03'], ['n1', '2026-04', '2026-06'], ['n2', '2026-07', '2026-12']]);
    expect(parts.map((x) => overlapsRanges(x, [{ start: '2026-04', end: '2026-06' }]))).toEqual([false, true, false]);
  });
  it('배정 끝까지 초과면 앞에서만, 배정 전체가 초과면 나누지 않음, 구간 2개', () => {
    expect(cutsForRanges(a, [{ start: '2026-10', end: '2027-03' }])).toEqual(['2026-10']);
    expect(cutsForRanges(a, [{ start: '2025-10', end: '2027-03' }])).toEqual([]);
    expect(cutsForRanges(a, [{ start: '2026-02', end: '2026-02' }, { start: '2026-08', end: '2026-09' }])).toEqual(['2026-02', '2026-03', '2026-08', '2026-10']);
  });
  it('월 중 시작 배정도 달 경계에서 나눔', () => {
    expect(cutsForRanges({ start: '2026-07-16', end: '2026-12-31' }, [{ start: '2026-07', end: '2026-09' }])).toEqual(['2026-10']);
  });
});
