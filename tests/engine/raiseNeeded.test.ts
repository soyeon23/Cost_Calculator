/** 필요 인상률 역산 (수정 묶음 A7, D56) */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { computeCapacity } from '../../src/engine/capacity';
import { annualTotal, salaryForMonth } from '../../src/engine/cost';
import { computeNeededRaise, raiseFrom } from '../../src/engine/raiseNeeded';
import { openSalaryRecord } from '../../src/engine/estimate';
import { assignment, dataset, person, project, salary } from './fixtures';

const period = [{ year: 1, start: '2027-01', end: '2027-12' }];
const P = (id: string, annual: number, extra = {}) => person({ id, name: `가상${id}`, salaryHistory: [{ effectiveFrom: '2020-01', components: salary(annual) }], ...extra });
const rate = (personId: string, projectId: string, r: number | null) => assignment({ personId, projectId, start: '2027-01', end: '2027-12', rate: r });
/** 가상A 잔여 23%, 가상B 잔여 10%, 가상D 잔여 0% */
const data = (extra: Partial<Dataset> = {}) =>
  dataset({
    persons: [P('A', 48_000_000), P('B', 36_000_000), P('D', 40_000_000)],
    projects: [project({ id: 'X', name: '과제X', periods: period }), project({ id: 'Y', name: '과제Y', periods: period })],
    assignments: [rate('A', 'X', 51), rate('A', 'Y', 26), rate('B', 'X', 90), rate('D', 'Y', 100)],
    ...extra,
  });
const scenario = (extra: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '검토', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', targetInKind: 18_000_000, roundingOverride: { unit: 1, position: 'row' }, savedAt: '', ...extra,
});
const need = (d = data(), s = scenario(), chosen?: Set<string>) => computeNeededRaise(d, s, undefined, chosen)!;

describe('필요 인상률', () => {
  it('원 단위: 부족 3,360,000 → 22.96%, 59,020,800 · 44,265,600, 인상 후 18,001,344', () => {
    const r = need();
    expect(r.sides).toHaveLength(1);
    expect(r.sides[0]).toMatchObject({ fund: 'inKind', target: 18_000_000, available: 14_640_000, shortage: 3_360_000, rate: 22.96, after: 18_001_344 });
    expect(r.sides[0]!.persons).toEqual([
      { personId: 'A', name: '가상A', salaryBefore: 48_000_000, salaryAfter: 59_020_800, amountBefore: 11_040_000, amountAfter: 13_574_784 },
      { personId: 'B', name: '가상B', salaryBefore: 36_000_000, salaryAfter: 44_265_600, amountBefore: 3_600_000, amountAfter: 4_426_560 },
    ]);
    expect(r.noEffect).toEqual([{ personId: 'D', name: '가상D' }]);
    expect(r.excluded).toEqual({ noSalary: 0 });
    expect(r.sides[0]!.undecided).toBe(0);
  });

  it('새 과제 기본값(천 원 · 구간 행별 버림): 인상률은 같고 인상 후 18,000,000', () => {
    const { roundingOverride: _, ...s } = scenario();
    expect(need(data(), s).sides[0]).toMatchObject({ available: 14_640_000, rate: 22.96, after: 18_000_000 });
  });

  it('찾은 인상률은 목표 이상이 되는 최솟값 (0.01% 낮추면 모자람)', () => {
    for (const targetInKind of [14_640_001, 15_000_000, 16_234_567, 29_280_000, 100_000_000]) {
      const d = data();
      const side = need(d, scenario({ targetInKind })).sides[0]!;
      const at = (ticks: number) => computeCapacity({ ...d, persons: d.persons.map((p) => raiseFrom(p, '2027-01', ticks)) }, scenario()).total.total;
      const ticks = Math.round(side.rate! * 100);
      expect(at(ticks)).toBe(side.after);
      expect(at(ticks)).toBeGreaterThanOrEqual(targetInKind);
      expect(at(ticks - 1)).toBeLessThan(targetInKind);
    }
  });

  it('대상을 고르면 그 사람만 올림, 대상이 없으면 메울 수 없음', () => {
    const only = need(data(), scenario(), new Set(['A'])).sides[0]!;
    expect(only.persons.map((p) => p.personId)).toEqual(['A']);
    expect(only.rate).toBe(30.44); // 3,360,000 ÷ 11,040,000 = 30.4347…%
    expect(only.candidates.map((c) => c.personId)).toEqual(['A', 'B']);
    const none = need(data(), scenario(), new Set(['D'])).sides[0]!;
    expect(none).toMatchObject({ persons: [], shortage: 3_360_000 });
    expect(none).not.toHaveProperty('rate');
    expect(need(data(), scenario({ targetInKind: 1e12 })).sides[0]).not.toHaveProperty('rate');
  });

  it('목표가 없거나 충분하면 결과 없음', () => {
    expect(computeNeededRaise(data(), scenario({ targetInKind: 14_640_000 }))).toBeUndefined();
    expect(computeNeededRaise(data(), scenario({ targetInKind: undefined } as Partial<CapacityScenario>))).toBeUndefined();
  });

  it('연봉 미입력 인원은 가능액에서 빼고 인원 수로, 참여율 미정은 0%로 보고 포함 + 인원 수 (D58)', () => {
    const d = data();
    const persons = [...d.persons, P('N', 0, { salaryHistory: [] })];
    // 가상B의 과제Y 배정이 미정: 잔여 10%는 그대로라 인상률도 같음
    const r = need({ ...d, persons, assignments: [...d.assignments, rate('B', 'Y', null)] });
    expect(r.sides[0]).toMatchObject({ available: 14_640_000, rate: 22.96, undecided: 1 });
    expect(r.sides[0]!.persons.map((p) => p.personId)).toEqual(['A', 'B']);
    expect(r.excluded).toEqual({ noSalary: 1 });
    expect(r.noEffect.map((p) => p.personId)).toEqual(['D']);
  });

  it('현금·현물은 따로: 신규채용 인원은 현금 쪽', () => {
    const d = data();
    const r = need({ ...d, persons: [...d.persons, P('E', 36_000_000, { hireDate: '2027-01-01' })] }, scenario({ announceDate: '2026-12-01', targetCash: 40_000_000 }));
    expect(r.sides.map((x) => [x.fund, x.available, x.persons.map((p) => p.personId)])).toEqual([['cash', 36_000_000, ['E']], ['inKind', 14_640_000, ['A', 'B']]]);
    expect(r.sides[0]!.rate).toBe(11.12);
  });
});

describe('기존 과제 영향', () => {
  it('과제별 증가분과 협약 인건비 초과. 늘지 않는 과제는 빠짐', () => {
    // 과제X: A 24,480,000 + B 32,400,000 = 56,880,000 → A 30,100,000(천 원 버림) + B 39,839,000
    const d = data();
    d.projects[0]!.laborCostAgreedByYear = { 1: { inKind: 60_000_000 } };
    d.projects.push(project({ id: 'Z', name: '무관', periods: period }));
    const r = need(d);
    expect(r.existing.map((x) => [x.name, x.before, x.after])).toEqual([['과제X', 56_880_000, 69_939_000], ['과제Y', 52_480_000, 55_345_000]]);
    expect(r.existing[0]!.years).toEqual([{ year: 1, delta: 13_059_000, over: '현물', wasOver: false }]);
    expect(r.existing[1]!.years[0]).not.toHaveProperty('over');
  });

  it('가상 과제가 시작하는 달부터만 인상: 그 전 달의 기존 과제 금액은 그대로', () => {
    const r = need(data(), scenario({ start: '2027-07-01', targetInKind: 9_000_000 }));
    const side = r.sides[0]!;
    expect(side.available).toBe(7_320_000);
    const x = r.existing.find((e) => e.projectId === 'X')!;
    // A 51% + B 90%의 하반기 월 금액만 인상률만큼 늘어남
    expect(x.after - x.before).toBeLessThanOrEqual(Math.ceil(28_440_000 * (side.rate! / 100)));
    expect(x.after - x.before).toBeGreaterThan(28_440_000 * (side.rate! / 100) - 3000);
  });

  it('원본 데이터는 바꾸지 않음', () => {
    const d = data();
    const before = JSON.stringify(d);
    need(d);
    expect(JSON.stringify(d)).toBe(before);
  });
});

describe('raiseFrom', () => {
  const annual = (p: ReturnType<typeof P>, m: string) => annualTotal(salaryForMonth(p, m)!.components);
  it('적용 달에서 이력을 나누고 이후 이력도 올림', () => {
    const p = P('A', 0, { salaryHistory: [{ effectiveFrom: '2026-01', components: salary(100) }, { effectiveFrom: '2028-01', components: salary(200) }] });
    const r = raiseFrom(p, '2027-07', 1000);
    expect(['2026-01', '2027-06', '2027-07', '2028-01'].map((m) => annual(r, m))).toEqual([100, 100, 110, 220]);
  });
  it('적용 시작을 정하지 않은 연봉은 앞선 달에도 원래 금액', () => {
    for (const hire of [undefined, '2027-01', '2028-01']) {
      const p = P('A', 0, { salaryHistory: [openSalaryRecord(1000, hire)] });
      const r = raiseFrom(p, '2027-01', 1000);
      expect(['2025-01', '2026-12', '2027-01', '2029-01'].map((m) => annual(r, m))).toEqual([1000, 1000, 1100, 1100]);
    }
  });
});
