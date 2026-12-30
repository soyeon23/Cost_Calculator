/** 과제별 최소 참여율 (D99): 참여율은 0% 또는 최소 이상. 부록 8명, 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { assumptionProblems, type AssumedScenario } from '../../src/engine/assumptions';
import { openSalaryRecord } from '../../src/engine/estimate';
import { directMinRate, isUnderMin, scenarioMinRate, underMinPairs } from '../../src/engine/minRate';
import { computeReview, reviewToProject } from '../../src/engine/projectReview';
import { reviewWithTail } from '../../src/engine/reviewTail';
import { parseBackupValue } from '../../src/io/backup';
import { judgeText, minRateText, targetTexts } from '../../src/ui/capacity/review';
import { assignment, dataset, person, project } from './fixtures';
import { appendixData } from './rateFixture';

const ALL = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const data = (pay: (id: string) => number = () => 48_000_000): Dataset => ({ ...appendixData({ persons: (p) => ({ ...p, salaryHistory: [openSalaryRecord(pay(p.id))] }) }), company: { size: 'sme', specialistRegistered: true } });
const scenario = (over: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '신규', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-28T09:00', plan: { method: 'target' }, minRate: 10,
  funds: Object.fromEntries(ALL.map((id) => [id, 'cash'])), ...over,
});
const member = (count: number, minRate: number): CapacityScenario['staffing'] => ({ kind: 'roles', member: { count, minRate } });
const rates = (d: Dataset, s: CapacityScenario) => Object.fromEntries((computeReview(d, s).proposal ?? []).map((x) => [x.personId, x.rate]));

describe('최소 참여율 값', () => {
  it('필요 인력의 n% 이상이 더 크면 그 값이 우선, 과제의 최소를 비우면 직접 입력은 막지 않음', () => {
    expect([scenarioMinRate({ minRate: 10 }, 'member'), scenarioMinRate({ minRate: 10, staffing: member(1, 20) }, 'member'), scenarioMinRate({ minRate: 10, staffing: member(1, 5) }, 'member'), scenarioMinRate({ minRate: 10, staffing: member(1, 20) }, 'PI')]).toEqual([10, 20, 10, 10]);
    expect([directMinRate({ staffing: member(1, 20) }, 'member'), directMinRate({ minRate: 10, staffing: member(1, 20) }, 'member')]).toEqual([0, 20]);
  });
  it('0%·미정·빈 최소는 어기지 않음, 정확히 같으면 통과', () => {
    expect([isUnderMin(0, 10), isUnderMin(null, 10), isUnderMin(9.99, 10), isUnderMin(10, 10), isUnderMin(5, undefined), isUnderMin(5, 0)]).toEqual([false, false, true, false, false, false]);
  });
  it('안내 문구', () => {
    expect(minRateText({ minRate: 10 })).toBe('이 과제의 최소 참여율 10% (공고 기준, ① 과제 정보에서 변경)');
    expect(minRateText({ minRate: 10, staffing: member(1, 20) })).toBe('최소 참여율 20% (③ 필요 인력 기준, 이 과제의 최소 10%보다 커서 우선)');
    expect(minRateText({ staffing: member(1, 20) })).toBe('');
  });
});

describe('자동 배정', () => {
  it('투입 가능이 최소보다 작은 사람은 제외, 최소를 비우면 이전처럼 포함', () => {
    const find = (s: CapacityScenario) => computeReview(data(), s).persons.find((p) => p.personId === 'A')!; // 투입 가능 1%
    expect([find(scenario()).reason, judgeText(find(scenario()), scenario())]).toEqual(['low', '제외: 여유 부족 (10% 미만)']);
    const { minRate: _none, ...blank } = scenario();
    expect(find(blank).reason).toBeUndefined();
    expect(rates(data(), { ...blank, plan: { method: 'max' } }).A).toBe(1);
    expect(rates(data(), scenario({ plan: { method: 'max' } })).A).toBeUndefined();
  });
  it('총 필요 참여율: 마지막 사람이 최소에 못 미치면 최소까지 올리고 앞 사람을 낮춰 합은 그대로', () => {
    // 여유: 가상E 100%, 가상C 82%
    const s = scenario({ personIds: ['E', 'C'], staffing: { kind: 'total', rate: 105 }, plan: { method: 'min' } });
    expect(rates(data(), s)).toEqual({ E: 95, C: 10 });
    const { minRate: _none, ...blank } = s;
    expect(rates(data(), blank)).toEqual({ E: 100, C: 5 });
  });
  it("'고르게 나눠서': 1인당 최소에 못 미치면 인원을 줄이고 여유가 큰 사람부터", () => {
    // 연봉 4,800만 × 10% = 4,800,000 → 목표 15,000,000은 7명이 아니라 3명까지. 여유 큰 순 = 가상E 100%, 가상C 82%, 가상H 70%
    const r = rates(data(), scenario({ targetCash: 15_000_000, plan: { method: 'target', order: 'even' } }));
    expect(Object.keys(r).sort()).toEqual(['C', 'E', 'H']);
    expect(Object.values(r).every((x) => x >= 10)).toBe(true);
  });
  it('남은 금액이 최소 참여율만큼도 안 되면 사람을 더 넣지 않고, 부족 원인에 최소 참여율', () => {
    // 가상E 4,800만: 10% = 4,800,000 > 목표 3,000,000
    const s = scenario({ personIds: ['E'], targetCash: 3_000_000 });
    const r = computeReview(data(), s);
    expect(r.proposal).toBeUndefined();
    expect(r.plan!.targets[0]).toEqual({ kind: 'cash', target: 3_000_000, got: 0, short: { amount: 3_000_000, reserve: 0, cap: 0, min: 3_000_000, people: 0 } });
    expect(targetTexts(r.plan!.targets[0]!).why).toBe('최소 참여율 때문에 3,000,000원 덜 채움');
    expect(reviewWithTail(data(), s, r).result.plan!.targets[0]!.got).toBe(0);
  });
  it('무작위(기간 전체·연차별 목표, 세 순서, 협약변경 반영): 모든 연차에서 0% 또는 최소 이상, 부족 원인의 합 = 부족 금액', () => {
    let seed = 11;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    let checked = 0;
    for (let k = 0; k < 60; k++) {
      const d = data(() => 24_000_000 + rand(60) * 1_000_003);
      const minRate = [5, 10, 15][rand(3)]!;
      const need = [0, 12, 20][rand(3)]!;
      const byYear = rand(2) === 1;
      const goal = () => ({ cash: 1 + rand(60) * 1_000_000, inKind: 1 + rand(60) * 1_000_000 });
      const s = scenario({
        minRate, end: '2029-12-31', funds: Object.fromEntries(ALL.map((id) => [id, rand(2) ? 'cash' : 'inKind'])),
        ...(need ? { staffing: member(1 + rand(2), need) } : {}),
        plan: { method: 'target', amend: true, ...[{}, { order: 'salary' as const }, { order: 'even' as const }][rand(3)]! },
        margin: { personCap: [80, 100][rand(2)]!, reserve: rand(3) * 60, limitLast: true },
        ...(byYear ? { targetByYear: { 1: goal(), 2: goal(), 3: goal() } } : { targetCash: goal().cash * 3, targetInKind: goal().inKind * 3 }),
      });
      const r = computeReview(d, s);
      const floor = Math.max(minRate, need) * 100;
      for (const year of [...(r.plan?.years ?? []), ...(r.plan?.amended?.years ?? [])]) {
        for (const x of Object.values(year.people)) {
          checked++;
          expect(x.rateBp === 0 || x.rateBp >= floor).toBe(true);
        }
      }
      for (const t of r.plan?.targets ?? []) if (t.short) expect(t.short.reserve + t.short.cap + (t.short.min ?? 0) + t.short.people).toBe(t.short.amount);
    }
    expect(checked).toBeGreaterThan(300);
  });
});

describe('직접 넣은 배정 참여율', () => {
  it('최소보다 작으면 깎거나 올리지 않고 오류, 0%와 최소는 통과, ②가 크면 ② 기준', () => {
    const errors = (s: CapacityScenario) => computeReview(data(), s).fixedErrors;
    expect(errors(scenario({ fixedRates: { E: 9.99 } }))).toEqual([{ personId: 'E', rateBp: 999, maxBp: 10_000, minBp: 1000, kind: 'under' }]);
    expect(errors(scenario({ fixedRates: { E: 0, C: 10 } }))).toBeUndefined();
    expect(errors(scenario({ fixedRates: { E: 15 }, staffing: member(1, 20) }))![0]).toMatchObject({ kind: 'under', minBp: 2000 });
    const { minRate: _none, ...blank } = scenario({ fixedRates: { E: 5 } });
    expect(errors(blank)).toBeUndefined();
  });
  it('연구책임자: 비우면 최소 참여율, 더 작게 넣으면 다시 확인', () => {
    const s = scenario({ piPersonId: 'E', staffing: { kind: 'roles', pi: { count: 1, minRate: 0 } }, plan: { method: 'min' } });
    expect(rates(data(), s)).toEqual({ E: 10 });
    expect(computeReview(data(), { ...s, plan: { method: 'min', piRate: 5 } }).verdict).toMatchObject({ ok: false, lead: 'rateLow' });
  });
  it("'가정으로 포함'한 뒤 최소를 올리면 다시 확인 필요", () => {
    const s = scenario({ assumed: [{ personId: 'E', role: 'member', rate: 10 }] }) as AssumedScenario;
    expect(assumptionProblems(data(), s)).toEqual([]);
    expect(assumptionProblems(data(), { ...s, minRate: 15 })).toEqual([{ personId: 'E', kind: 'under' }]);
  });
});

describe('과제에 저장', () => {
  it('과제 만들기: 검토안의 값 그대로, 비었으면 과제도 비어 있음. 백업에서 다시 읽음', () => {
    const make = (s: CapacityScenario) => reviewToProject(data(), s, [{ personId: 'E', role: 'member', rate: 20 }], { projectId: 'n', newId: () => 'a1' });
    const { minRate: _none, ...blank } = scenario();
    expect([make(scenario({ minRate: 12.5 })).project.minRate, 'minRate' in make(blank).project]).toEqual([12.5, false]);
    const d = data();
    const built = make(scenario());
    const back = parseBackupValue(JSON.parse(JSON.stringify({ ...d, projects: [...d.projects, built.project] })));
    expect(back.ok && back.data.projects.at(-1)!.minRate).toBe(10);
  });
});

describe('기존 과제에서 최소보다 낮은 배정', () => {
  const YEARS = [{ year: 1, start: '2026-01', end: '2026-12' }, { year: 2, start: '2027-01', end: '2027-12' }];
  const of = (minRate: number | undefined, ...rows: [string, string, number | null][]) =>
    underMinPairs(
      dataset({ persons: [person({ id: 'a' })], projects: [project({ id: 'x', periods: YEARS, ...(minRate ? { minRate } : {}) })], assignments: rows.map(([start, end, rate], i) => assignment({ id: `r${i}`, personId: 'a', projectId: 'x', start, end, rate })) }),
      '2026-12-28',
    ).map((x) => x.rate);
  it('낮으면 찾음, 0%·미정·최소와 같음·빈 최소는 아님', () => {
    expect(of(10, ['2026-01', '2027-12', 5])).toEqual([5]);
    expect([of(10, ['2026-01', '2027-12', 0]), of(10, ['2026-01', '2027-12', null]), of(10, ['2026-01', '2027-12', 10]), of(undefined, ['2026-01', '2027-12', 5])]).toEqual([[], [], [], []]);
  });
  it('연차별: 앞으로의 연차가 낮으면 찾고, 기준일 전에 끝난 기간은 보지 않음. 같은 날 여러 줄은 합', () => {
    expect(of(10, ['2026-01', '2026-12', 20], ['2027-01', '2027-12', 8])).toEqual([8]);
    expect(of(10, ['2026-01', '2026-11', 5], ['2026-12', '2027-12', 20])).toEqual([]);
    expect(of(10, ['2026-01', '2027-12', 6], ['2026-01', '2027-12', 6])).toEqual([]);
  });
});
