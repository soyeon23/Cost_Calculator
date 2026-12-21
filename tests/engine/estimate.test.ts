import { describe, expect, it } from 'vitest';
import type { Issue, SalaryRecord } from '../../src/domain/types';
import { personSchema } from '../../src/domain/schema';
import { applyEstimates, estimateInsurance, estimateSeverance, estimatedRecord, grossPay } from '../../src/engine/estimate';
import { annualTotal } from '../../src/engine/cost';
import { computeReport } from '../../src/engine/report';
import { validate } from '../../src/engine/validate';
import { DEFAULT_PRESET } from '../../src/rules';
import { assignment, dataset, person, preset, project, salary } from './fixtures';

const estimatedIssues = (issues: Issue[]) => issues.filter((i) => i.code === 'ESTIMATED_INPUT');

describe('기본 프리셋 4대보험 기관부담 요율', () => {
  it('0.105', () => {
    expect(DEFAULT_PRESET.insuranceEmployerRate).toBe(0.105);
  });
});

describe('추정 계산 (빠른 추가용)', () => {
  const c = salary(40_000_000, { allowances: 2_000_000, bonus: 6_000_000 });

  it('기준 금액 = 기본급 + 수당 + 상여 (포함 체크와 무관)', () => {
    expect(grossPay(c)).toBe(48_000_000);
    expect(grossPay({ ...c, include: { ...c.include, bonus: false } })).toBe(48_000_000);
  });

  it('4대보험 = 기준 금액 × 요율 (원 미만 절사)', () => {
    expect(estimateInsurance(c, 0.105)).toBe(5_040_000);
    // 33,333,333 × 0.105 = 3,499,999.965 → 3,499,999
    expect(estimateInsurance(salary(33_333_333), 0.105)).toBe(3_499_999);
    // 부동소수 오차 없음: 10 × 0.105 = 1.05 → 1 (1.0499999... 아님)
    expect(estimateInsurance(salary(10), 0.105)).toBe(1);
    expect(estimateInsurance(salary(100), 0.105)).toBe(10);
  });

  it('퇴직급여충당금 = 기준 금액 ÷ 12 (원 미만 절사)', () => {
    expect(estimateSeverance(c)).toBe(4_000_000);
    expect(estimateSeverance(salary(50_000_005))).toBe(4_166_667);
  });

  it('빠른 추가 급여 이력: 두 항목 추정, 포함 체크 모두 켬', () => {
    const r = estimatedRecord(36_000_000, '2026-04', 0.105);
    expect(r).toEqual({
      effectiveFrom: '2026-04',
      components: {
        baseSalary: 36_000_000,
        allowances: 0,
        bonus: 0,
        insuranceEmployer: 3_780_000,
        severanceReserve: 3_000_000,
        include: { allowances: true, bonus: true, insuranceEmployer: true, severanceReserve: true },
      },
      estimated: ['insuranceEmployer', 'severanceReserve'],
    });
    expect(annualTotal(r.components)).toBe(42_780_000);
  });

  it('applyEstimates: 추정 표시가 남은 항목만 다시 계산', () => {
    const r: SalaryRecord = {
      effectiveFrom: '2026-01',
      components: salary(48_000_000, { insuranceEmployer: 1, severanceReserve: 2 }),
      estimated: ['severanceReserve'],
    };
    const out = applyEstimates(r, 0.105);
    expect(out.components.severanceReserve).toBe(4_000_000);
    expect(out.components.insuranceEmployer).toBe(1);
    expect(r.components.severanceReserve).toBe(2); // 원본 불변
    const none: SalaryRecord = { effectiveFrom: '2026-01', components: salary(1) };
    expect(applyEstimates(none, 0.105)).toEqual(none);
  });
});

describe('추정 표시 스키마', () => {
  it('estimated·hireDateEstimated는 선택 항목', () => {
    const base = person({ id: 'p1', salaryByYear: { 2026: salary(1) } });
    expect(personSchema.safeParse(base).success).toBe(true);
    const flagged = {
      ...base,
      hireDateEstimated: true,
      salaryHistory: [{ ...base.salaryHistory[0]!, estimated: ['insuranceEmployer'] }],
    };
    expect(personSchema.safeParse(flagged).success).toBe(true);
  });

  it('알 수 없는 추정 항목·중복은 거부', () => {
    const base = person({ id: 'p1', salaryByYear: { 2026: salary(1) } });
    const bad = (estimated: unknown) => ({ ...base, salaryHistory: [{ ...base.salaryHistory[0]!, estimated }] });
    expect(personSchema.safeParse(bad(['baseSalary'])).success).toBe(false);
    expect(personSchema.safeParse(bad(['bonus'])).success).toBe(false);
    expect(personSchema.safeParse(bad(['severanceReserve', 'severanceReserve'])).success).toBe(false);
  });
});

describe('ESTIMATED_INPUT (info, 사람별 1건)', () => {
  const p = (over: Parameters<typeof person>[0]) => person(over);

  it('입사일 기본값 + 추정 급여 항목을 한 건으로 알림', () => {
    const data = dataset({
      persons: [
        p({
          id: 'p1',
          name: '가나',
          hireDateEstimated: true,
          salaryHistory: [estimatedRecord(36_000_000, '2026-01', 0.105), { ...estimatedRecord(40_000_000, '2027-01', 0.105) }],
        }),
      ],
    });
    const issues = estimatedIssues(validate(data));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ level: 'info', personId: 'p1' });
    expect(issues[0]!.message).toContain('입사일');
    expect(issues[0]!.message).toContain('4대보험');
    expect(issues[0]!.message).toContain('퇴직급여충당금');
    expect(issues[0]!.message).toContain('2026-01');
    expect(issues[0]!.message).toContain('2027-01');
  });

  it('입사일만 / 급여 추정만', () => {
    const onlyHire = dataset({ persons: [p({ id: 'p1', hireDateEstimated: true, salaryByYear: { 2026: salary(1) } })] });
    expect(estimatedIssues(validate(onlyHire))[0]!.message).not.toContain('4대보험');
    const onlySalary = dataset({
      persons: [p({ id: 'p1', salaryHistory: [{ ...estimatedRecord(1_200_000, '2026-01', 0.1), estimated: ['severanceReserve'] }] })],
    });
    const m = estimatedIssues(validate(onlySalary))[0]!.message;
    expect(m).not.toContain('입사일');
    expect(m).not.toContain('4대보험');
    expect(m).toContain('퇴직급여충당금');
  });

  it('추정 표시가 없거나 빈 목록이면 알림 없음', () => {
    const data = dataset({
      persons: [
        p({ id: 'p1', salaryByYear: { 2026: salary(1) } }),
        p({ id: 'p2', hireDateEstimated: false, salaryHistory: [{ ...estimatedRecord(1, '2026-01', 0.1), estimated: [] }] }),
      ],
    });
    expect(estimatedIssues(validate(data))).toEqual([]);
  });

  it('계상액은 추정값 그대로 반영, isComplete·경고 수에는 영향 없음', () => {
    const make = (flag: boolean) =>
      dataset({
        persons: [
          p({
            id: 'p1',
            hireDateEstimated: flag,
            salaryHistory: [{ ...estimatedRecord(36_000_000, '2026-01', 0.105), ...(flag ? {} : { estimated: undefined }) }],
          }),
        ],
        projects: [project({ id: 'pj', rulePresetId: 'x' })],
        presets: [preset({ id: 'x', rounding: { unit: 1, mode: 'floor' } })],
        assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 100 })],
      });
    const on = computeReport(make(true));
    const off = computeReport(make(false));
    expect(on.total.total).toBe(42_780_000);
    expect(on.total).toEqual(off.total);
    expect(on.isComplete).toBe(off.isComplete);
    expect(on.warningCount).toBe(off.warningCount);
    expect(on.infoCount).toBe(off.infoCount + 1);
  });
});
