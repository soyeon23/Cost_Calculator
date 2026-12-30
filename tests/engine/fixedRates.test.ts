/** 신규 과제 검토의 배정 참여율(직접)·고르게 나눠서·최대 근거 (D84). 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { computeReview } from '../../src/engine/projectReview';
import { fundLines, fundLineText, maxHint, maxWhyText } from '../../src/ui/capacity/review';
import { assignment, dataset, person, project, salary } from './fixtures';

const pay = (won: number) => [{ effectiveFrom: '2020-01', components: salary(won) }];
/** 가상A 6,000만 잔여 100% · 가상B 4,800만 기존 10%(2027-04~08) · 가상C 7,200만 잔여 100%, 모두 현금 가능 */
const data = (over: Partial<Dataset> = {}): Dataset => ({
  ...dataset({
    persons: [person({ id: 'A', name: '가상A', salaryHistory: pay(60_000_000) }), person({ id: 'B', name: '가상B', salaryHistory: pay(48_000_000) }), person({ id: 'C', name: '가상C', salaryHistory: pay(72_000_000) })],
    projects: [project({ id: 'x', name: '기존', periods: [{ year: 1, start: '2027-01', end: '2027-12' }] })],
    assignments: [assignment({ personId: 'B', projectId: 'x', start: '2027-04', end: '2027-08', rate: 10 })],
  }),
  company: { size: 'sme', specialistRegistered: true },
  ...over,
});
const scenario = (over: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '신규', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-28T09:00',
  funds: { A: 'cash', B: 'cash', C: 'cash' }, plan: { method: 'target' }, targetCash: 50_000_000, margin: { personCap: 100, limitLast: true }, fixedRates: { A: 30 }, ...over,
});
const review = (s: CapacityScenario, d = data()) => {
  const r = computeReview(d, s);
  return { ...r, rate: (id: string) => r.proposal?.find((x) => x.personId === id)?.rate };
};

describe('[+ 배정]으로 넣은 사람 (D104)', () => {
  const none = { fixedRates: undefined };
  it('목표가 차 있어도 최소 참여율부터 들어가고, 목표는 넘지 않게 다시 나눔', () => {
    const base = scenario({ ...none, targetCash: 10_000_000, minRate: 10 });
    const before = review(base);
    const out = ['A', 'B', 'C'].find((id) => before.rate(id) === undefined)!;
    const after = review({ ...base, includeIds: [out] });
    expect(after.rate(out)).toBeGreaterThanOrEqual(10);
    expect(after.plan!.cash).toBeLessThanOrEqual(10_000_000);
  });
  it('재원의 목표가 없으면 최소 참여율(없으면 10%)만. 방식이 최소·최대여도 넣음', () => {
    const s = scenario({ ...none, funds: { A: 'inKind', B: 'cash', C: 'cash' }, includeIds: ['A'] });
    expect([review(s).rate('A'), review({ ...s, minRate: 15 }).rate('A')]).toEqual([10, 15]);
    expect(review({ ...s, plan: { method: 'min' } }).proposal!.map((x) => [x.personId, x.rate])).toEqual([['A', 10]]);
    expect(review({ ...s, plan: { method: 'max' } }).rate('A')).toBe(100);
  });
  it('고르게: 넣은 사람도 같은 참여율. 직접 넣은 값이 우선, 없는 사람은 무시', () => {
    const even = scenario({ ...none, plan: { method: 'target', order: 'even' }, includeIds: ['B', '없는 사람'] });
    const r = review(even);
    expect(new Set(['A', 'B', 'C'].map(r.rate))).toEqual(new Set([27.77]));
    expect(review({ ...even, fixedRates: { B: 0 } }).rate('B')).toBeUndefined();
    // 직접 넣은 값만으로 목표가 차 있어도 빠지지 않음
    expect(review({ ...even, fixedRates: { A: 100 } }).rate('B')).toBe(10);
    // 인원 추가를 끈 채 필요 인원보다 더 넣어도 함께 고르게
    const three = review({ ...even, plan: { method: 'target', order: 'even', noExtra: true }, staffing: { kind: 'roles', member: { count: 1, minRate: 0 } }, includeIds: ['A', 'B', 'C'] });
    expect(['A', 'B', 'C'].map(three.rate)).toEqual([27.77, 27.77, 27.77]);
  });
});

describe('배정 참여율 직접 입력', () => {
  it('현금 5,000만 · 가상A 30% → 정확히 30% 1,800만, 나머지 3,200만은 B·C로', () => {
    const r = review(scenario());
    expect([r.rate('A'), r.plan!.people.A!.amount, r.plan!.direct]).toEqual([30, 18_000_000, { cash: 18_000_000, inKind: 0 }]);
    const auto = (r.plan!.people.B?.amount ?? 0) + (r.plan!.people.C?.amount ?? 0); // 여유 큰 순이라 가상C로 다 차면 가상B는 넣지 않음
    expect(r.plan!.cash).toBe(18_000_000 + auto);
    expect(auto).toBeLessThanOrEqual(32_000_000);
    expect(auto).toBeGreaterThan(31_990_000);
    const [cash, inKind] = fundLines(r.plan!);
    expect(cash).toEqual({ kind: 'cash', target: 50_000_000, direct: 18_000_000, auto, left: 32_000_000 - auto, over: false });
    expect(fundLineText(inKind!)).toBe('목표 없음 · 직접 배정 0원 · 자동 배정 0원');
  });
  it('여유 큰 순은 가상C를 먼저, 고르게 나눠서는 B·C가 같은 참여율', () => {
    const room = review(scenario());
    expect(room.rate('C')!).toBeGreaterThan(44);
    expect(room.rate('B') ?? 0).toBeLessThan(1.1);
    const even = review(scenario({ plan: { method: 'target', order: 'even' } }));
    expect([even.rate('A'), even.rate('B'), even.rate('C')]).toEqual([30, 26.66, 26.66]);
    expect([even.plan!.people.B!.amount, even.plan!.people.C!.amount]).toEqual([12_796_000, 19_195_000]);
    expect(48_000_000 * 0.2667 + 72_000_000 * 0.2667).toBeGreaterThan(32_000_000); // 0.01%만 더 올려도 넘음
  });
  it('고르게: 필요 인력의 최소 참여율을 먼저, 최대에 닿은 사람은 멈추고 나머지를 계속 올림', () => {
    const busy = data();
    const d = { ...busy, assignments: [{ ...busy.assignments[0]!, rate: 80 }] }; // 가상B 최대 20%
    const s = scenario({ plan: { method: 'target', order: 'even' }, staffing: { kind: 'roles', member: { count: 2, minRate: 15 } } });
    const r = review(s, d);
    expect([r.rate('A'), r.rate('B'), r.rate('C'), r.verdict!.ok]).toEqual([30, 20, 31.11, true]); // 960만 + 72,000 × 311.1
    expect(r.plan!.cash).toBeLessThanOrEqual(50_000_000);
  });
  it('최대를 넘으면 깎지 않고 오류와 최대, 고칠 때까지 제안 없음. 가상B 95% → 최대 90%', () => {
    const r = review(scenario({ fixedRates: { B: 95 } }));
    expect(r.fixedErrors).toEqual([{ personId: 'B', rateBp: 9500, maxBp: 9000, kind: 'over' }]);
    expect([r.proposal, r.plan]).toEqual([undefined, undefined]);
    expect(review(scenario({ fixedRates: { B: 90 } })).rate('B')).toBe(90);
  });
  it('직접 배정만으로 목표를 넘으면 남은 금액이 음수. 자동 배정은 0원', () => {
    const r = review(scenario({ fixedRates: { A: 100 } }));
    expect(fundLines(r.plan!)[0]).toEqual({ kind: 'cash', target: 50_000_000, direct: 60_000_000, auto: 0, left: -10_000_000, over: true });
    expect(fundLineText(fundLines(r.plan!)[0]!)).toBe('목표 50,000,000원 · 직접 배정 60,000,000원 · 자동 배정 0원 · 남은 금액 -10,000,000원');
    expect(r.proposal!.map((x) => x.personId)).toEqual(['A']);
  });
  it('세 방식 모두 직접 넣은 사람은 고정. 0%는 넣지 않음', () => {
    const staffing: CapacityScenario['staffing'] = { kind: 'roles', member: { count: 2, minRate: 10 } };
    const of = (method: 'min' | 'target' | 'max', fixedRates = { A: 30 } as Record<string, number>) => review(scenario({ staffing, plan: { method }, fixedRates }));
    for (const m of ['min', 'target', 'max'] as const) expect(of(m).rate('A'), m).toBe(30);
    expect(of('min').proposal!.map((x) => x.rate).sort()).toEqual([10, 30]); // 가상A가 필요 인원 한 명을 채움
    expect([of('max').rate('B'), of('max').rate('C')]).toEqual([90, 100]);
    expect(of('max', { A: 0 }).rate('A')).toBeUndefined();
  });
  it('필요 인력을 넣지 않은 최소로 배정도 직접 넣은 사람은 배정', () => {
    expect(review(scenario({ plan: { method: 'min' } })).proposal).toEqual([expect.objectContaining({ personId: 'A', rate: 30 })]);
    expect(review(scenario({ plan: { method: 'min' }, fixedRates: {} })).proposal).toBeUndefined();
  });
  it('지급구분은 그대로 하나: 현물로 고른 사람은 현금 목표에 넣지 않음. 동시수행 상한이면 직접 넣을 수 없음', () => {
    const r = review(scenario({ funds: { A: 'inKind', B: 'cash', C: 'cash' } }));
    expect(r.plan!.direct).toEqual({ cash: 0, inKind: 18_000_000 });
    expect([r.rate('A'), r.persons.find((x) => x.personId === 'A')!.fund]).toEqual([30, 'inKind']);
    const base = data();
    const five = [1, 2, 3, 4, 5].map((n) => project({ id: `p${n}`, periods: [{ year: 1, start: '2027-01', end: '2027-12' }] }));
    const full = { ...base, projects: [...base.projects, ...five], assignments: [...base.assignments, ...five.map((x) => assignment({ id: `a-${x.id}`, personId: 'A', projectId: x.id, start: '2027-01', end: '2027-12', rate: 1 }))] };
    expect(review(scenario(), full).fixedErrors).toEqual([expect.objectContaining({ personId: 'A', kind: 'limit' })]);
  });
  it('연구책임자를 표에 직접 넣으면 그 값이 책임자 참여율', () => {
    const s = scenario({ piPersonId: 'A', staffing: { kind: 'roles', pi: { count: 1, minRate: 20 } }, plan: { method: 'target', piRate: 25 } });
    expect(review(s).proposal!.find((x) => x.personId === 'A')).toMatchObject({ role: 'PI', rate: 30 });
    expect(review({ ...s, fixedRates: {} }).rate('A')).toBe(25);
    const low = review({ ...s, fixedRates: { A: 10 } }); // 책임자 최소 참여율 미만
    expect([low.verdict!.ok, low.proposal]).toEqual([false, undefined]);
  });
});

it("'최대 n%'의 근거: 사업기간 중 남은 참여율이 가장 적은 달 기준 (D92)", () => {
  const p = (id: string, s = scenario()) => review(s).persons.find((x) => x.personId === id)!;
  expect([p('B').assignBp, p('B').maxWhy]).toEqual([9000, { capBp: 10_000, usedBp: 1000, span: { from: '2027-04', to: '2027-08' } }]);
  expect(maxHint(p('B'), false)).toBe('최대 90% = 1인 상한 100% − 기존 참여율 10% (남은 참여율이 가장 적은 2027-04~2027-08 기준)');
  expect(maxWhyText(p('A'))).toBe('최대 100% = 1인 상한 100% (기존 참여 과제 없음)');
  expect(maxWhyText(p('B', scenario({ margin: { personCap: 90 } })))).toBe('최대 80% = 1인 상한 90% − 기존 참여율 10% (남은 참여율이 가장 적은 2027-04~2027-08 기준)');
});
