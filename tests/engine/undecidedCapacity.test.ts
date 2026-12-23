/** 계산기 잔여와 추가 과제 여력이 같은 규칙을 쓰는지: 참여율 미정 = 0%, 3책5공 상한 (수정 묶음 2, D58) */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { computeCapacity } from '../../src/engine/capacity';
import { computeRemaining } from '../../src/engine/yearView';
import { assignment, dataset, person, project, salary } from './fixtures';

const period = [{ year: 1, start: '2027-01', end: '2027-12' }];
const P = (id: string, extra = {}) => person({ id, name: `가상${id}`, salaryHistory: [{ effectiveFrom: '2020-01', components: salary(48_000_000) }], ...extra });
const A = (personId: string, projectId: string, rate: number | null, extra = {}) => assignment({ personId, projectId, start: '2027-01', end: '2027-12', rate, ...extra });
const projects = ['X', 'Y', 'Z', 'V', 'W'].map((id) => project({ id, name: `과제${id}`, periods: period }));
const year = { start: '2027-01', end: '2027-12' };
const scenario = (extra: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '검토', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', roundingOverride: { unit: 1, position: 'row' }, savedAt: '', ...extra,
});
const both = (d: Dataset, id: string, s = scenario()) => {
  const cap = computeCapacity(d, s);
  return { cap, person: cap.persons.find((p) => p.personId === id)!, remaining: computeRemaining(d, year).get(id)! };
};

describe('참여율 미정은 두 화면 모두 0%로', () => {
  // 가상A: 과제X 70% + 과제Y 미정 → 잔여 30%, 가상B: 과제X 90%
  const d = dataset({ persons: [P('A'), P('B')], projects, assignments: [A('A', 'X', 70), A('A', 'Y', null), A('B', 'X', 90)] });

  it('잔여 30%인 가상A: 잔여·가능액 14,400,000, 둘 다 미정 표시', () => {
    const { person: p, remaining } = both(d, 'A');
    expect(remaining).toMatchObject({ minBp: 3000, amount: 14_400_000, undecided: true });
    expect(p).toMatchObject({ amount: 14_400_000, undecided: true });
    expect(p.months.every((m) => m.reason === undefined && m.usableBp === 3000)).toBe(true);
  });

  it("'미정 없는 인원만 합계'에서는 가상A 제외", () => {
    const { cap } = both(d, 'A');
    expect(cap.total.total).toBe(19_200_000);
    expect(cap.decidedOnly).toEqual({ cash: 0, inKind: 4_800_000, total: 4_800_000 });
    expect(cap.undecidedCount).toBe(1);
  });

  it('미정이 없으면 두 합계가 같고 0명. 가상 과제 기간 밖의 미정은 세지 않음', () => {
    const plain = both({ ...d, assignments: d.assignments.filter((a) => a.rate !== null) }, 'A').cap;
    expect(plain.decidedOnly).toEqual(plain.total);
    expect(plain.undecidedCount).toBe(0);
    const later = computeCapacity(d, scenario({ start: '2028-01-01', end: '2028-12-31' }));
    expect(later.undecidedCount).toBe(0);
  });

  it('가능액이 없는 미정 인원(여유 0%·연봉 미입력)은 포함 인원 수로 세지 않음', () => {
    const e = dataset({ persons: [P('A', { salaryHistory: [] }), P('B')], projects, assignments: [A('A', 'X', null), A('B', 'X', 100), A('B', 'Y', null)] });
    expect(both(e, 'A').cap).toMatchObject({ undecidedCount: 0, total: { total: 0 } });
  });
});

describe('3책5공 상한은 두 화면이 같은 판정', () => {
  const five = (last: number | null = null) => projects.map((p, i) => A('C', p.id, i < 4 ? 20 : last));

  it('동시수행 5개(미정 1개)·잔여 20% → 잔여에 상한 표시(금액은 그대로), 여력에서는 제외', () => {
    const { person: p, remaining } = both(dataset({ persons: [P('C')], projects, assignments: five() }), 'C');
    expect(remaining).toMatchObject({ minBp: 2000, amount: 9_600_000, undecided: true });
    expect(remaining.limit).toEqual({ concurrent: 5, months: p.months.map((m) => m.month), all: true });
    expect(p.amount).toBe(0);
    expect(p.months.every((m) => m.reason === 'limit')).toBe(true);
  });

  it('4개(0% 1개는 제외)면 상한 아님', () => {
    const { person: p, remaining } = both(dataset({ persons: [P('C')], projects, assignments: five(0) }), 'C');
    expect(remaining).not.toHaveProperty('limit');
    expect(p.amount).toBe(9_600_000);
  });

  it('일부 달만 5개: 상한에 닿은 달이 여력의 제외 달과 같음', () => {
    const list = five();
    list[4] = { ...list[4]!, start: '2027-04', end: '2027-06' };
    const { person: p, remaining } = both(dataset({ persons: [P('C')], projects, assignments: list }), 'C');
    expect(remaining.limit).toEqual({ concurrent: 5, months: ['2027-04', '2027-05', '2027-06'], all: false });
    expect(p.months.filter((m) => m.reason === 'limit').map((m) => m.month)).toEqual(remaining.limit!.months);
  });

  it('책임 과제 3개: 잔여에 표시, 여력은 책임자로 지정했을 때만 제외', () => {
    const d = dataset({ persons: [P('C')], projects, assignments: five().slice(0, 3).map((a) => ({ ...a, role: 'PI' as const })) });
    expect(both(d, 'C').remaining.limit).toMatchObject({ pi: 3, all: true });
    expect(both(d, 'C').remaining.limit).not.toHaveProperty('concurrent');
    expect(both(d, 'C').person.amount).toBeGreaterThan(0);
    expect(both(d, 'C', scenario({ piPersonId: 'C' })).person.months.every((m) => m.reason === 'limit')).toBe(true);
  });

  it('산입하지 않는 가상 과제는 상한에 닿아도 제외하지 않음 (지금과 같음)', () => {
    const { person: p } = both(dataset({ persons: [P('C')], projects, assignments: five() }), 'C', scenario({ countsTowardLimit: false }));
    expect(p.amount).toBe(9_600_000);
  });
});
