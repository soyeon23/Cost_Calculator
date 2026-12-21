import { describe, expect, it } from 'vitest';
import type { Dataset, Issue } from '../../src/domain/types';
import { computeCostLines, monthlyUnitPrice, rawToWonExact, salaryForMonth } from '../../src/engine/cost';
import { validate } from '../../src/engine/validate';
import { computeReport } from '../../src/engine/report';
import { assignment, dataset, external, person, preset, project, salary } from './fixtures';
import { DEFAULT_PRESET } from '../../src/rules';

const codes = (issues: Issue[], code: Issue['code']) => issues.filter((i) => i.code === code);
const months = (d: Dataset) => computeCostLines(d).map((l) => l.month);
const S = { 2026: salary(12_000_000), 2027: salary(12_000_000) };

describe('급여 이력 (salaryHistory)', () => {
  // 2026-01 연 12,000,000 → 2026-04 인상 연 24,000,000
  const p = person({
    id: 'p1',
    salaryHistory: [
      { effectiveFrom: '2026-04', components: salary(24_000_000) },
      { effectiveFrom: '2026-01', components: salary(12_000_000) },
    ],
  });

  it('각 월에는 그 월 이전(같은 달 포함)에 시작된 가장 최근 급여를 적용 (입력 순서 무관)', () => {
    expect(salaryForMonth(p, '2026-03')?.effectiveFrom).toBe('2026-01');
    expect(salaryForMonth(p, '2026-04')?.effectiveFrom).toBe('2026-04');
    expect(salaryForMonth(p, '2027-12')?.effectiveFrom).toBe('2026-04');
    expect(salaryForMonth(p, '2025-12')).toBeUndefined();
    expect(monthlyUnitPrice(p, '2026-03')).toBe(1_000_000);
    expect(monthlyUnitPrice(p, '2026-04')).toBe(2_000_000);
  });

  it('연중 인상 월부터 단가 전환', () => {
    const data = dataset({
      persons: [p],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-02', end: '2026-05', rate: 50 })],
    });
    const lines = computeCostLines(data);
    expect(lines.map((l) => [l.month, l.salaryFrom, rawToWonExact(l.raw)])).toEqual([
      ['2026-02', '2026-01', 500_000],
      ['2026-03', '2026-01', 500_000],
      ['2026-04', '2026-04', 1_000_000],
      ['2026-05', '2026-04', 1_000_000],
    ]);
  });

  it('적용할 급여가 없는 달은 NO_SALARY(배정당 1건)·계상 제외', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryHistory: [{ effectiveFrom: '2026-04', components: salary(12_000_000) }] })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-06' })],
    });
    expect(codes(validate(data), 'NO_SALARY')).toMatchObject([{ level: 'error', month: '2026-01' }]);
    expect(codes(validate(data), 'NO_SALARY')[0]!.message).toContain('3개월');
    expect(months(data)).toEqual(['2026-04', '2026-05', '2026-06']);
  });
});

describe('퇴사 (AFTER_RESIGN)', () => {
  const make = (end: string) =>
    dataset({
      persons: [person({ id: 'p1', resignDate: '2026-06-15', salaryByYear: S })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ id: 'a', personId: 'p1', projectId: 'pj', start: '2026-01', end })],
    });

  it('퇴사월까지는 계상, 오류 없음', () => {
    const data = make('2026-06');
    expect(codes(validate(data), 'AFTER_RESIGN')).toEqual([]);
    expect(months(data).at(-1)).toBe('2026-06');
  });

  it('퇴사월 다음 달부터는 오류·계상 제외', () => {
    const data = make('2026-09');
    expect(codes(validate(data), 'AFTER_RESIGN')).toMatchObject([
      { level: 'error', month: '2026-07', assignmentId: 'a', personId: 'p1' },
    ]);
    expect(codes(validate(data), 'AFTER_RESIGN')[0]!.message).toContain('3개월');
    expect(months(data).at(-1)).toBe('2026-06');
    expect(computeReport(data).isComplete).toBe(false);
  });

  it('퇴사 후 급여 없는 달은 NO_SALARY를 중복 보고하지 않음', () => {
    const data = dataset({
      persons: [person({ id: 'p1', resignDate: '2026-12-31', salaryByYear: { 2026: salary(12_000_000) } })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-10', end: '2027-03' })],
    });
    const issues = validate(data);
    expect(codes(issues, 'AFTER_RESIGN')).toHaveLength(1);
    expect(codes(issues, 'NO_SALARY')).toEqual([]);
  });
});

describe('휴직 (ON_LEAVE)', () => {
  const data = dataset({
    persons: [
      person({
        id: 'p1',
        salaryByYear: S,
        leaves: [
          { start: '2026-03', end: '2026-05', type: '육아휴직' },
          { start: '2026-10', end: '2026-10', type: '병가' },
        ],
      }),
    ],
    projects: [project({ id: 'pj' })],
    assignments: [assignment({ id: 'a', personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12' })],
  });

  it('휴직 기간과 겹치는 배정은 휴직별로 오류', () => {
    const issues = codes(validate(data), 'ON_LEAVE');
    expect(issues).toMatchObject([
      { level: 'error', month: '2026-03', assignmentId: 'a' },
      { level: 'error', month: '2026-10', assignmentId: 'a' },
    ]);
    expect(issues[0]!.message).toContain('육아휴직');
    expect(issues[0]!.message).toContain('3개월');
  });

  it('휴직 달은 계상에서 제외', () => {
    expect(months(data)).toEqual(['2026-01', '2026-02', '2026-06', '2026-07', '2026-08', '2026-09', '2026-11', '2026-12']);
  });

  it('휴직과 겹치지 않으면 오류 없음', () => {
    const ok = { ...data, assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-06', end: '2026-09' })] };
    expect(codes(validate(ok), 'ON_LEAVE')).toEqual([]);
  });
});

describe('외부 참여 과제', () => {
  const base = (externals: Parameters<typeof external>[0][], rate = 60) =>
    dataset({
      persons: [person({ id: 'p1', salaryByYear: S })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', rate })],
      externalParticipations: externals.map(external),
    });

  it('참여율 합계에 포함 (60 + 40 = 100 통과, 60 + 41 오류)', () => {
    expect(codes(validate(base([{ personId: 'p1', rate: 40 }])), 'RATE_OVER')).toEqual([]);
    const over = codes(validate(base([{ personId: 'p1', rate: 41 }])), 'RATE_OVER');
    expect(over).toHaveLength(12);
    expect(over[0]!.message).toContain('외부');
  });

  it('금액은 계산하지 않음', () => {
    const data = base([{ personId: 'p1', rate: 40 }]);
    expect(computeReport(data).total.total).toBe(computeReport(base([])).total.total);
  });

  it('동시수행 과제 수에 포함 (내부 1 + 외부 5 = 6 → 경고)', () => {
    const ext = Array.from({ length: 5 }, () => ({ personId: 'p1', rate: 5 }));
    expect(codes(validate(base(ext, 10)), 'CONCURRENT_OVER')).toHaveLength(12);
    expect(codes(validate(base(ext.slice(0, 4), 10)), 'CONCURRENT_OVER')).toEqual([]);
  });

  it('책임자 과제 수에 포함 (외부 책임 4건 → 경고)', () => {
    const ext = Array.from({ length: 4 }, () => ({ personId: 'p1', rate: 5, role: 'PI' as const }));
    expect(codes(validate(base(ext, 10)), 'PI_OVER')).toHaveLength(12);
  });

  it('외부 과제만 있는 달은 기본 프리셋 적용', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: S })],
      projects: [project({ id: 'pj', rulePresetId: 'loose' })],
      presets: [DEFAULT_PRESET, preset({ id: 'loose', maxTotalRate: 200 })],
      externalParticipations: [
        external({ personId: 'p1', rate: 60 }),
        external({ personId: 'p1', rate: 50 }),
      ],
    });
    expect(codes(validate(data), 'RATE_OVER')).toHaveLength(12);
  });
});

describe('3책5공 산입 여부 (countsTowardLimit)', () => {
  const make = (counts: boolean, role: 'PI' | 'member' = 'member') =>
    dataset({
      persons: [person({ id: 'p1', salaryByYear: S })],
      projects: Array.from({ length: 6 }, (_, i) =>
        project({ id: `pj${i}`, countsTowardLimit: i === 0 ? counts : true, projectType: i === 0 ? 'voucher' : 'rnd' }),
      ),
      assignments: Array.from({ length: 6 }, (_, i) =>
        assignment({ personId: 'p1', projectId: `pj${i}`, rate: i === 0 ? 50 : 10, role: i < 4 ? role : 'member' }),
      ),
    });

  it('미산입 과제는 동시수행 과제 수에서 제외', () => {
    expect(codes(validate(make(true)), 'CONCURRENT_OVER')).toHaveLength(12);
    expect(codes(validate(make(false)), 'CONCURRENT_OVER')).toEqual([]);
  });

  it('미산입 과제는 책임자 과제 수에서 제외', () => {
    expect(codes(validate(make(true, 'PI')), 'PI_OVER')).toHaveLength(12);
    expect(codes(validate(make(false, 'PI')), 'PI_OVER')).toEqual([]);
  });

  it('미산입 과제도 참여율 합계에는 포함', () => {
    // 50 + 10 × 5 = 100 → 통과, 미산입 과제 51%면 101% → 오류
    expect(codes(validate(make(false)), 'RATE_OVER')).toEqual([]);
    const d = make(false);
    d.assignments[0]!.rate = 51;
    expect(codes(validate(d), 'RATE_OVER')).toHaveLength(12);
  });
});

describe('참여율 0% 배정 (ZERO_RATE)', () => {
  const make = (zeroCount: number, role: 'PI' | 'member' = 'member') =>
    dataset({
      persons: [person({ id: 'p1', salaryByYear: S })],
      projects: Array.from({ length: 6 }, (_, i) => project({ id: `pj${i}` })),
      assignments: Array.from({ length: 6 }, (_, i) =>
        assignment({ id: `a${i}`, personId: 'p1', projectId: `pj${i}`, rate: i < zeroCount ? 0 : 10, role: i < 4 ? role : 'member' }),
      ),
    });

  it('배정마다 info, isComplete·경고 수에 영향 없음', () => {
    const r = computeReport(make(1));
    expect(codes(r.issues, 'ZERO_RATE')).toMatchObject([{ level: 'info', assignmentId: 'a0' }]);
    expect(r.isComplete).toBe(true);
    expect(r.warningCount).toBe(0);
  });

  it('동시수행·책임자 과제 수에서 제외', () => {
    expect(codes(validate(make(0)), 'CONCURRENT_OVER')).toHaveLength(12);
    expect(codes(validate(make(1)), 'CONCURRENT_OVER')).toEqual([]);
    expect(codes(validate(make(0, 'PI')), 'PI_OVER')).toHaveLength(12);
    expect(codes(validate(make(1, 'PI')), 'PI_OVER')).toEqual([]);
  });

  it('계상액은 0원', () => {
    const r = computeReport(make(1));
    expect(r.cells.filter((c) => c.projectId === 'pj0').every((c) => c.amount === 0)).toBe(true);
    expect(r.projects.find((p) => p.projectId === 'pj0')!.total.total).toBe(0);
  });

  it('외부 과제 0%도 info, 과제 수 제외', () => {
    const d = make(0);
    d.assignments.pop(); // 내부 5개
    d.externalParticipations = [external({ id: 'x0', personId: 'p1', rate: 0 })];
    const issues = validate(d);
    expect(codes(issues, 'ZERO_RATE')).toMatchObject([{ level: 'info', externalId: 'x0' }]);
    expect(codes(issues, 'CONCURRENT_OVER')).toEqual([]);
  });
});
