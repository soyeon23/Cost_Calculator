/** A5: 계상 표기 방식 — ① 구간별 분리 / ② 최종 참여율 + 끝자리 조정 (D39, 부록 예시 2) */
import { describe, expect, it } from 'vitest';
import type { Assignment, Dataset, Project } from '../../src/domain/types';
import { datasetSchema } from '../../src/domain/schema';
import { parseBackupJson } from '../../src/io/backup';
import { computeReport } from '../../src/engine/report';
import { assignment, dataset, person, project, salary } from './fixtures';
import { randomDataset } from './random';

const pj = (extra: Partial<Project> = {}) =>
  project({
    id: 'pj',
    partialMonth: 'half',
    announceDate: '2026-03-02',
    periods: [{ year: 1, start: '2026-07-16', end: '2026-12-31' }],
    laborCostCapByYear: { 1: 1e12 },
    costMethod: 'finalRate',
    ...extra,
  });
const a = (id: string, personId: string, start: string, end: string, rate: number): Assignment =>
  assignment({ id, personId, projectId: 'pj', start, end, rate, fundSource: 'cashNewHire' });
const ex2 = (extra: Partial<Project> = {}): Dataset =>
  dataset({
    persons: [
      person({ id: 'A', name: '가상A', salaryByYear: { 2026: salary(60_000_000) } }),
      person({ id: 'B', name: '가상B', salaryByYear: { 2026: salary(48_000_000) } }),
      person({ id: 'C', name: '가상C', salaryByYear: { 2026: salary(54_000_000) } }),
    ],
    projects: [pj(extra)],
    assignments: [
      a('a1', 'A', '2026-07-16', '2026-09-30', 30),
      a('a2', 'A', '2026-10-01', '2026-12-31', 50),
      a('b1', 'B', '2026-07-16', '2026-09-30', 40),
      a('b2', 'B', '2026-10-01', '2026-12-31', 40),
      a('c1', 'C', '2026-07-16', '2026-09-30', 20),
      a('c2', 'C', '2026-10-01', '2026-12-31', 30),
    ],
  });
const cellOf = (r: ReturnType<typeof computeReport>, personId: string) => r.cells.find((c) => c.personId === personId)!;
const codes = (r: ReturnType<typeof computeReport>, code: string) => r.issues.filter((i) => i.code === code);

describe('부록 예시 2: 최종 참여율', () => {
  it('조정 전: 최종 참여율 40.91 · 40.00 · 25.45, 지급액 11,250 · 8,800 · 6,298, 합계 26,348', () => {
    const r = computeReport(ex2());
    expect(['A', 'B', 'C'].map((p) => cellOf(r, p).finalRate)).toEqual([
      { months: 5.5, weightedBp: 4091, finalBp: 4091, adjusted: false },
      { months: 5.5, weightedBp: 4000, finalBp: 4000, adjusted: false },
      { months: 5.5, weightedBp: 2545, finalBp: 2545, adjusted: false },
    ]);
    expect(['A', 'B', 'C'].map((p) => cellOf(r, p).amount)).toEqual([11_250_000, 8_800_000, 6_298_000]);
    expect(r.total.total).toBe(26_348_000);
    expect(codes(r, 'FINAL_RATE_MISMATCH')).toEqual([]);
  });

  it('끝자리 조정(목표 26,500, 가상B): 40.69% → 8,951, 합계 26,499, 불일치 경고는 가상B만', () => {
    const r = computeReport(ex2({ finalRateAdjust: { 1: { target: 26_500_000, personId: 'B' } } }));
    expect(cellOf(r, 'B').finalRate).toEqual({ months: 5.5, weightedBp: 4000, finalBp: 4069, adjusted: true });
    expect(cellOf(r, 'B').amount).toBe(8_951_000);
    expect(r.total.total).toBe(26_499_000);
    const w = codes(r, 'FINAL_RATE_MISMATCH');
    expect(w.map((i) => [i.level, i.personId, i.projectId, i.projectYear])).toEqual([['warning', 'B', 'pj', 1]]);
    expect(w[0]!.message).toContain('구간 참여율과 최종 참여율 불일치');
    expect(w[0]!.message).toContain('40.00%');
    expect(w[0]!.message).toContain('40.69%');
    expect(r.isComplete).toBe(true);
  });

  it('반올림 방법이 반올림이어도 끝자리 조정은 목표 이하 최대 (D47)', () => {
    const roundingOverride = { unit: 1000, position: 'cell', mode: 'round' } as const;
    const r = computeReport(ex2({ roundingOverride, finalRateAdjust: { 1: { target: 26_500_000, personId: 'B' } } }));
    const b = cellOf(r, 'B').finalRate!.finalBp;
    expect(r.total.total).toBeLessThanOrEqual(26_500_000);
    // 반영 연봉 22,000,000 × (참여율 + 0.01%)이면 목표 초과
    const others = r.total.total - cellOf(r, 'B').amount;
    expect(others + Math.round((22_000_000 * (b + 1)) / 10000 / 1000) * 1000).toBeGreaterThan(26_500_000);
  });

  it('월 100%·과제 수 점검은 구간별 실제 참여율 (가상B 40%)', () => {
    const r = computeReport(ex2({ finalRateAdjust: { 1: { target: 26_500_000, personId: 'B' } } }));
    // 금액 기준(D37): 7월은 반월 0.5라 40 × 0.5 = 20%, 8~12월 40%. 조정된 40.69%가 아님
    expect(r.personMonths.filter((m) => m.personId === 'B').map((m) => m.totalBp)).toEqual([2000, 4000, 4000, 4000, 4000, 4000]);
  });

  it('가상A는 예시 1의 구간 행별 합계(3,750 + 7,500)와 같은 11,250', () => {
    const seg = computeReport(ex2({ costMethod: undefined, roundingOverride: { unit: 1000, position: 'row' } }));
    expect(cellOf(seg, 'A').amount).toBe(11_250_000);
    expect(cellOf(computeReport(ex2()), 'A').amount).toBe(11_250_000);
  });

  it('구간별 분리(기본)에서는 끝자리 조정을 쓰지 않음', () => {
    const r = computeReport(ex2({ costMethod: undefined, finalRateAdjust: { 1: { target: 26_500_000, personId: 'B' } } }));
    expect(cellOf(r, 'B').finalRate).toBeUndefined();
    expect(codes(r, 'FINAL_RATE_MISMATCH')).toEqual([]);
  });
});

describe('끝자리 조정을 할 수 없을 때', () => {
  it('목표가 다른 인원 합계보다 작음 → 조정하지 않고 경고', () => {
    const r = computeReport(ex2({ finalRateAdjust: { 1: { target: 10_000_000, personId: 'B' } } }));
    expect(cellOf(r, 'B').amount).toBe(8_800_000);
    expect(codes(r, 'FINAL_RATE_ADJUST_FAILED').map((i) => [i.level, i.projectId, i.projectYear])).toEqual([['warning', 'pj', 1]]);
  });
  it('조정 인원이 그 연차에 계상액이 없음 → 경고', () => {
    const d = ex2({ finalRateAdjust: { 1: { target: 26_500_000, personId: 'B' } } });
    d.assignments = d.assignments.filter((x) => x.personId !== 'B');
    expect(codes(computeReport(d), 'FINAL_RATE_ADJUST_FAILED')).toHaveLength(1);
  });
  it('최종 참여율은 상한(100%)을 넘지 않음', () => {
    const r = computeReport(ex2({ finalRateAdjust: { 1: { target: 999_000_000, personId: 'B' } } }));
    expect(cellOf(r, 'B').finalRate!.finalBp).toBe(10000);
    expect(cellOf(r, 'B').amount).toBe(22_000_000);
  });
});

describe('두 방식의 관계', () => {
  it('셀 안 참여율이 하나면 최종 참여율 = 구간별 금액', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const base = randomDataset(seed);
      const flat = { ...base, assignments: base.assignments.map((x) => ({ ...x, rate: 30 })) };
      const seg = computeReport(flat);
      const fin = computeReport({ ...flat, projects: flat.projects.map((p) => ({ ...p, costMethod: 'finalRate' as const })) });
      expect(fin.cells.map((c) => c.amount)).toEqual(seg.cells.map((c) => c.amount));
    }
  });
  it('최종 참여율에서도 합계 불변식', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const base = randomDataset(seed);
      const r = computeReport({ ...base, projects: base.projects.map((p) => ({ ...p, costMethod: 'finalRate' as const })) });
      expect(r.total.total).toBe(r.total.cash + r.total.inKind);
      expect(r.persons.reduce((s, p) => s + p.total.total, 0)).toBe(r.total.total);
      expect(r.projects.reduce((s, p) => s + p.total.total, 0)).toBe(r.total.total);
    }
  });
});

describe('스키마·참조', () => {
  it('표기 방식과 끝자리 조정', () => {
    const d = ex2({ finalRateAdjust: { 1: { target: 26_500_000, personId: 'B' } } });
    expect(datasetSchema.safeParse(d).success).toBe(true);
    expect(datasetSchema.safeParse({ ...d, projects: [{ ...d.projects[0], costMethod: 'average' }] }).success).toBe(false);
    expect(datasetSchema.safeParse({ ...d, projects: [{ ...d.projects[0], finalRateAdjust: { 1: { target: -1, personId: 'B' } } }] }).success).toBe(false);
  });
  it('없는 인력을 조정 인원으로 쓰면 가져오기 실패', () => {
    const d = ex2({ finalRateAdjust: { 1: { target: 26_500_000, personId: 'ZZ' } } });
    const r = parseBackupJson(JSON.stringify(d));
    expect(r.ok).toBe(false);
  });
});
