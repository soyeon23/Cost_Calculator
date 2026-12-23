/** '인원·참여율' 표의 열과 합계 (수정 묶음 3, D61) */
import { describe, expect, it } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { openSalaryRecord } from '../../src/engine/estimate';
import { sheetColumns, totalText, yearTotals } from '../../src/engine/rateSheet';
import { computeReport } from '../../src/engine/report';
import { setYearRate } from '../../src/engine/yearRates';
import { computeRemaining, remainingScope } from '../../src/engine/yearView';
import { assignment, dataset, external, person, project } from './fixtures';

const YEARS = (end = '2027-12') => [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end },
];
let seq = 0;
const newId = () => `n${++seq}`;
const set = (d: Dataset, projectId: string, year: number, rate: number | null): Dataset => ({ ...d, assignments: setYearRate(d, { personId: 'a', projectId, year, rate, newId })! });
const base = (yEnd?: string) =>
  dataset({
    persons: [person({ id: 'a', name: '가상A', salaryHistory: [openSalaryRecord(48_000_000)] })],
    projects: [project({ id: 'x', periods: YEARS() }), project({ id: 'y', periods: YEARS(yEnd) })],
  });
const total = (d: Dataset, year: number) => yearTotals(computeReport(d), year).get('a');

describe('열: 그 해에 걸친 연차마다', () => {
  it('1월~12월 과제는 한 열, 해를 걸치는 연차는 두 해에 같은 열, 과제 필터', () => {
    const d = dataset({
      projects: [project({ id: 'x', periods: YEARS() }), project({ id: 'b', periods: [{ year: 1, start: '2026-07', end: '2027-06' }, { year: 2, start: '2027-07', end: '2028-06' }] })],
    });
    expect(sheetColumns(d, 2026).map((c) => [c.key, c.crosses])).toEqual([['x|2', false], ['b|1', true]]);
    expect(sheetColumns(d, 2027).map((c) => c.key)).toEqual(['x|3', 'b|1', 'b|2']);
    expect(sheetColumns(d, 2027, 'b').map((c) => c.key)).toEqual(['b|1', 'b|2']);
    expect(sheetColumns(d, 2030)).toEqual([]);
  });
});

describe('합계와 잔여', () => {
  it('사용자 예시: 연봉 48,000,000, 2027년 과제X 51% · 과제Y 26%(2027-12까지) → 77%, 잔여 23% · 11,040,000', () => {
    const d = set(set(base(), 'x', 3, 51), 'y', 3, 26);
    expect(total(d, 2027)).toMatchObject({ maxBp: 7700, undecided: false, overMonths: [] });
    expect(total(d, 2026)).toBeUndefined();
    expect(computeRemaining(d, remainingScope({ start: '2027-01', end: '2027-12' }, '2026-12')).get('a')).toMatchObject({ minBp: 2300, amount: 11_040_000 });
  });
  it('과제Y가 2027-08에 끝나면 가장 빠듯한 달은 23%, 금액은 월별 합 15,200,000', () => {
    const d = set(set(base('2027-08'), 'x', 3, 51), 'y', 3, 26);
    expect(total(d, 2027)).toMatchObject({ maxBp: 7700, month: '2027-01' });
    expect(computeRemaining(d, { start: '2027-01', end: '2027-12' }).get('a')).toMatchObject({ minBp: 2300, varies: true, amount: 15_200_000 });
  });
  it("외부 과제 포함, 미정이 있으면 '40%+', 초과한 달과 그 달에 참여한 과제", () => {
    let d = set({ ...base(), externalParticipations: [external({ personId: 'a', start: '2027-01', end: '2027-03', rate: 10 })] }, 'x', 3, 30);
    d = set(d, 'y', 3, null);
    expect(totalText(total(d, 2027)!)).toBe('40%+');
    d = set(d, 'y', 3, 65);
    const t = total(d, 2027)!;
    expect(totalText(t)).toBe('105%');
    expect(t.overMonths).toEqual(['2027-01', '2027-02', '2027-03']);
    expect([...t.overProjects]).toEqual(['x', 'y']);
    const zero = total({ ...d, assignments: [assignment({ personId: 'a', projectId: 'x', start: '2027-01', end: '2027-12', rate: 0 })], externalParticipations: [] }, 2027);
    expect(zero && totalText(zero)).toBe('0%');
  });
});
