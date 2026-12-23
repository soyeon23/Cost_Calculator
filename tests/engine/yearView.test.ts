/** 연도·연차 기준 인건비와 잔여 참여율 (수정 묶음 A5·A6, D55) */
import { describe, expect, it } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { computeRemaining, remainingScope, scopeAmounts, scopeOptions, yearAmounts } from '../../src/engine/yearView';
import { createSampleDataset } from '../../src/sample/sampleData';
import { assignment, dataset, person, project, salary } from './fixtures';

const calendar = [2025, 2026, 2027].map((y, i) => ({ year: i + 1, start: y === 2025 ? '2025-04' : `${y}-01`, end: `${y}-12` }));
const A = person({ id: 'a', name: '가상A', salaryByYear: { 2025: salary(48_000_000) } });
const two = (extra: Partial<Dataset> = {}) =>
  dataset({
    persons: [A],
    projects: [project({ id: 'x', periods: calendar }), project({ id: 'y', periods: calendar.slice(2).map((p) => ({ ...p, year: 1 })) })],
    assignments: [
      assignment({ personId: 'a', projectId: 'x', start: '2027-01', end: '2027-12', rate: 51 }),
      assignment({ personId: 'a', projectId: 'y', start: '2027-01', end: '2027-12', rate: 26 }),
    ],
    ...extra,
  });
const year2027 = { start: '2027-01', end: '2027-12' };
const remain = (d: Dataset, s: { start: string; end: string } = year2027) => computeRemaining(d, s);

describe('기간 선택', () => {
  it('전체 과제는 연도(기본 올해), 과제 하나는 그 과제의 연차(기본 현재 연차)', () => {
    const d = two();
    const all = scopeOptions(d, undefined, '2026-07-01');
    expect(all.options.map((o) => o.label)).toEqual(['전체 기간', '2025년', '2026년', '2027년']);
    expect(all.defaultKey).toBe('y2026');
    const one = scopeOptions(d, 'x', '2026-07-01');
    expect(one.options.map((o) => o.label)).toEqual(['전체 기간', '1차 (2025-04~2025-12)', '2차 (2026-01~2026-12)', '3차 (2027-01~2027-12)']);
    expect(one.defaultKey).toBe('p2');
  });
  it('시작 전이면 처음, 끝났으면 마지막, 과제 기간이 없으면 빈 목록', () => {
    const d = two();
    expect(['2024-01-01', '2030-01-01'].map((t) => [scopeOptions(d, undefined, t).defaultKey, scopeOptions(d, 'x', t).defaultKey])).toEqual([['y2025', 'p1'], ['y2027', 'p3']]);
    expect(scopeOptions(dataset({}), undefined, '2026-01-01').options).toEqual([]);
  });
});

describe('기간별 인건비 (A5)', () => {
  const pick = (d: Dataset, key: string, projectId?: string) => {
    const s = scopeOptions(d, projectId, '2026-01-01').options.find((o) => o.key === key)!;
    return scopeAmounts(d, computeReport(d), s);
  };
  it('1월~12월 연차면 연도 금액 = 셀의 합, 연도의 합 = 전체 기간 (예시 데이터 총액 그대로)', () => {
    const d = two();
    expect(pick(d, 'y2027').byPerson.get('a')!.total).toBe(36_960_000);
    expect(pick(d, 'y2027').byPair.get('a|x')).toBe(24_480_000);
    expect(pick(d, 'y2026').byPerson.get('a')).toBeUndefined();
    expect(pick(d, 'p3', 'x').total.total).toBe(24_480_000);
    expect(pick(d, 'all', 'y').total.total).toBe(12_480_000);
    expect(pick(createSampleDataset(), 'all').total.total).toBe(470_868_000);
  });
  it('해를 걸치는 연차는 그 해의 달만 계산하고 참고로 표시', () => {
    const d = dataset({
      persons: [A],
      projects: [project({ id: 'x', periods: [{ year: 1, start: '2026-04', end: '2027-03' }] })],
      assignments: [assignment({ personId: 'a', projectId: 'x', start: '2026-04', end: '2027-03', rate: 50 })],
    });
    expect(pick(d, 'y2026')).toMatchObject({ total: { total: 18_000_000 }, partialProjects: ['x'] });
    expect(pick(d, 'y2027')).toMatchObject({ total: { total: 6_000_000 }, partialProjects: ['x'] });
    expect(pick(d, 'all').partialProjects).toEqual([]);
  });
  it('연차별 금액: 미정 · 불참 · 금액 · 연봉 미입력 · 배정 없음', () => {
    const row = (y: number, rate: number | null) => assignment({ personId: 'a', projectId: 'x', start: calendar[y - 1]!.start, end: calendar[y - 1]!.end, rate });
    const d = two({ assignments: [row(1, null), row(2, 0), row(3, 51)] });
    expect(yearAmounts(d, computeReport(d), 'a', 'x').map((x) => [x.year, x.state, x.amount])).toEqual([[1, 'undecided', 0], [2, 'absent', 0], [3, 'amount', 24_480_000]]);
    const e = two({ persons: [{ ...A, salaryHistory: [] }], assignments: [row(3, 51)] });
    expect(yearAmounts(e, computeReport(e), 'a', 'x').map((x) => x.state)).toEqual(['none', 'none', 'noSalary']);
  });
});

describe('잔여 참여율 · 추가 가능 금액 (A6)', () => {
  it('48,000,000 · 51% + 26% → 잔여 23%, 11,040,000', () => {
    expect(remain(two()).get('a')).toEqual({ months: 12, minBp: 2300, varies: false, runs: [{ start: '2027-01', end: '2027-12', bp: 2300 }], amount: 11_040_000, someNoSalary: false, undecided: false });
  });
  it('올해는 기준월부터: 2027-07 기준 6개월 → 5,520,000. 지난 기간·앞으로의 기간은 전체', () => {
    expect(remainingScope(year2027, '2027-07')).toEqual({ start: '2027-07', end: '2027-12', basis: 'rest' });
    expect(remain(two(), remainingScope(year2027, '2027-07')).get('a')).toMatchObject({ months: 6, minBp: 2300, amount: 5_520_000 });
    expect(remainingScope(year2027, '2028-01')).toEqual({ ...year2027, basis: 'past' });
    expect(remainingScope(year2027, '2026-12')).toEqual({ ...year2027, basis: 'full' });
    expect(remainingScope(year2027, '2027-12')).toEqual({ start: '2027-12', end: '2027-12', basis: 'rest' });
  });
  it('외부 과제 포함, 달마다 다르면 가장 빠듯한 달 + 월별 합, 상한을 넘은 달은 0', () => {
    const ext = { id: 'e', personId: 'a', title: '외부', organization: '기관', role: 'member' as const, start: '2027-07', end: '2027-09', rate: 20 };
    expect(remain(two({ externalParticipations: [ext] })).get('a')).toMatchObject({ minBp: 300, varies: true, amount: 4_000_000 * 0.23 * 9 + 4_000_000 * 0.03 * 3 });
    expect(remain(two({ externalParticipations: [{ ...ext, rate: 60 }] })).get('a')).toMatchObject({ minBp: 0, varies: true, amount: 8_280_000 });
  });
  it('입사 전·퇴사 후·휴직 달은 빼고, 재직하지 않으면 0개월', () => {
    const p = (x: object) => two({ persons: [{ ...A, ...x }] });
    expect(remain(p({ resignDate: '2027-06-30' })).get('a')).toMatchObject({ months: 6, amount: 5_520_000 });
    expect(remain(p({ hireDate: '2027-04-01', leaves: [{ start: '2027-10', end: '2027-12', type: '육아휴직' }] })).get('a')).toMatchObject({ months: 6, amount: 5_520_000 });
    expect(remain(p({ resignDate: '2026-12-31' })).get('a')).toMatchObject({ months: 0, amount: 0 });
  });
  it('참여율 미정은 0%로 보고 표시, 연봉 미입력이면 잔여율만', () => {
    const d = two();
    const u = { ...d, assignments: [d.assignments[0]!, { ...d.assignments[1]!, rate: null }] };
    expect(remain(u).get('a')).toMatchObject({ minBp: 4900, undecided: true, amount: 23_520_000 });
    expect(remain(u, { start: '2026-01', end: '2026-12' }).get('a')).toMatchObject({ minBp: 10000, undecided: false });
    const none = remain(two({ persons: [{ ...A, salaryHistory: [] }] })).get('a')!;
    expect(none).toMatchObject({ minBp: 2300, months: 12 });
    expect(none).not.toHaveProperty('amount');
  });
  it('원 미만은 버림', () => {
    const p = person({ id: 'a', salaryByYear: { 2027: salary(10_000_001) } });
    expect(remain(two({ persons: [p] })).get('a')!.amount).toBe(2_300_000);
  });
});
