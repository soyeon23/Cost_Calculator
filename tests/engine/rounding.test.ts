/** A4: 금액 반올림 설정 — 단위(원·천 원) × 위치(월별·구간 행별·셀별) × 절사 (D38) */
import { describe, expect, it } from 'vitest';
import type { Assignment, Dataset, Project, RoundingPosition } from '../../src/domain/types';
import { datasetSchema } from '../../src/domain/schema';
import { computeRows } from '../../src/engine/aggregate';
import { applyRounding, computeCostLines, effectiveRounding, maxRawFor } from '../../src/engine/cost';
import { computeReport } from '../../src/engine/report';
import { DEFAULT_PRESET } from '../../src/rules';
import { assignment, dataset, person, project, salary } from './fixtures';
import { randomDataset } from './random';

const pj = (rounding?: Project['roundingOverride']) =>
  project({
    id: 'pj',
    partialMonth: 'half',
    announceDate: '2026-03-02',
    periods: [{ year: 1, start: '2026-07-16', end: '2026-12-31' }],
    laborCostCapByYear: { 1: 1e12 },
    ...(rounding ? { roundingOverride: rounding } : {}),
  });
const a = (id: string, personId: string, start: string, end: string, rate: number): Assignment =>
  assignment({ id, personId, projectId: 'pj', start, end, rate, fundSource: 'cashNewHire' });
const people = [
  person({ id: 'A', salaryByYear: { 2026: salary(60_000_000) } }),
  person({ id: 'B', salaryByYear: { 2026: salary(48_000_000) } }),
  person({ id: 'C', salaryByYear: { 2026: salary(53_000_000) } }),
];

describe('적용 규칙', () => {
  it('과제 설정이 없으면 프리셋 규칙 · 셀별(기존 동작)', () => {
    expect(effectiveRounding(pj(), DEFAULT_PRESET)).toEqual({ unit: 1000, mode: 'floor', position: 'cell' });
  });
  it('과제 설정이 있으면 그 단위·위치, 방법은 절사', () => {
    expect(effectiveRounding(pj({ unit: 1, position: 'row' }), DEFAULT_PRESET)).toEqual({ unit: 1, mode: 'floor', position: 'row' });
  });
});

describe('반올림 방법: 버림 / 반올림 (A8, D47)', () => {
  // 연봉 40,795,920 × 50% × 12개월 = 20,397,960원
  const d = (rounding: Project['roundingOverride']) =>
    dataset({
      persons: [person({ id: 'A', salaryByYear: { 2026: salary(40_795_920) } })],
      projects: [project({ id: 'pj', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], roundingOverride: rounding })],
      assignments: [assignment({ id: 'a', personId: 'A', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 50 })],
    });
  const total = (r: Project['roundingOverride']) => computeReport(d(r)).total.total;
  it('20,397,960원 → 천 원 버림 20,397,000 / 천 원 반올림 20,398,000', () => {
    expect(total({ unit: 1, position: 'cell' })).toBe(20_397_960);
    expect(total({ unit: 1000, position: 'cell' })).toBe(20_397_000); // 방법이 없으면 버림
    expect(total({ unit: 1000, position: 'cell', mode: 'floor' })).toBe(20_397_000);
    expect(total({ unit: 1000, position: 'cell', mode: 'round' })).toBe(20_398_000);
    expect(total({ unit: 1000, position: 'row', mode: 'round' })).toBe(20_398_000);
    // 월 1,699,830원 → 1,700,000 × 12
    expect(total({ unit: 1000, position: 'month', mode: 'round' })).toBe(20_400_000);
  });
  it('스키마: 버림·반올림만, 저장 후에도 유지', () => {
    const ok = datasetSchema.safeParse(d({ unit: 1000, position: 'row', mode: 'round' }));
    expect(ok.success && ok.data.projects[0]!.roundingOverride).toEqual({ unit: 1000, position: 'row', mode: 'round' });
    expect(datasetSchema.safeParse(d({ unit: 1000, position: 'row', mode: 'ceil' as 'round' })).success).toBe(false);
  });
  it('역산용 최대 정확값: 그 값은 needed 이하, 1만 더하면 초과 (방법 3가지)', () => {
    for (const mode of ['floor', 'round', 'ceil'] as const)
      for (const unit of [1, 10, 1000])
        for (const needed of [0, 999, 1000, 12_345_678]) {
          const raw = maxRawFor(needed, { unit, mode });
          expect(applyRounding(raw, { unit, mode })).toBeLessThanOrEqual(needed);
          expect(applyRounding(raw + 1n, { unit, mode })).toBeGreaterThan(needed);
        }
  });
});

describe('부록 예시 1: 천 원 · 구간 행별 절사', () => {
  const before = dataset({ persons: people, projects: [pj({ unit: 1000, position: 'row' })], assignments: [a('a1', 'A', '2026-07-16', '2026-12-31', 30), a('b1', 'B', '2026-07-16', '2026-12-31', 40), a('c1', 'C', '2026-08-01', '2026-12-31', 35)] });
  const after: Dataset = {
    ...before,
    assignments: [a('a1', 'A', '2026-07-16', '2026-09-30', 30), a('a2', 'A', '2026-10-01', '2026-12-31', 50), ...before.assignments.slice(1)],
  };
  it('행: 가상A 3,750 · 7,500 / 가상B 8,800 / 가상C 7,729 → 합계 27,779 (당초 24,779)', () => {
    const rows = computeRows(after, computeCostLines(after));
    expect(rows.map((r) => [r.assignmentId, r.start, r.end, r.months, r.amount])).toEqual([
      ['a1', '2026-07', '2026-09', 2.5, 3_750_000],
      ['a2', '2026-10', '2026-12', 3, 7_500_000],
      ['b1', '2026-07', '2026-12', 5.5, 8_800_000],
      ['c1', '2026-08', '2026-12', 5, 7_729_000],
    ]);
    expect(computeReport(after).total.total).toBe(27_779_000);
    expect(computeReport(before).total.total).toBe(24_779_000);
  });
});

describe('위치에 따라 금액이 달라지는 경우 (가상C를 같은 참여율 두 구간으로 나눔)', () => {
  const split = (unit: number, position: RoundingPosition) =>
    dataset({ persons: [people[2]!], projects: [pj({ unit, position })], assignments: [a('c1', 'C', '2026-08', '2026-09', 35), a('c2', 'C', '2026-10', '2026-12', 35)] });
  const total = (unit: number, position: RoundingPosition) => computeReport(split(unit, position)).total.total;
  it('천 원: 셀 7,729 / 행 3,091 + 4,637 = 7,728 / 월 1,545 × 5 = 7,725', () => {
    expect([total(1000, 'cell'), total(1000, 'row'), total(1000, 'month')]).toEqual([7_729_000, 7_728_000, 7_725_000]);
  });
  it('원: 셀 7,729,166 / 행 3,091,666 + 4,637,500 / 월 1,545,833 × 5', () => {
    expect([total(1, 'cell'), total(1, 'row'), total(1, 'month')]).toEqual([7_729_166, 7_729_166, 7_729_165]);
  });
  it('급여가 바뀌면 행이 나뉨 (같은 배정이라도 연봉이 다른 구간)', () => {
    const d = split(1000, 'row');
    d.persons[0] = person({ id: 'C', salaryHistory: [{ effectiveFrom: '2026-01', components: salary(53_000_000) }, { effectiveFrom: '2026-09', components: salary(60_000_000) }] });
    expect(computeRows(d, computeCostLines(d)).map((r) => [r.assignmentId, r.start, r.end])).toEqual([
      ['c1', '2026-08', '2026-08'],
      ['c1', '2026-09', '2026-09'],
      ['c2', '2026-10', '2026-12'],
    ]);
  });
});

describe('어느 위치든 합계 불변식 (무작위 데이터)', () => {
  const positions: RoundingPosition[] = ['month', 'row', 'cell'];
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('seed %i', (seed) => {
    const base = randomDataset(seed);
    for (const position of positions) {
      for (const unit of [1, 1000]) {
        const d = { ...base, projects: base.projects.map((p) => ({ ...p, roundingOverride: { unit, position } })) };
        const r = computeReport(d);
        expect(r.total.total).toBe(r.total.cash + r.total.inKind);
        const byPerson = r.persons.reduce((s, p) => s + p.total.total, 0);
        const byProject = r.projects.reduce((s, p) => s + p.total.total, 0);
        expect(byPerson).toBe(r.total.total);
        expect(byProject).toBe(r.total.total);
        expect(r.cells.reduce((s, c) => s + c.amount, 0)).toBe(r.total.total);
        // 절사는 정확값을 넘지 않음, 위치가 아래일수록 같거나 작음
        for (const c of r.cells) expect(BigInt(c.amount) * 120000n * 377580n <= c.raw).toBe(true);
      }
    }
    const t = (position: RoundingPosition) =>
      computeReport({ ...base, projects: base.projects.map((p) => ({ ...p, roundingOverride: { unit: 1000, position } })) }).total.total;
    expect(t('month')).toBeLessThanOrEqual(t('row'));
    expect(t('row')).toBeLessThanOrEqual(t('cell'));
  });

  it('과제 설정이 없으면 기존 결과 그대로 (셀별)', () => {
    const d = randomDataset(3);
    const asCell = { ...d, projects: d.projects.map((p) => ({ ...p, roundingOverride: { unit: 1000, position: 'cell' as const } })) };
    // random 데이터의 프리셋 중 천 원 절사인 과제만 비교
    const r0 = computeReport(d);
    const r1 = computeReport(asCell);
    for (const c of r0.cells.filter((x) => d.projects.find((p) => p.id === x.projectId)!.rulePresetId === 'default')) {
      expect(r1.cells.find((x) => x.projectId === c.projectId && x.personId === c.personId && x.projectYear === c.projectYear && x.fundSource === c.fundSource)!.amount).toBe(c.amount);
    }
  });
});

describe('스키마', () => {
  const d = () => dataset({ projects: [pj({ unit: 1000, position: 'row' })] });
  it('단위 1 · 1000, 위치 month · row · cell', () => {
    expect(datasetSchema.safeParse(d()).success).toBe(true);
    expect(datasetSchema.safeParse({ ...d(), projects: [{ ...d().projects[0], roundingOverride: { unit: 10, position: 'row' } }] }).success).toBe(false);
    expect(datasetSchema.safeParse({ ...d(), projects: [{ ...d().projects[0], roundingOverride: { unit: 1000, position: 'year' } }] }).success).toBe(false);
  });
});
