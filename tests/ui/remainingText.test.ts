/** 잔여 칸의 글자 (수정 묶음 4, D64) */
import { describe, expect, it } from 'vitest';
import type { Person } from '../../src/domain/types';
import { computeRemaining } from '../../src/engine/yearView';
import { remainingText } from '../../src/ui/cards/model';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const textOf = (rates: [string, string, number][], over: Partial<Person> = {}, s = { start: '2027-01', end: '2027-12' }) => {
  const d = dataset({
    persons: [person({ id: 'a', salaryByYear: { 2025: salary(48_000_000) }, ...over })],
    projects: [project({ id: 'x', periods: [{ year: 1, start: '2026-01', end: '2028-12' }] })],
    assignments: rates.map(([start, end, rate]) => assignment({ personId: 'a', projectId: 'x', start, end, rate })),
  });
  return remainingText(computeRemaining(d, s).get('a')!);
};

describe('잔여 칸 글자', () => {
  it('1~6월 100%, 7~12월 50% → 0~50%, 7월부터 50%', () => {
    expect(textOf([['2027-01', '2027-06', 100], ['2027-07', '2027-12', 50]])).toEqual({
      range: '0~50%',
      since: '7월부터 50%',
      months: '1~6월 0%, 7~12월 50%',
      label: '잔여 0에서 50퍼센트, 7월부터 50퍼센트',
    });
  });
  it('연중 77% → 23%', () => {
    expect(textOf([['2027-01', '2027-12', 77]])).toEqual({ range: '23%', label: '잔여 23퍼센트' });
  });
  it('줄어들면 언제까지인지, 여러 번 바뀌면 등 + 월별 목록', () => {
    expect(textOf([['2027-01', '2027-06', 50], ['2027-07', '2027-12', 100]]).since).toBe('6월까지 50%');
    expect(textOf([['2027-01', '2027-03', 100], ['2027-04', '2027-04', 70], ['2027-05', '2027-12', 90]])).toMatchObject({
      range: '0~30%',
      since: '4월부터 30% 등',
      months: '1~3월 0%, 4월 30%, 5~12월 10%',
    });
  });
  it('휴직으로 끊긴 같은 값은 바뀐 것으로 세지 않음, 해를 넘으면 연도까지', () => {
    const leaves = [{ start: '2027-03', end: '2027-04', type: '육아휴직' as const }];
    expect(textOf([['2027-01', '2027-08', 100], ['2027-09', '2027-12', 50]], { leaves })).toMatchObject({ since: '9월부터 50%', months: '1~2월 0%, 5~8월 0%, 9~12월 50%' });
    expect(textOf([['2026-07', '2026-12', 100], ['2027-01', '2027-06', 40]], {}, { start: '2026-07', end: '2027-06' })).toMatchObject({
      since: '2027-01부터 60%',
      months: '2026-07~2026-12 0%, 2027-01~2027-06 60%',
    });
  });
});
