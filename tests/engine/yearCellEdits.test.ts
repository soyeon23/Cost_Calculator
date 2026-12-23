/** 연차 칸 비우기 · 칸별 재원·역할 · 기간 나누기 · 과제 기간 밖 정리 (수정 묶음 3, D61) */
import { describe, expect, it } from 'vitest';
import type { Assignment, Dataset } from '../../src/domain/types';
import { openSalaryRecord } from '../../src/engine/estimate';
import { computeReport } from '../../src/engine/report';
import { outsideSpans, removeYear, setPairAttrs, setYearAttrs, setYearLines, setYearRate, trimOutside, yearCells, yearLines } from '../../src/engine/yearRates';
import { assignment, dataset, person, project } from './fixtures';

const PERIODS = [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-12' },
];
let seq = 0;
const newId = () => `n${++seq}`;
const base = (assignments: Assignment[] = [], over: Partial<Dataset> = {}) =>
  dataset({
    persons: [person({ id: 'a', name: '가상A', salaryHistory: [openSalaryRecord(48_000_000)] })],
    projects: [project({ id: 'x', name: '과제X', periods: PERIODS })],
    assignments,
    ...over,
  });
const whole = (extra: Partial<Assignment> = {}) => assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2025-04', end: '2027-12', rate: 30, ...extra });
const at = (year: number) => ({ personId: 'a', projectId: 'x', year, newId });
const kinds = (d: Dataset) => yearCells(d, 'a', 'x').map((c) => (c.kind === 'single' ? c.rate : c.kind === 'mixed' ? c.text : c.kind));
const byYear = (d: Dataset) => [1, 2, 3].map((y) => computeReport(d).cells.filter((c) => c.projectYear === y).reduce((s, c) => s + c.amount, 0));
const put = (d: Dataset, assignments: Assignment[]): Dataset => ({ ...d, assignments });

describe('이 해 참여 빼기', () => {
  it('자동 배정은 지우고, 여러 연차에 걸친 배정은 그 연차만 빠지며 다른 연차 금액은 그대로', () => {
    const one = base([assignment({ id: 'k', personId: 'a', projectId: 'x', start: '2026-01', end: '2026-12', rate: 10, autoYear: 2 })]);
    expect(removeYear(one, at(2))).toEqual([]);
    const d = base([whole()]);
    for (const [year, left] of [
      [1, ['none', 30, 30]],
      [2, [30, 'none', 30]],
      [3, [30, 30, 'none']],
    ] as const) {
      const next = put(d, removeYear(d, at(year)));
      expect(kinds(next)).toEqual(left);
      const want = byYear(d);
      want[year - 1] = 0;
      expect(byYear(next)).toEqual(want);
      expect(new Set(next.assignments.map((a) => a.id)).size).toBe(next.assignments.length);
    }
  });
  it('나뉜 칸도 한 번에, 빈칸이면 목록을 그대로 돌려줌', () => {
    const d = base([
      assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2026-01', end: '2026-06', rate: 30 }),
      assignment({ id: 'w', personId: 'a', projectId: 'x', start: '2026-07', end: '2026-12', rate: 50 }),
    ]);
    expect(removeYear(d, at(2))).toEqual([]);
    expect(removeYear(d, at(1))).toBe(d.assignments);
  });
});

describe('참여율이 그대로면 배정을 나누지 않음', () => {
  it('여러 연차에 걸친 배정에 같은 숫자를 넣어도 같은 목록', () => {
    const d = base([whole()]);
    expect(setYearRate(d, { ...at(2), rate: 30 })).toBe(d.assignments);
  });
});

describe('재원·역할', () => {
  it('칸 메뉴는 그 연차만, 배정 창은 그 과제의 모든 연차', () => {
    const d = base([whole()]);
    const one = setYearAttrs(d, { ...at(2), attrs: { fundSource: 'cashMinistry' } });
    expect(one.map((a) => [a.start, a.fundSource])).toEqual([
      ['2025-04', 'inKind'],
      ['2026-01', 'cashMinistry'],
      ['2027-01', 'inKind'],
    ]);
    expect(setYearAttrs(d, { ...at(2), attrs: { fundSource: 'inKind', role: 'member' } })).toBe(d.assignments);
    expect(setPairAttrs(d, 'a', 'x', { role: 'PI' })).toEqual([{ ...whole(), role: 'PI' }]);
    expect(setPairAttrs(d, 'a', 'x', { role: 'member' })).toBe(d.assignments);
  });
});

describe('기간 나누기', () => {
  it('한 연차를 두 줄로: 30→50%, 다른 연차는 그대로, 다시 한 줄이면 자동 기간', () => {
    const d = base([whole({ role: 'PI', fundSource: 'cashMinistry' })]);
    const lines = [
      { start: '2027-01', end: '2027-06', rate: 30 },
      { start: '2027-07', end: '2027-12', rate: 50 },
    ];
    const next = put(d, setYearLines(d, { ...at(3), lines }));
    expect(kinds(next)).toEqual([30, 30, '30% → 50%']);
    expect(next.assignments.every((a) => a.role === 'PI' && a.fundSource === 'cashMinistry' && a.autoYear === undefined)).toBe(true);
    expect(yearLines(next, 'a', 'x', 3).map(({ start, end, rate }) => ({ start, end, rate }))).toEqual(lines);
    expect(byYear(next)[2]).toBe(48_000_000 * 0.4);
    const merged = put(next, setYearLines(next, { ...at(3), lines: [{ start: '2027-01', end: '2027-12', rate: 50 }] }));
    expect(kinds(merged)).toEqual([30, 30, 50]);
    expect(merged.assignments.at(-1)).toMatchObject({ autoYear: 3, rate: 50 });
  });
  it('재원이 다른 줄은 id로 재원을 유지, 빈칸에서도 만들 수 있음(재원은 제안값)', () => {
    const d = base([
      assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2026-01', end: '2026-12', rate: 30 }),
      assignment({ id: 'w', personId: 'a', projectId: 'x', start: '2026-01', end: '2026-12', rate: 20, fundSource: 'cashMinistry' }),
    ]);
    const lines = yearLines(d, 'a', 'x', 2);
    const next = setYearLines(d, { ...at(2), lines: lines.map((l) => (l.id === 'w' ? { ...l, rate: 25 } : l)) });
    expect(next).toEqual([d.assignments[0], { ...d.assignments[1], rate: 25 }]);
    expect(setYearLines(base(), { ...at(2), lines: [{ start: '2026-03', end: '2026-05', rate: null }] })).toMatchObject([{ start: '2026-03', end: '2026-05', rate: null, fundSource: 'inKind', role: 'member' }]);
  });
  it('여러 연차에 걸친 배정의 줄은 그 연차 안으로 잘라 보여 줌', () => {
    expect(yearLines(base([whole({ start: '2025-05-16', end: '2026-08' })]), 'a', 'x', 2)).toEqual([{ id: 'q', start: '2026-01', end: '2026-08', rate: 30 }]);
  });
});

describe('과제 기간 밖 배정', () => {
  it('어느 연차 칸에도 보이지 않는 기간을 알려 주고, 정리하면 과제 기간 안만 남음', () => {
    const d = base([whole({ start: '2025-01', end: '2028-02' }), assignment({ id: 'far', personId: 'a', projectId: 'x', start: '2030-01', end: '2030-02', rate: 5 })]);
    expect(outsideSpans(d, 'a', 'x').map(({ start, end, rate }) => [start, end, rate])).toEqual([
      ['2025-01', '2025-03', 30],
      ['2028-01', '2028-02', 30],
      ['2030-01', '2030-02', 5],
    ]);
    const next = put(d, trimOutside(d, 'a', 'x'));
    expect(next.assignments).toEqual([whole()]);
    expect(outsideSpans(next, 'a', 'x')).toEqual([]);
    expect(byYear(next)).toEqual(byYear(d));
    expect(trimOutside(next, 'a', 'x')).toBe(next.assignments);
  });
});
