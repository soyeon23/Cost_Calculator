import { describe, expect, it } from 'vitest';
import { computeExcludedMonths, computeCostLines } from '../../src/engine/cost';
import { computePersonMonthRates } from '../../src/engine/validate';
import { computeReport } from '../../src/engine/report';
import { monthRange } from '../../src/domain/yearMonth';
import { assignment, dataset, external, person, project, salary } from './fixtures';

describe('계상 제외 달 (excluded)', () => {
  // 입사 2026-03, 퇴사 2026-10, 휴직 2026-06, 급여 2026-04부터, 과제 기간 2026-02~12
  const data = dataset({
    persons: [
      person({
        id: 'p1',
        hireDate: '2026-03-02',
        resignDate: '2026-10-31',
        leaves: [{ start: '2026-06', end: '2026-06', type: '병가' }],
        salaryHistory: [{ effectiveFrom: '2026-04', components: salary(12_000_000) }],
      }),
    ],
    projects: [project({ id: 'pj', periods: [{ year: 1, start: '2026-02', end: '2026-12' }] })],
    assignments: [assignment({ id: 'a', personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12' })],
  });

  it('달마다 사유 1개 (입사 전 > 퇴사 후 > 휴직 > 과제 기간 밖 > 급여 없음 순)', () => {
    expect(computeExcludedMonths(data).map((e) => [e.month, e.reason, e.projectYear])).toEqual([
      ['2026-01', 'BEFORE_HIRE', undefined],
      ['2026-02', 'BEFORE_HIRE', 1],
      ['2026-03', 'NO_SALARY', 1],
      ['2026-06', 'ON_LEAVE', 1],
      ['2026-11', 'AFTER_RESIGN', 1],
      ['2026-12', 'AFTER_RESIGN', 1],
    ]);
  });

  it('계상된 달 + 제외된 달 = 배정 전체 달', () => {
    const counted = computeCostLines(data).map((l) => l.month);
    const excluded = computeExcludedMonths(data).map((e) => e.month);
    expect([...counted, ...excluded].sort()).toEqual(monthRange('2026-01', '2026-12'));
  });

  it('보고서에 포함', () => {
    const r = computeReport(data);
    expect(r.excluded).toHaveLength(6);
    expect(r.excluded[0]).toMatchObject({ assignmentId: 'a', personId: 'p1', projectId: 'pj' });
  });
});

describe('계상 제외 사유가 겹칠 때 순서 (D31 확정: 입사 전 → 퇴사 후 → 휴직 → 과제 기간 밖 → 급여 없음)', () => {
  // 대상 달 2026-06 한 달짜리 배정. 각 조건은 2026-06을 그 사유에 해당하게 만든다.
  const ORDER = ['BEFORE_HIRE', 'AFTER_RESIGN', 'ON_LEAVE', 'OUT_OF_PERIOD', 'NO_SALARY'] as const;
  type Reason = (typeof ORDER)[number];

  function caseData(reasons: readonly Reason[]) {
    const has = (r: Reason) => reasons.includes(r);
    const p = person({
      id: 'p',
      // 입사 전과 퇴사 후가 함께면 입사 2026-07, 퇴사 2026-05 (현실에 없지만 엔진 순서 확인용)
      hireDate: has('BEFORE_HIRE') ? '2026-07-01' : '2020-01-01',
      ...(has('AFTER_RESIGN') ? { resignDate: '2026-05-31' } : {}),
      leaves: has('ON_LEAVE') ? [{ start: '2026-05', end: '2026-07', type: '육아휴직' as const }] : [],
      salaryHistory: [{ effectiveFrom: has('NO_SALARY') ? '2026-07' : '2020-01', components: salary(12_000_000) }],
    });
    const pj = project({
      id: 'pj',
      periods: [has('OUT_OF_PERIOD') ? { year: 1, start: '2026-07', end: '2026-12' } : { year: 1, start: '2026-01', end: '2026-12' }],
    });
    return dataset({
      persons: [p],
      projects: [pj],
      assignments: [assignment({ id: 'a', personId: 'p', projectId: 'pj', start: '2026-06', end: '2026-06' })],
    });
  }

  // 사유 2개 이상인 모든 조합 (5개 중 2~5개 = 26가지)
  const combos: Reason[][] = [];
  for (let mask = 1; mask < 1 << ORDER.length; mask++) {
    const set = ORDER.filter((_, i) => mask & (1 << i));
    if (set.length >= 2) combos.push(set);
  }

  it('조합 수', () => {
    expect(combos).toHaveLength(26);
  });

  it.each(combos.map((c) => [c.join(' + '), c, c[0]] as const))('%s → %s 중 앞선 사유', (_label, reasons, expected) => {
    const data = caseData(reasons);
    const ex = computeExcludedMonths(data);
    expect(ex.map((e) => [e.month, e.reason])).toEqual([['2026-06', expected]]);
    // 계상되지 않음, 보고서도 같은 사유
    expect(computeCostLines(data)).toEqual([]);
    expect(computeReport(data).excluded.map((e) => e.reason)).toEqual([expected]);
  });

  it('사유 하나씩만 있을 때도 그 사유 (조건 설정 확인)', () => {
    for (const r of ORDER) {
      expect(computeExcludedMonths(caseData([r])).map((e) => e.reason)).toEqual([r]);
    }
  });
});

describe('인력·월별 참여율 합계 (personMonths)', () => {
  const data = dataset({
    persons: [person({ id: 'p1', salaryByYear: { 2026: salary(12_000_000) } })],
    projects: [project({ id: 'pj' }), project({ id: 'free', countsTowardLimit: false })],
    assignments: [
      assignment({ id: 'a1', personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-02', rate: 33.33 }),
      assignment({ id: 'a2', personId: 'p1', projectId: 'free', start: '2026-02', end: '2026-02', rate: 0 }),
    ],
    externalParticipations: [external({ id: 'x1', personId: 'p1', start: '2026-02', end: '2026-03', rate: 66.67 })],
  });
  const rates = computePersonMonthRates(data);
  const at = (m: string) => rates.find((r) => r.personId === 'p1' && r.month === m)!;

  it('외부 과제 포함 합계 (basis point 정수)', () => {
    expect(at('2026-01').totalBp).toBe(3333);
    expect(at('2026-02').totalBp).toBe(10000);
    expect(at('2026-03').totalBp).toBe(6667);
  });

  it('항목별 내역: 내부·외부 구분, 과제 수 산입 여부', () => {
    expect(at('2026-02').items).toEqual([
      { kind: 'project', id: 'pj', assignmentId: 'a1', role: 'member', rateBp: 3333, fraction: 1, counted: true },
      { kind: 'project', id: 'free', assignmentId: 'a2', role: 'member', rateBp: 0, fraction: 1, counted: false },
      { kind: 'external', id: 'x1', role: 'member', rateBp: 6667, fraction: 1, counted: true },
    ]);
  });

  it('보고서에 포함, 월 오름차순', () => {
    const r = computeReport(data);
    expect(r.personMonths.map((x) => x.month)).toEqual(['2026-01', '2026-02', '2026-03']);
  });
});
