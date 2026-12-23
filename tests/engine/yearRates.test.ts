/** 연차별 참여율 칸 ↔ 배정 (수정 묶음 A3, D53) */
import { describe, expect, it } from 'vitest';
import type { Assignment, Dataset } from '../../src/domain/types';
import { openSalaryRecord } from '../../src/engine/estimate';
import { computeReport } from '../../src/engine/report';
import { addPeople, autoPeriod, refitAuto, setYearRate, yearCells, yearRatesLost } from '../../src/engine/yearRates';
import { assignment, dataset, person, project, salary } from './fixtures';

const PERIODS = [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-12' },
];
let seq = 0;
const newId = () => `n${++seq}`;
const pj = (extra = {}) => project({ id: 'x', name: '과제X', periods: PERIODS, ...extra });
const base = (over: Partial<Dataset> = {}) =>
  dataset({ persons: [person({ id: 'a', name: '가상A', hireDate: '2020-01-01', salaryHistory: [openSalaryRecord(48_000_000)] })], projects: [pj()], ...over });
const set = (d: Dataset, year: number, rate: number | null, personId = 'a'): Dataset => {
  const next = setYearRate(d, { personId, projectId: 'x', year, rate, newId });
  if (!next) throw new Error('여러 참여율');
  return { ...d, assignments: next };
};
const rates = (d: Dataset, personId = 'a') => yearCells(d, personId, 'x').map((c) => (c.kind === 'single' ? c.rate : c.kind));
const byYear = (d: Dataset) => Object.fromEntries([1, 2, 3].map((y) => [y, computeReport(d).cells.filter((c) => c.projectYear === y).reduce((s, c) => s + c.amount, 0)]));

describe('사용자 예시: 1·2차 미정, 3차 51%', () => {
  it('2027년 24,480,000, 1·2차는 참여율 미정, 오류 없음', () => {
    const d0 = base();
    const added = addPeople(d0, 'x', ['a'], newId);
    const d = set({ ...d0, assignments: added }, 3, 51);
    expect(d.assignments.map(({ autoYear, start, end, rate }) => ({ autoYear, start, end, rate }))).toEqual([
      { autoYear: 1, start: '2025-04', end: '2025-12', rate: null },
      { autoYear: 2, start: '2026-01', end: '2026-12', rate: null },
      { autoYear: 3, start: '2027-01', end: '2027-12', rate: 51 },
    ]);
    const r = computeReport(d);
    expect(r.total.total).toBe(24_480_000);
    expect(byYear(d)).toEqual({ 1: 0, 2: 0, 3: 24_480_000 });
    expect(r.issues.filter((i) => i.code === 'RATE_UNDECIDED')).toHaveLength(2);
    expect(r.errorCount).toBe(0);
    expect(rates(d)).toEqual([null, null, 51]);
  });
});

describe('참여 기간 자동: 과제 시작일·입사일 중 늦은 날 ~ 연차 끝·퇴사일 중 빠른 날', () => {
  const p = (hireDate?: string, resignDate?: string) => person({ id: 'a', hireDate, ...(resignDate ? { resignDate } : {}) });
  it.each([
    ['2020-01-01', undefined, 1, '2025-04', '2025-12'],
    ['2025-06-16', undefined, 1, '2025-06-16', '2025-12'],
    ['2025-06-01', undefined, 1, '2025-06', '2025-12'],
    ['2020-01-01', '2026-08-31', 2, '2026-01', '2026-08'],
    ['2020-01-01', '2026-08-15', 2, '2026-01', '2026-08-15'],
    [undefined, undefined, 3, '2027-01', '2027-12'],
  ] as const)('입사 %s · 퇴사 %s · %s차 → %s~%s', (hire, resign, year, start, end) => {
    expect(autoPeriod(pj(), { ...p(hire, resign), hireDate: hire }, year)).toEqual({ start, end });
  });
  it('겹치는 날이 없거나 없는 연차면 null', () => {
    expect(autoPeriod(pj(), p('2026-02-01'), 1)).toBeNull();
    expect(autoPeriod(pj(), p('2020-01-01', '2026-12-31'), 3)).toBeNull();
    expect(autoPeriod(pj(), p('2020-01-01'), 9)).toBeNull();
  });
  it('일 단위 과제 기간은 그대로', () => {
    const d = pj({ periods: [{ year: 1, start: '2025-04-16', end: '2025-12' }] });
    expect(autoPeriod(d, p('2020-01-01'), 1)).toEqual({ start: '2025-04-16', end: '2025-12' });
  });
});

describe('인원 불러오기', () => {
  it('참여할 수 있는 연차만 미정으로 추가, 이미 있는 사람은 건너뜀, 재원은 제안값', () => {
    const d = base({
      persons: [
        person({ id: 'a', hireDate: '2020-01-01' }),
        person({ id: 'b', hireDate: '2026-03-02' }),
        person({ id: 'gone', hireDate: '2020-01-01', resignDate: '2024-12-31' }),
      ],
      projects: [pj({ announceDate: '2025-12-01' })],
      assignments: [assignment({ id: 'old', personId: 'a', projectId: 'x', start: '2025-04', end: '2027-12', rate: 10 })],
    });
    const next = addPeople(d, 'x', ['a', 'b', 'gone'], newId);
    expect(next.filter((x) => x.personId === 'a').map((x) => x.id)).toEqual(['old']);
    expect(next.filter((x) => x.personId === 'b')).toMatchObject([
      { autoYear: 2, start: '2026-03-02', end: '2026-12', rate: null, role: 'member', fundSource: 'cashNewHire' },
      { autoYear: 3, start: '2027-01', end: '2027-12', rate: null },
    ]);
    expect(next.filter((x) => x.personId === 'gone')).toEqual([]);
  });
});

describe('연차 칸 고치기', () => {
  it('배정이 없는 칸은 새 배정, 빈칸(null)은 미정, 0은 불참', () => {
    let d = set(base(), 2, 30);
    expect(rates(d)).toEqual(['none', 30, 'none']);
    d = set(d, 2, null);
    expect(rates(d)).toEqual(['none', null, 'none']);
    d = set(d, 2, 0);
    expect(rates(d)).toEqual(['none', 0, 'none']);
    expect(d.assignments).toHaveLength(1);
  });
  it('새 배정은 같은 사람의 다른 연차 재원·역할을 따름', () => {
    const d = set(base({ assignments: [assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2025-04', end: '2025-12', rate: 10, role: 'PI', fundSource: 'cashMinistry' })] }), 2, 20);
    expect(d.assignments[1]).toMatchObject({ role: 'PI', fundSource: 'cashMinistry', autoYear: 2 });
  });
  it('여러 연차에 걸친 기존 배정: 고친 연차만 나누고 다른 연차 금액은 그대로 (반올림 위치·일 단위 모두)', () => {
    for (const position of ['month', 'row', 'cell'] as const)
      for (const span of [
        ['2025-04', '2027-12'],
        ['2025-05-16', '2027-10-15'],
        ['2025-12-20', '2027-01-03'],
      ] as const) {
        const d = base({
          persons: [person({ id: 'a', salaryByYear: { 2025: salary(41_234_567), 2026: salary(43_210_987) } })],
          projects: [pj({ partialMonth: 'daily', roundingOverride: { unit: 1000, position } })],
          assignments: [assignment({ id: 'q', personId: 'a', projectId: 'x', start: span[0], end: span[1], rate: 33.33 })],
        });
        expect(rates(d)).toEqual([33.33, 33.33, 33.33]);
        const before = byYear(d);
        const after = set(d, 2, 50);
        expect(rates(after)).toEqual([33.33, 50, 33.33]);
        expect(byYear(after)[1]).toBe(before[1]);
        expect(byYear(after)[3]).toBe(before[3]);
        expect(byYear(after)[2]).toBeGreaterThan(before[2]!);
        // 같은 값으로 나눠도 그 연차 금액은 그대로
        expect(byYear(set(d, 2, 33.33))).toEqual(before);
        expect(after.assignments.map((a) => a.id)).toContain('q');
        expect(new Set(after.assignments.map((a) => a.id)).size).toBe(3);
      }
  });
  it('직접 정한 기간은 참여율만 바꾸고 기간은 그대로', () => {
    const d = set(base({ assignments: [assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2026-03', end: '2026-09', rate: 10 })] }), 2, 40);
    expect(d.assignments).toMatchObject([{ id: 'q', start: '2026-03', end: '2026-09', rate: 40 }]);
    expect(d.assignments[0]).not.toHaveProperty('autoYear');
  });
  it('연차 중간에 참여율이 바뀌거나 재원별로 겹치면 여러 값: 칸에서 고칠 수 없음', () => {
    const two = (b: Partial<Assignment>) =>
      base({
        assignments: [
          assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2026-01', end: '2026-06', rate: 30 }),
          assignment({ id: 'w', personId: 'a', projectId: 'x', start: '2026-07', end: '2026-12', rate: 50, ...b }),
        ],
      });
    expect(yearCells(two({}), 'a', 'x')[1]).toMatchObject({ kind: 'mixed', text: '30% → 50%' });
    expect(yearCells(two({ rate: null }), 'a', 'x')[1]).toMatchObject({ kind: 'mixed', text: '30% → 미정' });
    expect(yearCells(two({ start: '2026-01', rate: 30 }), 'a', 'x')[1]).toMatchObject({ kind: 'mixed', text: '30% + 30%' });
    expect(setYearRate(two({}), { personId: 'a', projectId: 'x', year: 2, rate: 1, newId })).toBeNull();
    // 이어지는 두 기간의 참여율이 같으면 한 칸으로 고침
    expect(set(two({ rate: 30 }), 2, 45).assignments.map((a) => a.rate)).toEqual([45, 45]);
  });
});

describe('과제 연차·입사일·퇴사일이 바뀌면 자동 기간만 다시 맞춤', () => {
  const start = () => {
    const d0 = base();
    const d = set({ ...d0, assignments: addPeople(d0, 'x', ['a'], newId) }, 1, 20);
    return { ...d, assignments: [...d.assignments, assignment({ id: 'hand', personId: 'a', projectId: 'x', start: '2025-05', end: '2025-06', rate: 1 })] };
  };
  it('입사일·퇴사일 변경 → 자동 배정만 바뀜, 직접 정한 기간은 그대로', () => {
    const d = start();
    const persons = d.persons.map((p) => ({ ...p, hireDate: '2025-07-01', resignDate: '2027-03-31' }));
    const out = refitAuto({ ...d, persons });
    expect(out.map((a) => `${a.start}~${a.end}`)).toEqual(['2025-07~2025-12', '2026-01~2026-12', '2027-01~2027-03', '2025-05~2025-06']);
  });
  it('참여할 수 없게 된 연차: 미정이면 지우고, 값이 있으면 연차 전체로 남겨 오류로 알림', () => {
    const d = start();
    const out = refitAuto({ ...d, persons: d.persons.map((p) => ({ ...p, hireDate: '2027-02-01' })) });
    expect(out.filter((a) => a.autoYear).map((a) => [a.autoYear, a.start, a.rate])).toEqual([
      [1, '2025-04', 20],
      [3, '2027-02', null],
    ]);
  });
  it('연차 기간 변경·추가·삭제: 기간은 차수를 따라가고, 새 연차는 미정, 없어진 연차는 지움', () => {
    const d = start();
    const moved = { ...pj(), periods: [{ year: 1, start: '2025-07', end: '2025-12' }, ...PERIODS.slice(1), { year: 4, start: '2028-01', end: '2028-03' }] };
    const out = refitAuto({ ...d, projects: [moved] }, d.projects[0], newId);
    expect(out.filter((a) => a.autoYear).map((a) => [a.autoYear, a.start, a.end, a.rate])).toEqual([
      [1, '2025-07', '2025-12', 20],
      [2, '2026-01', '2026-12', null],
      [3, '2027-01', '2027-12', null],
      [4, '2028-01', '2028-03', null],
    ]);
    const cut = { ...pj(), periods: PERIODS.slice(1) };
    expect(refitAuto({ ...d, projects: [cut] }, d.projects[0], newId).map((a) => a.autoYear ?? a.id)).toEqual([2, 3, 'hand']);
    // 지워질 참여율 (값이 있는 것만)
    expect(yearRatesLost(d, 'x', [2, 3])).toEqual(['1차 참여율 1명']);
    expect(yearRatesLost(d, 'x', [1, 2])).toEqual([]);
  });
  it('자동 배정이 없으면 목록을 그대로 돌려줌 (기존 데이터 불변)', () => {
    const d = base({ assignments: [assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2025-04', end: '2027-12', rate: 10 })] });
    expect(refitAuto(d, d.projects[0], newId)).toBe(d.assignments);
  });
});
