/** 공고일(신청 기준일) 기준 최대 참여율과 협약변경 반영 계획 (D92). 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { computeReview } from '../../src/engine/projectReview';
import { amendParts,laterText, maxHint } from '../../src/ui/capacity/review';
import { assignment, dataset, person, project, salary } from './fixtures';

type Row = [name: string, start: string, end: string, rate: number];
/** 가상B 4,800만. 과제마다 한 줄 */
const data = (rows: Row[] = [['A과제', '2026-01', '2027-08-31', 70]], hireDate = '2020-01-01'): Dataset => ({
  ...dataset({
    persons: [person({ id: 'B', name: '가상B', hireDate, salaryHistory: [{ effectiveFrom: '2020-01', components: salary(48_000_000) }] })],
    projects: rows.map(([name, start, end]) => project({ id: name, name, periods: [{ year: 1, start, end }] })),
    assignments: rows.map(([name, start, end, rate]) => assignment({ personId: 'B', projectId: name, start, end, rate })),
  }),
  company: { size: 'sme', specialistRegistered: true },
});
const scenario = (over: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '신규', start: '2027-10-01', end: '2029-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-28T09:00', announceDate: '2027-03-01', funds: { B: 'cash' }, margin: { personCap: 100 }, ...over,
});
const { announceDate: _none, ...blank } = scenario();
const of = (s: CapacityScenario, d = data(), today = '2026-12-28') => computeReview(d, s, today).persons[0]!;

describe('공고일 기준 최대', () => {
  it('공고일에 진행 중이면 신규 과제 시작 전에 끝나는 과제도 뺌 → 최대 30%. 최대 인건비도 같은 기준', () => {
    const p = of(scenario());
    expect([p.usableBp, p.assignBp, p.amount]).toEqual([3000, 3000, 48_000_000 * 0.3 * 2.25]);
    expect(maxHint(p, false)).toBe('최대 30% = 1인 상한 100% − 기존 참여율 70% (공고일 2027-03-01 기준: A과제 70%)');
  });
  it('공고일을 비우면 오늘 기준', () => {
    expect(of(blank, data(), '2027-09-15').assignBp).toBe(10_000);
    const p = of(blank, data(), '2027-02-15');
    expect([p.assignBp, maxHint(p, false)]).toEqual([3000, '최대 30% = 1인 상한 100% − 기존 참여율 70% (오늘 2027-02-15 기준: A과제 70%)']);
  });
  it('신규 과제가 A과제 진행 중에 시작하면 겹치는 달 기준', () => {
    const p = of(scenario({ announceDate: '2025-12-01', start: '2027-06-01' }));
    expect([p.assignBp, maxHint(p, false)]).toEqual([3000, '최대 30% = 1인 상한 100% − 기존 참여율 70% (남은 참여율이 가장 적은 2027-06~2027-08 기준)']);
  });
  it('공고일보다 사업기간 중에 남은 참여율이 더 적으면 그 달, 같으면 공고일', () => {
    const rows: Row[] = [['A과제', '2026-01', '2027-08', 10], ['B과제', '2028-01', '2028-06', 40]];
    expect(maxHint(of(scenario(), data(rows)), false)).toBe('최대 60% = 1인 상한 100% − 기존 참여율 40% (남은 참여율이 가장 적은 2028-01~2028-06 기준)');
    expect(maxHint(of(scenario(), data([rows[0]!, ['B과제', '2028-01', '2028-06', 10]])), false)).toBe('최대 90% = 1인 상한 100% − 기존 참여율 10% (공고일 2027-03-01 기준: A과제 10%)');
  });
  it('공고일 뒤에 시작해 신규 과제 전에 끝나는 과제는 걸리지 않음. 기존 과제가 없으면 없다고 적음', () => {
    expect(of(scenario(), data([['A과제', '2027-04', '2027-08', 70]])).assignBp).toBe(10_000);
    expect(maxHint(of(scenario(), data([])), false)).toBe('최대 100% = 1인 상한 100% (기존 참여 과제 없음)');
  });
  it('공고일에 재직하지 않았거나 공고일이 사업기간 뒤면 쓰지 않음', () => {
    expect(of(scenario(), data(undefined, '2027-04-01')).assignBp).toBe(10_000);
    expect(of(scenario({ announceDate: '2030-01-01' })).assignBp).toBe(10_000);
  });
});

describe('기존 과제 종료 시점', () => {
  it('신규 과제 시작 전에 끝나는 과제도 표시', () => {
    expect(laterText(of(scenario()))).toBe('2027-09~ 협약변경 시 최대 100% (A과제)');
  });
  it('1인 상한 90%면 최대도 90%. 이미 상한까지 넣을 수 있으면 줄 없음 (D95)', () => {
    const cap = { margin: { personCap: 90 } };
    expect(laterText(of(scenario(cap)))).toBe('2027-09~ 협약변경 시 최대 90% (A과제)');
    expect(laterText(of(scenario(cap), data([['A과제', '2026-01', '2027-08', 50], ['B과제', '2026-01', '2028-03', 20]])))).toBe('2027-09~ 협약변경 시 최대 70% (A과제)\n2028-04~ 협약변경 시 최대 90% (B과제)');
    expect(of(scenario(cap), data([['A과제', '2026-01', '2027-08', 0]])).later).toEqual([]);
  });
  it('다른 달이면 두 줄, 같은 달이면 한 줄에 두 이름', () => {
    expect(laterText(of(scenario(), data([['A과제', '2026-01', '2027-08', 50], ['B과제', '2026-01', '2028-03', 20]])))).toBe('2027-09~ 협약변경 시 최대 80% (A과제)\n2028-04~ 협약변경 시 최대 100% (B과제)');
    expect(laterText(of(scenario(), data([['A과제', '2026-01', '2027-08', 50], ['B과제', '2026-01', '2027-08', 20]])))).toBe('2027-09~ 협약변경 시 최대 100% (A과제·B과제)');
  });
});

describe('연차별 방식과 협약변경 반영 계획', () => {
  const byYear = (amend: boolean, over: Partial<CapacityScenario> = {}, year = 100_000_000) =>
    computeReview(data(), scenario({ plan: { method: 'target', ...(amend ? { amend: true } : {}) }, targetCash: year * 3, targetByYear: { 1: { cash: year }, 2: { cash: year }, 3: { cash: year } }, ...over }), '2026-12-28');
  const rates = (years: { people: Record<string, { rateBp: number }> }[]) => years.map((y) => y.people.B!.rateBp / 100);

  it('끄면 모든 연차 최대 30%', () => {
    const r = byYear(false);
    expect([rates(r.plan!.years), r.plan!.cash, r.plan!.amended]).toEqual([[30, 30, 30], 32_400_000, undefined]);
    expect(r.persons[0]!.byYear.map((y) => y.assignBp)).toEqual([3000, 3000, 3000]);
  });
  it('켜면 2차부터 늘어나고, 신청 계획은 그대로. 제안(과제 만들기)도 신청 계획', () => {
    const r = byYear(true);
    const { amended } = r.plan!;
    expect([rates(r.plan!.years), r.plan!.cash]).toEqual([[30, 30, 30], 32_400_000]);
    expect([rates(amended!.years), amended!.cash, amended!.people.B!.amount]).toEqual([[30, 100, 100], 99_600_000, 99_600_000]);
    expect(amended!.changed).toEqual([{ year: 2, personIds: ['B'] }, { year: 3, personIds: ['B'] }]);
    expect(amendParts(r.plan, 'B')).toEqual(['2~3차 100%']);
    expect(r.proposal).toEqual([{ personId: 'B', role: 'member', rate: 30 }]);
    expect(maxHint(r.persons[0]!, true).split('\n')).toEqual([
      '1차: 최대 30% = 1인 상한 100% − 기존 참여율 70% (공고일 2027-03-01 기준: A과제 70%)',
      '2차: 최대 30% = 1인 상한 100% − 기존 참여율 70% (공고일 2027-03-01 기준: A과제 70%) · 협약변경 시 최대 100%',
      '3차: 최대 30% = 1인 상한 100% − 기존 참여율 70% (공고일 2027-03-01 기준: A과제 70%) · 협약변경 시 최대 100%',
    ]);
  });
  it('연차별 목표를 넘지 않고, 목표를 이미 채웠거나 직접 넣은 참여율이면 그대로', () => {
    const part = byYear(true, {}, 24_000_000).plan!.amended!; // 연 2,400만 = 50%
    expect([rates(part.years), part.cash]).toEqual([[30, 50, 50], 51_600_000]);
    expect(byYear(true, {}, 3_000_000).plan!.amended).toMatchObject({ changed: [], cash: 9_000_000 - 9_000_000 % 1000 });
    expect(byYear(true, { fixedRates: { B: 20 } }).plan!.amended!.changed).toEqual([]);
  });
  it('기간 전체 목표에서는 쓰지 않음', () => {
    const { targetByYear: _y, ...whole } = scenario({ plan: { method: 'target', amend: true }, targetCash: 300_000_000 });
    expect(computeReview(data(), whole, '2026-12-28').plan!.amended).toBeUndefined();
  });
});
