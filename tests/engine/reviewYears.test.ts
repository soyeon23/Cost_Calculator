/** 신규 과제 검토의 연차별 배정 금액 (D86). 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { computeReview, reviewToProject, type ReviewResult } from '../../src/engine/projectReview';
import { computeReport } from '../../src/engine/report';
import { yearCostNote } from '../../src/ui/capacity/review';
import { dataset, person, salary } from './fixtures';

const pay = (won: number) => [{ effectiveFrom: '2020-01', components: salary(won) }];
const data = (pays: Record<string, number>): Dataset => ({
  ...dataset({ persons: Object.entries(pays).map(([id, won]) => person({ id, name: `가상${id}`, hireDate: '2020-01-01', salaryHistory: pay(won) })) }),
  company: { size: 'sme', specialistRegistered: true },
});
const scenario = (over: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '신규', start: '2027-04-01', end: '2031-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-28T09:00', plan: { method: 'target' }, funds: { A: 'inKind' }, ...over,
});
const yearsOf = (r: ReviewResult, id: string) => r.plan!.years.map((y) => [y.people[id]!.rateBp / 100, y.people[id]!.months, y.people[id]!.amount]);
const add = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
const floor = (won: number) => Math.floor(won / 1000) * 1000;

/** 사람 합 = 연차 합 = 지급구분 합 = 총액, 모두 천 원 단위 */
function expectSums(r: ReviewResult) {
  const plan = r.plan!;
  for (const kind of ['cash', 'inKind'] as const) {
    expect(add(plan.years.map((y) => y[kind]))).toBe(plan[kind]);
    for (const y of plan.years) expect(add(r.persons.filter((p) => p.fund === kind).map((p) => y.people[p.personId]?.amount ?? 0))).toBe(y[kind]);
  }
  for (const x of r.proposal ?? []) expect(add(plan.years.map((y) => y.people[x.personId]!.amount ?? 0))).toBe(plan.people[x.personId]!.amount);
  expect(add(Object.values(plan.people).map((x) => x.amount ?? 0))).toBe(plan.cash + plan.inKind);
}

describe('기간 전체', () => {
  it('2027-04~2031-12, 가상A 7,000만 30% 현물 → 1차 9개월 15,750,000 · 2~5차 각 21,000,000 · 합계 99,750,000', () => {
    const r = computeReview(data({ A: 70_000_000 }), scenario({ fixedRates: { A: 30 } }));
    expect(r.plan!.years.map((y) => [y.year, y.start, y.end, y.months, y.cash, y.inKind])).toEqual([
      [1, '2027-04', '2027-12', 9, 0, 15_750_000],
      ...[2, 3, 4, 5].map((n) => [n, `${2026 + n}-01`, `${2026 + n}-12`, 12, 0, 21_000_000]),
    ]);
    expect(yearsOf(r, 'A')).toEqual([[30, 9, 15_750_000], ...[2, 3, 4, 5].map(() => [30, 12, 21_000_000])]);
    expect([r.plan!.inKind, r.plan!.people.A!.amount, r.months]).toEqual([99_750_000, 99_750_000, 57]);
    expectSums(r);
  });

  it('버림이 생기는 연봉: 연차마다 버린 값의 합이 사람 합계·총액. 한 번에 버릴 때와의 차이는 사람마다 (연차 수 − 1)천 원 이하', () => {
    const [annual, rate] = [71_234_567, 33.33];
    const r = computeReview(data({ A: annual }), scenario({ fixedRates: { A: rate } }));
    const each = (months: number) => floor((annual * rate * months) / 1200);
    const sum = each(9) + 4 * each(12);
    expect([each(9), each(12), sum]).toEqual([17_806_000, 23_742_000, 112_774_000]);
    expect(r.plan!.people.A!.amount).toBe(sum);
    expect(each(57) - sum).toBe(2000); // 이전 방식(기간 합계에 한 번 버림) 112,776,000
    expectSums(r);
  });

  it('제안대로 만든 과제의 계상액과 사람·연차마다 같음', () => {
    const d = data({ A: 71_234_567, B: 48_111_111 });
    const s = scenario({ start: '2027-04-11', fixedRates: { A: 33.33, B: 21.07 } });
    const r = computeReview(d, s);
    let n = 0;
    const { project, assignments } = reviewToProject(d, s, r.proposal!.map((x) => ({ ...x, fund: r.persons.find((p) => p.personId === x.personId)!.fund })), { projectId: 'new', newId: () => `n${++n}` });
    const cells = computeReport({ ...d, projects: [project], assignments }).cells;
    for (const y of r.plan!.years) for (const id of ['A', 'B']) expect(cells.find((c) => c.personId === id && c.projectYear === y.year)!.amount).toBe(y.people[id]!.amount);
    expectSums(r);
  });

  it('중간 입사·퇴사: 참여하지 않는 연차는 0원, 개월 수는 재직한 달만', () => {
    const base = data({ A: 60_000_000 });
    const d = { ...base, persons: [{ ...base.persons[0]!, hireDate: '2028-07-01', resignDate: '2030-03-31' }] };
    const r = computeReview(d, scenario({ fixedRates: { A: 50 } }));
    expect(yearsOf(r, 'A')).toEqual([[0, 0, 0], [50, 6, 15_000_000], [50, 12, 30_000_000], [50, 3, 7_500_000], [0, 0, 0]]);
    expectSums(r);
  });

  it('최대 인건비도 같은 기준이라 최대로 배정한 금액과 같음', () => {
    const r = computeReview(data({ A: 71_234_567 }), scenario({ end: '2031-10-31', plan: { method: 'max' } }));
    expect(r.persons[0]!.amount).toBe(r.plan!.people.A!.amount);
    expect(r.summary.inKind).toBe(r.plan!.inKind);
  });
});

describe('목표 금액 맞추기', () => {
  it('목표를 연차 합 기준으로 맞춤: 목표 이하이고 0.01%만 더 올려도 넘음', () => {
    const annual = 71_234_567;
    const at = (bp: number) => floor((annual * bp * 9) / 120_000) + 4 * floor((annual * bp) / 10_000);
    for (const targetInKind of [100_000_000, 99_999_000, 123_457_000, 7_001_000]) {
      const r = computeReview(data({ A: annual }), scenario({ targetInKind }));
      const bp = Math.round(r.proposal![0]!.rate * 100);
      expect(r.plan!.targets[0]).toEqual({ kind: 'inKind', target: targetInKind, got: at(bp) });
      expect(at(bp)).toBeLessThanOrEqual(targetInKind);
      expect(at(bp + 1)).toBeGreaterThan(targetInKind);
      expectSums(r);
    }
  });

  it("'연차별'은 연차마다 참여율이 다르고, 연차 금액과 합계가 그 참여율대로", () => {
    const pays = { A: 70_000_000, B: 48_111_111 };
    const s = scenario({ end: '2029-12-31', funds: { A: 'inKind', B: 'cash' }, targetInKind: 60_000_000, targetCash: 45_000_000, targetByYear: { 1: { inKind: 15_750_000, cash: 5_000_000 }, 2: { inKind: 14_000_000, cash: 10_000_000 }, 3: { inKind: 30_250_000, cash: 30_000_000 } } });
    const r = computeReview(data(pays), s);
    expect(yearsOf(r, 'A')).toEqual([[30, 9, 15_750_000], [20, 12, 14_000_000], [43.21, 12, 30_247_000]]);
    expect(r.plan!.inKind).toBe(59_997_000);
    const b = yearsOf(r, 'B');
    expect(new Set(b.map((x) => x[0])).size).toBe(3);
    for (const [rate, months, amount] of b) expect(amount).toBe(floor((pays.B * Math.round(rate! * 100) * months!) / 120_000));
    expect(r.plan!.targets.filter((t) => t.kind === 'cash').map((t) => t.got)).toEqual(r.plan!.years.map((y) => y.cash));
    expectSums(r);
  });

  it('무작위: 세 순서·세 방식·두 목표 단위에서 합이 어긋나지 않고 목표를 넘지 않음', () => {
    let seed = 11;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const ids = ['A', 'B', 'C', 'D', 'E', 'F'];
    for (let k = 0; k < 60; k++) {
      const target = () => ({ cash: 1000 + rand(200) * 1_000_003, inKind: 1000 + rand(200) * 1_000_003 });
      const s = scenario({
        start: `2027-${String(1 + rand(12)).padStart(2, '0')}-${rand(2) ? '01' : '17'}`, end: `${2028 + rand(4)}-0${1 + rand(9)}-20`,
        funds: Object.fromEntries(ids.map((id) => [id, rand(2) ? 'cash' : 'inKind'])),
        plan: { method: (['target', 'target', 'max'] as const)[rand(3)]!, ...(['salary', 'even'].includes(['room', 'salary', 'even'][k % 3]!) ? { order: ['room', 'salary', 'even'][k % 3] as 'salary' | 'even' } : {}) },
        targetCash: target().cash, targetInKind: target().inKind, ...(rand(2) ? { targetByYear: { 1: target(), 2: target() } } : {}), ...(rand(2) ? { fixedRates: { A: 13.37 } } : {}),
      });
      const r = computeReview(data(Object.fromEntries(ids.map((id) => [id, 24_000_000 + rand(60) * 1_000_007]))), s);
      expectSums(r);
      for (const t of r.plan!.targets) if (!t.over) expect(t.got).toBeLessThanOrEqual(t.target);
    }
  });

  it('30명 × 20연차도 화면에서 바로 계산할 만큼 빠름', () => {
    const pays = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`P${i}`, 40_000_000 + i * 1_234_567]));
    const from = performance.now();
    const r = computeReview(data(pays), scenario({ start: '2027-04-01', end: '2046-12-31', targetCash: 9_876_543_000 }));
    expect(performance.now() - from).toBeLessThan(3000);
    expectSums(r);
  });
});

it('안내 문구: 기간 중 연봉이 바뀌는 배정 인원이 있으면 이름을 적음', () => {
  const s = scenario({ fixedRates: { A: 30 } });
  const d = data({ A: 70_000_000, B: 50_000_000 });
  expect(yearCostNote(computeReview(d, s))).toBe('연봉은 연차마다 같다고 보고 계산');
  const raise = { ...d, persons: d.persons.map((p) => ({ ...p, salaryHistory: [...p.salaryHistory, { effectiveFrom: '2028-01', components: salary(80_000_000) }] })) };
  const r = computeReview(raise, s);
  expect(yearCostNote(r)).toBe('연봉은 연차마다 같다고 보고 계산 · 급여 이력에 연봉 변경이 있는 가상A은(는) 그 달부터 바뀐 연봉으로 계산');
  expect(yearsOf(r, 'A').slice(0, 2)).toEqual([[30, 9, 15_750_000], [30, 12, 24_000_000]]);
});
