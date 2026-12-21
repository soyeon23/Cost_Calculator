import { describe, expect, it } from 'vitest';
import type { Assignment, Dataset, Issue } from '../../src/domain/types';
import { computeCostLines } from '../../src/engine/cost';
import { validate } from '../../src/engine/validate';
import { DEFAULT_PRESET } from '../../src/rules';
import { assignment, dataset, person, preset, project, salary } from './fixtures';

const S = { 2026: salary(36_000_000), 2027: salary(36_000_000) };
const projects = (n: number, rulePresetId = 'default') =>
  Array.from({ length: n }, (_, i) => project({ id: `pj${i + 1}`, rulePresetId }));

function withRates(rates: number[], extra: Partial<Dataset> = {}): Dataset {
  return dataset({
    persons: [person({ id: 'p1', salaryByYear: S })],
    projects: projects(rates.length),
    assignments: rates.map((rate, i) =>
      assignment({ personId: 'p1', projectId: `pj${i + 1}`, start: '2026-01', end: '2026-12', rate }),
    ),
    ...extra,
  });
}

const codes = (issues: Issue[], code: Issue['code']) => issues.filter((i) => i.code === code);

describe('참여율 합계 (RATE_OVER)', () => {
  it('정확히 100%는 통과', () => {
    expect(codes(validate(withRates([60, 40])), 'RATE_OVER')).toEqual([]);
  });

  it('101%는 월마다 오류', () => {
    const over = codes(validate(withRates([60, 41])), 'RATE_OVER');
    expect(over).toHaveLength(12);
    expect(over.every((i) => i.level === 'error' && i.personId === 'p1')).toBe(true);
    expect(over[0]!.month).toBe('2026-01');
  });

  it('소수 참여율도 부동소수 오차 없이 판정 (33.33 + 33.33 + 33.34 = 100)', () => {
    expect(codes(validate(withRates([33.33, 33.33, 33.34])), 'RATE_OVER')).toEqual([]);
    expect(codes(validate(withRates([33.33, 33.33, 33.35])), 'RATE_OVER')).toHaveLength(12);
    expect(codes(validate(withRates([0.1, 0.2, 99.7])), 'RATE_OVER')).toEqual([]);
  });

  it('겹치는 달에만 오류', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: S })],
      projects: projects(2),
      assignments: [
        assignment({ personId: 'p1', projectId: 'pj1', start: '2026-01', end: '2026-06', rate: 70 }),
        assignment({ personId: 'p1', projectId: 'pj2', start: '2026-06', end: '2026-12', rate: 40 }),
      ],
    });
    expect(codes(validate(data), 'RATE_OVER').map((i) => i.month)).toEqual(['2026-06']);
  });

  it('상한은 프리셋 값을 따르며, 여러 과제면 가장 엄격한 값 적용', () => {
    const loose = preset({ id: 'loose', maxTotalRate: 110 });
    const looseData = withRates([60, 41], {
      projects: projects(2, 'loose'),
      presets: [DEFAULT_PRESET, loose],
    });
    expect(codes(validate(looseData), 'RATE_OVER')).toEqual([]);

    const mixed = withRates([60, 41], {
      projects: [project({ id: 'pj1', rulePresetId: 'loose' }), project({ id: 'pj2' })],
      presets: [DEFAULT_PRESET, loose],
    });
    expect(codes(validate(mixed), 'RATE_OVER')).toHaveLength(12);
  });
});

describe('동시수행 과제 수 (CONCURRENT_OVER) / 책임자 과제 수 (PI_OVER)', () => {
  it('5개는 통과, 6개는 경고', () => {
    expect(codes(validate(withRates([10, 10, 10, 10, 10])), 'CONCURRENT_OVER')).toEqual([]);
    const over = codes(validate(withRates([10, 10, 10, 10, 10, 10])), 'CONCURRENT_OVER');
    expect(over).toHaveLength(12);
    expect(over[0]!.level).toBe('warning');
  });

  it('책임자 3개는 통과, 4개는 경고', () => {
    const asPI = (n: number): Dataset => {
      const d = withRates(Array<number>(n).fill(10));
      return { ...d, assignments: d.assignments.map((a): Assignment => ({ ...a, role: 'PI' })) };
    };
    expect(codes(validate(asPI(3)), 'PI_OVER')).toEqual([]);
    const over = codes(validate(asPI(4)), 'PI_OVER');
    expect(over).toHaveLength(12);
    expect(over[0]!.level).toBe('warning');
  });
});

describe('과제 기간 밖 배정 (OUT_OF_PERIOD)', () => {
  const pj = project({
    id: 'pj',
    periods: [
      { year: 1, start: '2026-03', end: '2026-12' },
      { year: 2, start: '2027-01', end: '2027-12' },
    ],
  });
  const make = (start: string, end: string) =>
    dataset({
      persons: [person({ id: 'p1', salaryByYear: S })],
      projects: [pj],
      assignments: [assignment({ id: 'a', personId: 'p1', projectId: 'pj', start, end, rate: 50 })],
    });

  it('과제 시작 전 달이 포함되면 오류, 밖의 달은 계상에서 제외', () => {
    const data = make('2026-01', '2026-12');
    const [issue, ...rest] = codes(validate(data), 'OUT_OF_PERIOD');
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ level: 'error', month: '2026-01', assignmentId: 'a', projectId: 'pj' });
    expect(computeCostLines(data).map((l) => l.month)[0]).toBe('2026-03');
    expect(computeCostLines(data)).toHaveLength(10);
  });

  it('과제 종료 후 달이 포함되면 오류', () => {
    expect(codes(validate(make('2027-06', '2028-01')), 'OUT_OF_PERIOD')[0]?.month).toBe('2028-01');
  });

  it('연차 경계를 넘더라도 과제 기간 안이면 통과', () => {
    expect(codes(validate(make('2026-03', '2027-12')), 'OUT_OF_PERIOD')).toEqual([]);
  });

  it('연차 사이 공백 기간도 기간 밖으로 판정', () => {
    const gap = project({
      id: 'pj',
      periods: [
        { year: 1, start: '2026-01', end: '2026-06' },
        { year: 2, start: '2026-09', end: '2027-06' },
      ],
    });
    const data = { ...make('2026-05', '2026-10'), projects: [gap] };
    expect(codes(validate(data), 'OUT_OF_PERIOD')[0]?.month).toBe('2026-07');
  });
});

describe('입사 전 배정 (BEFORE_HIRE)', () => {
  const make = (start: string) =>
    dataset({
      persons: [person({ id: 'p1', hireDate: '2026-03-15', salaryByYear: S })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start, end: '2026-12' })],
    });

  it('입사월 이전 시작은 오류, 입사 전 달은 계상에서 제외', () => {
    const data = make('2026-02');
    expect(codes(validate(data), 'BEFORE_HIRE')).toMatchObject([{ level: 'error', month: '2026-02' }]);
    expect(computeCostLines(data)[0]!.month).toBe('2026-03');
  });

  it('월 중 입사라도 입사월부터 시작은 통과 (v1 월 단위)', () => {
    expect(codes(validate(make('2026-03')), 'BEFORE_HIRE')).toEqual([]);
  });
});

describe('급여 미입력 (NO_SALARY)', () => {
  it('첫 급여 적용 시작월 이전 달은 오류, 그 달은 계상 제외', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryHistory: [{ effectiveFrom: '2026-12', components: salary(12_000_000) }] })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-10', end: '2027-02' })],
    });
    expect(codes(validate(data), 'NO_SALARY')).toMatchObject([{ level: 'error', month: '2026-10' }]);
    expect(computeCostLines(data).map((l) => l.month)).toEqual(['2026-12', '2027-01', '2027-02']);
  });

  it('다음 이력이 없으면 마지막 급여가 계속 적용 (연도가 바뀌어도 오류 아님)', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(12_000_000) } })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-11', end: '2027-02' })],
    });
    expect(codes(validate(data), 'NO_SALARY')).toEqual([]);
    expect(computeCostLines(data).map((l) => l.salaryFrom)).toEqual(['2026-01', '2026-01', '2026-01', '2026-01']);
  });
});

describe('인건비 한도 (CAP_OVER) / 현금 비율 (CASH_RATIO)', () => {
  const base = (cap?: number, cashRatioMin?: number) =>
    dataset({
      persons: [
        person({ id: 'e', hireType: 'existing', salaryByYear: { 2026: salary(12_000_000) } }),
        person({ id: 'n', hireType: 'new', salaryByYear: { 2026: salary(12_000_000) } }),
      ],
      projects: [project({ id: 'pj', laborCostCap: cap, cashRatioMin })],
      assignments: [
        assignment({ personId: 'e', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 75 }),
        assignment({ personId: 'n', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 25 }),
      ],
    });
  // 합계 12,000,000 (현물 9,000,000 / 현금 3,000,000 → 현금 25%)

  it('한도와 같으면 통과, 초과하면 경고', () => {
    expect(codes(validate(base(12_000_000)), 'CAP_OVER')).toEqual([]);
    expect(codes(validate(base(11_999_999)), 'CAP_OVER')).toMatchObject([{ level: 'warning', projectId: 'pj' }]);
  });

  it('현금 비율이 최소와 같으면 통과, 미달이면 경고', () => {
    expect(codes(validate(base(undefined, 25)), 'CASH_RATIO')).toEqual([]);
    expect(codes(validate(base(undefined, 25.01)), 'CASH_RATIO')).toMatchObject([{ level: 'warning' }]);
  });
});

describe('연차별 인건비 한도 (CAP_OVER, 기본)', () => {
  // 월 1,000,000원(연 12,000,000원, 참여율 100%). 1차년도 6개월, 2차년도 6개월
  const make = (caps: Record<number, number>, total?: number) =>
    dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(12_000_000) } })],
      projects: [
        project({
          id: 'pj',
          periods: [
            { year: 1, start: '2026-01', end: '2026-06' },
            { year: 2, start: '2026-07', end: '2026-12' },
          ],
          laborCostCapByYear: caps,
          laborCostCap: total,
        }),
      ],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12' })],
    });

  it('연차별로 판정하고, 초과한 연차만 경고', () => {
    const issues = codes(validate(make({ 1: 5_999_999, 2: 6_000_000 })), 'CAP_OVER');
    expect(issues).toMatchObject([{ level: 'warning', projectId: 'pj', projectYear: 1 }]);
  });

  it('한도가 없는 연차는 검증하지 않음', () => {
    expect(codes(validate(make({ 2: 6_000_000 })), 'CAP_OVER')).toEqual([]);
  });

  it('연차 한도 안이어도 전체 기간 한도(선택)를 넘으면 경고', () => {
    const issues = codes(validate(make({ 1: 6_000_000, 2: 6_000_000 }, 11_999_999)), 'CAP_OVER');
    expect(issues).toHaveLength(1);
    expect(issues[0]!.projectYear).toBeUndefined();
  });

  it('계상표와 같은 금액(반올림된 금액)으로 판정', () => {
    // 월 2,500,500원 → 1개월 셀 절사 2,500,000원. 한도 2,500,000원은 통과
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(30_006_000) } })],
      projects: [project({ id: 'pj', laborCostCapByYear: { 1: 2_500_000 } })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-01' })],
    });
    expect(codes(validate(data), 'CAP_OVER')).toEqual([]);
  });
});

describe('정상 데이터', () => {
  it('위반이 없으면 오류·경고 없음 (info만 가능)', () => {
    expect(validate(withRates([50, 50])).filter((i) => i.level !== 'info')).toEqual([]);
  });
});

describe('연차 한도 미입력 (CAP_NOT_SET, info)', () => {
  const make = (caps?: Record<number, number>) =>
    dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(12_000_000) } })],
      projects: [
        project({
          id: 'pj',
          periods: [
            { year: 1, start: '2026-01', end: '2026-06' },
            { year: 2, start: '2026-07', end: '2026-12' },
          ],
          laborCostCapByYear: caps,
        }),
      ],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12' })],
    });

  it('한도가 비어 있는 연차마다 info', () => {
    expect(codes(validate(make({ 1: 6_000_000 })), 'CAP_NOT_SET')).toMatchObject([
      { level: 'info', projectId: 'pj', projectYear: 2 },
    ]);
    expect(codes(validate(make()), 'CAP_NOT_SET').map((i) => i.projectYear)).toEqual([1, 2]);
  });

  it('모든 연차에 한도가 있으면 없음', () => {
    expect(codes(validate(make({ 1: 6_000_000, 2: 6_000_000 })), 'CAP_NOT_SET')).toEqual([]);
  });

  it('배정이 없는 과제도 알림 (입력 누락 안내)', () => {
    const data = { ...make(), assignments: [] };
    expect(codes(validate(data), 'CAP_NOT_SET')).toHaveLength(2);
  });
});
