/** 검토 결과에 반영한 끝자리 조정 (D98): 화면 금액 = 만든 과제의 계상액. 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { applyTail } from '../../src/engine/fundAdjust';
import { computeReview, reviewToProject } from '../../src/engine/projectReview';
import { computeReport } from '../../src/engine/report';
import { reviewWithTail } from '../../src/engine/reviewTail';
import { reviewSheet } from '../../src/io/rateExcel';
import { assignment, dataset, person, project, salary } from './fixtures';

const pay = (won: number) => [{ effectiveFrom: '2020-01', components: salary(won) }];
const data = (over: Partial<Dataset> = {}): Dataset => ({
  ...dataset({ persons: [person({ id: 'A', name: '가상A', salaryHistory: pay(61_370_000) }), person({ id: 'B', name: '가상B', salaryHistory: pay(48_110_000) }), person({ id: 'C', name: '가상C', salaryHistory: pay(39_990_000) })] }),
  company: { size: 'sme', specialistRegistered: true },
  ...over,
});
const scenario = (over: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '신규', start: '2027-04-01', end: '2029-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-28T09:00', plan: { method: 'target' }, funds: { A: 'cash', B: 'cash', C: 'inKind' }, ...over,
});
const TODAY = '2026-12-28';
const run = (d: Dataset, s: CapacityScenario) => {
  const raw = computeReview(d, s, TODAY);
  return { raw, ...reviewWithTail(d, s, raw) };
};

describe('검토 결과의 끝자리 조정', () => {
  const cases: [string, Partial<CapacityScenario>][] = [
    ['기간 전체 목표', { targetCash: 200_000_123, targetInKind: 50_000_777 }],
    ['연차별 목표', { targetByYear: { 1: { cash: 40_000_123, inKind: 9_000_000 }, 2: { cash: 60_000_001 }, 3: { cash: 70_005_000, inKind: 12_345_678 } }, targetCash: 170_005_124, targetInKind: 21_345_678 }],
    ['다른 사람을 고름', { targetCash: 200_000_123, targetInKind: 50_000_777, tailPersons: { cash: 'B' } }],
  ];
  it.each(cases)('%s: 남은 금액 0원, 연차 합 = 사람 합 = 총액 = 만든 과제의 계상액', (_, over) => {
    const d = data();
    const s = scenario(over);
    const { raw, result, tail } = run(d, s);
    const plan = result.plan!;
    expect([plan.cash, plan.inKind]).toEqual([s.targetCash, s.targetInKind]);
    expect(plan.targets.every((t) => t.got === t.target && !t.short)).toBe(true);
    expect(plan.tail).toEqual({ cash: plan.cash - raw.plan!.cash, inKind: plan.inKind - raw.plan!.inKind });

    const picks = result.proposal!.map((x) => ({ ...x, fund: x.fund ?? result.persons.find((p) => p.personId === x.personId)!.fund }));
    let n = 0;
    const built = reviewToProject(d, s, picks, { projectId: 'p', newId: () => `a${n++}` });
    const report = computeReport({ ...d, projects: [applyTail(d, tail!.tails, built, tail!.chosen).project], assignments: built.assignments });
    expect(report.total).toEqual({ cash: plan.cash, inKind: plan.inKind, total: plan.cash + plan.inKind });
    for (const y of plan.years) {
      for (const [id, x] of Object.entries(y.people)) expect(x.amount).toBe(report.cells.filter((c) => c.personId === id && c.projectYear === y.year).reduce((v, c) => v + c.amount, 0));
      expect(Object.values(y.people).reduce((v, x) => v + x.amount!, 0)).toBe(y.cash + y.inKind);
    }
    expect(Object.values(plan.people).reduce((v, x) => v + (x.amount ?? 0), 0)).toBe(plan.cash + plan.inKind);
    expect(result.proposal).toEqual(raw.proposal); // 참여율은 그대로
  });

  it('조정 안 함이면 결과 그대로', () => {
    const { raw, result } = run(data(), scenario({ targetCash: 200_000_123, tailPersons: { cash: '' } }));
    expect(result).toBe(raw);
  });

  it('크게 모자랄 때 고르면 채운 만큼만: 부족 원인의 합 = 부족 금액, 협약변경 반영 계획은 같은 연차만 함께', () => {
    const d = data({ projects: [project({ id: 'x', name: 'A과제', periods: [{ year: 1, start: '2026-01', end: '2027-08-31' }] })], assignments: [assignment({ personId: 'B', projectId: 'x', start: '2026-01', end: '2027-08-31', rate: 70 })] });
    const year = { cash: 100_000_000 };
    const s = scenario({ start: '2027-10-01', personIds: ['B'], announceDate: '2027-02-15', targetCash: 300_000_000, targetByYear: { 1: year, 2: year, 3: year }, plan: { method: 'target', amend: true }, tailPersons: { cash: 'B' } });
    const { raw, result } = run(d, s);
    expect(raw.plan!.amended!.changed.map((x) => x.year)).toEqual([2, 3]);
    for (const t of result.plan!.targets) {
      expect(t.tail).toBeGreaterThan(0);
      expect(t.short!.amount).toBe(t.target - t.got);
      expect(t.short!.reserve + t.short!.cap + t.short!.people).toBe(t.short!.amount);
    }
    const { amended, years } = result.plan!;
    expect(amended!.years[0]!.cash).toBe(years[0]!.cash);
    expect(amended!.years.slice(1)).toEqual(raw.plan!.amended!.years.slice(1));
    expect(amended!.cash).toBe(amended!.years.reduce((n, y) => n + y.cash, 0));
  });

  it('엑셀의 신규 과제 검토 시트도 같은 금액', () => {
    const sheet = reviewSheet(data(), scenario({ targetCash: 200_000_123 }), { salary: 'all' }, '검토', TODAY);
    expect(sheet.rows.find((r) => r[0] === '총합')![3]).toBe(200_000_123);
    expect(sheet.rows.find((r) => r[0] === '목표 결과')![1]).toContain('잔액 없음');
  });
});
