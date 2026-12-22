import { describe, expect, it } from 'vitest';
import {
  annualTotal,
  applyRounding,
  computeCostLines,
  monthlyUnitPrice,
  FINE_SCALE,
  RAW_DENOMINATOR,
  rawToWonExact,
  resolveFundType,
} from '../../src/engine/cost';
import { computeReport } from '../../src/engine/report';
import type { Dataset } from '../../src/domain/types';

const projectsOf = (d: Dataset) => computeReport(d).projects;
import { assignment, dataset, person, project, salary } from './fixtures';

const won = (raw: bigint) => rawToWonExact(raw);

describe('연도 경계를 넘는 배정 — 연도별 단가 전환', () => {
  const p = person({
    id: 'p1',
    salaryByYear: { 2026: salary(36_000_000), 2027: salary(48_000_000) },
  });
  const a = assignment({ personId: 'p1', projectId: 'pj', start: '2026-11', end: '2027-02', rate: 50 });

  it('월별 계상액이 그 달에 적용되는 급여(연도별 1월 시작)로 계산된다', () => {
    const data = dataset({ persons: [p], projects: [project({ id: 'pj' })], assignments: [a] });
    const lines = computeCostLines(data);
    expect(lines.map((l) => [l.month, l.salaryFrom, won(l.raw)])).toEqual([
      ['2026-11', '2026-01', 1_500_000],
      ['2026-12', '2026-01', 1_500_000],
      ['2027-01', '2027-01', 2_000_000],
      ['2027-02', '2027-01', 2_000_000],
    ]);
  });

  it('과제 연차가 달력 연도와 같으면 연차별로 나뉘어 집계된다', () => {
    const pj = project({
      id: 'pj',
      periods: [
        { year: 1, start: '2026-01', end: '2026-12' },
        { year: 2, start: '2027-01', end: '2027-12' },
      ],
    });
    const [report] = projectsOf(dataset({ persons: [p], projects: [pj], assignments: [a] }));
    expect(report!.byYear.map((y) => [y.projectYear, y.total.total])).toEqual([
      [1, 3_000_000],
      [2, 4_000_000],
    ]);
    expect(report!.total.total).toBe(7_000_000);
  });

  it('과제 연차가 연도 경계에 걸쳐도 연차 안에서 단가가 전환된다', () => {
    const pj = project({ id: 'pj', periods: [{ year: 1, start: '2026-07', end: '2027-06' }] });
    const data = dataset({ persons: [p], projects: [pj], assignments: [a] });
    const lines = computeCostLines(data);
    expect(new Set(lines.map((l) => l.projectYear))).toEqual(new Set([1]));
    expect(new Set(lines.map((l) => l.salaryFrom))).toEqual(new Set(['2026-01', '2027-01']));
    const [report] = projectsOf(data);
    expect(report!.byYear).toHaveLength(1);
    expect(report!.byYear[0]!.total.total).toBe(7_000_000);
  });
});

describe('포함 체크 해제 항목이 단가에서 빠짐', () => {
  const full = salary(36_000_000, {
    allowances: 1_200_000,
    bonus: 2_400_000,
    insuranceEmployer: 3_600_000,
    severanceReserve: 4_800_000,
  });

  it('모두 체크 시 전 항목 합산', () => {
    expect(annualTotal(full)).toBe(48_000_000);
  });

  it('상여·퇴직급여충당금 해제 시 해당 금액 제외', () => {
    const s = { ...full, include: { ...full.include, bonus: false, severanceReserve: false } };
    expect(annualTotal(s)).toBe(40_800_000);
    expect(monthlyUnitPrice(person({ id: 'x', salaryByYear: { 2026: s } }), '2026-05')).toBe(3_400_000);
  });

  it('모두 해제 시 기본급만 남음', () => {
    const s = {
      ...full,
      include: { allowances: false, bonus: false, insuranceEmployer: false, severanceReserve: false },
    };
    expect(annualTotal(s)).toBe(36_000_000);
  });

  it('해제 항목이 월 계상액에도 반영된다', () => {
    const s = { ...full, include: { ...full.include, insuranceEmployer: false } };
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: s } })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-01', rate: 100 })],
    });
    expect(won(computeCostLines(data)[0]!.raw)).toBe((48_000_000 - 3_600_000) / 12);
  });
});

describe('반올림 — 집계 후 1회만 적용', () => {
  it('월별로 절사했다면 생겼을 누적 오차가 없다', () => {
    // 월 단가 2,500,500원 → 월별 천 원 절사 시 2,500,000 × 12 = 30,000,000 (6,000원 손실)
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(30_006_000) } })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 100 })],
    });
    const lines = computeCostLines(data);
    const perMonthRounded = lines.reduce((s, l) => s + applyRounding(l.raw, { unit: 1000, mode: 'floor' }), 0);
    expect(perMonthRounded).toBe(30_000_000);

    const [report] = projectsOf(data);
    expect(report!.total.total).toBe(30_006_000);
  });

  it('월 계상액의 소수(원 미만)를 정확히 누적한다', () => {
    // 35,000,001 × 7% ÷ 12 = 204,166.6725원/월 → 12개월 2,450,000.07원
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(35_000_001) } })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 7 })],
    });
    const lines = computeCostLines(data);
    const raw = lines.reduce((s, l) => s + l.raw, 0n);
    expect(raw).toBe(35_000_001n * 700n * 12n * FINE_SCALE); // 한 달 = 계상 비율 FINE_SCALE (D37)
    expect(applyRounding(raw, { unit: 1, mode: 'floor' })).toBe(2_450_000);
    expect(applyRounding(raw, { unit: 1, mode: 'ceil' })).toBe(2_450_001);
    expect(applyRounding(raw, { unit: 1000, mode: 'floor' })).toBe(2_450_000);
  });

  it('반올림 규칙(단위·방식)은 프리셋 값을 따른다', () => {
    const raw = (won: number) => BigInt(won) * RAW_DENOMINATOR;
    expect(applyRounding(raw(1_234_567), { unit: 1000, mode: 'floor' })).toBe(1_234_000);
    expect(applyRounding(raw(1_234_567), { unit: 1000, mode: 'ceil' })).toBe(1_235_000);
    expect(applyRounding(raw(1_234_567), { unit: 1000, mode: 'round' })).toBe(1_235_000);
    expect(applyRounding(raw(1_234_499), { unit: 1000, mode: 'round' })).toBe(1_234_000);
    expect(applyRounding(raw(1_234_500), { unit: 1000, mode: 'round' })).toBe(1_235_000);
    expect(applyRounding(raw(1_234_567), { unit: 10, mode: 'floor' })).toBe(1_234_560);
    expect(applyRounding(raw(1_000_000), { unit: 1000, mode: 'ceil' })).toBe(1_000_000);
    expect(applyRounding(0n, { unit: 1000, mode: 'ceil' })).toBe(0);
  });

  it('과제 프리셋의 반올림 규칙이 집계에 적용된다', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(30_006_000) } })],
      projects: [project({ id: 'pj', rulePresetId: 'won' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-01', rate: 100 })],
      presets: [
        {
          id: 'won',
          label: '원 단위',
          maxTotalRate: 100,
          maxConcurrentProjects: 5,
          maxPIProjects: 3,
          rounding: { unit: 1, mode: 'floor' },
          salaryStaleMonths: 12,
          insuranceEmployerRate: 0.105,
        },
      ],
    });
    expect(projectsOf(data)[0]!.total.total).toBe(2_500_500);
  });
});

describe('현금/현물 구분', () => {
  it('배정의 재원으로 현금/현물 결정 (현금 재원 3가지는 모두 현금)', () => {
    const a = assignment({ personId: 'e', projectId: 'pj' });
    expect(resolveFundType(a)).toBe('inKind');
    expect(resolveFundType({ ...a, fundSource: 'cashNewHire' })).toBe('cash');
    expect(resolveFundType({ ...a, fundSource: 'cashSpecialist' })).toBe('cash');
    expect(resolveFundType({ ...a, fundSource: 'cashMinistry' })).toBe('cash');
  });

  it('집계에서 현금·현물이 분리된다', () => {
    const data = dataset({
      persons: [
        person({ id: 'e', salaryByYear: { 2026: salary(12_000_000) } }),
        person({ id: 'n', salaryByYear: { 2026: salary(24_000_000) } }),
      ],
      projects: [project({ id: 'pj' })],
      assignments: [
        assignment({ personId: 'e', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 50 }),
        assignment({ personId: 'n', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 100, fundSource: 'cashNewHire' }),
      ],
    });
    const [report] = projectsOf(data);
    expect(report!.total).toEqual({ cash: 24_000_000, inKind: 6_000_000, total: 30_000_000 });
    expect(report!.byPerson.find((x) => x.personId === 'e')!.total.inKind).toBe(6_000_000);
  });
});
