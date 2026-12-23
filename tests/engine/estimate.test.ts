import { describe, expect, it } from 'vitest';
import type { Issue, SalaryRecord } from '../../src/domain/types';
import { personSchema } from '../../src/domain/schema';
import { estimateNotice, openSalaryRecord } from '../../src/engine/estimate';
import { annualTotal } from '../../src/engine/cost';
import { computeReport } from '../../src/engine/report';
import { validate } from '../../src/engine/validate';
import { DEFAULT_PRESET } from '../../src/rules';
import { assignment, dataset, person, preset, project, salary } from './fixtures';

/** 이전 버전이 만든 추정 이력 (4대보험 = 기본급 × 요율, 퇴직급여충당금 = 기본급 ÷ 12) */
const estimatedRecord = (base: number, effectiveFrom: string, rate: number): SalaryRecord => ({
  effectiveFrom,
  components: salary(base, { insuranceEmployer: Math.floor(base * rate), severanceReserve: Math.floor(base / 12) }),
  estimated: ['insuranceEmployer', 'severanceReserve'],
});
const estimatedIssues = (issues: Issue[]) => issues.filter((i) => i.code === 'ESTIMATED_INPUT');

describe('기본 프리셋 4대보험 기관부담 요율', () => {
  it('0.105', () => {
    expect(DEFAULT_PRESET.insuranceEmployerRate).toBe(0.105);
  });
});

describe('새 급여 이력은 추정하지 않음 (D51)', () => {
  it('연봉 = 기본급, 4대보험·퇴직급여충당금은 비움, 추정 표시 없음 → 월 단가 = 연봉 ÷ 12', () => {
    const r = openSalaryRecord(48_000_000, '2026-04');
    expect(r).toEqual({ effectiveFrom: '2026-04', components: salary(48_000_000), openStart: true });
    expect(annualTotal(r.components) / 12).toBe(4_000_000);
    expect(openSalaryRecord(1).effectiveFrom).toBe('2000-01');
  });

  it('이전 버전 추정값 안내: 남아 있는 항목만, 없으면 안내 없음', () => {
    const p = (estimated?: SalaryRecord['estimated']) => person({ id: 'p', salaryHistory: [{ effectiveFrom: '2026-01', components: salary(1), ...(estimated ? { estimated } : {}) }] });
    expect(estimateNotice(p(['insuranceEmployer']))).toBe('4대보험 추정값이 들어 있음 — 인력 상세에서 확인');
    expect(estimateNotice(p(['insuranceEmployer', 'severanceReserve']))).toBe('4대보험·퇴직급여충당금 추정값이 들어 있음 — 인력 상세에서 확인');
    expect(estimateNotice(p([]))).toBeUndefined();
    expect(estimateNotice(p())).toBeUndefined();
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
