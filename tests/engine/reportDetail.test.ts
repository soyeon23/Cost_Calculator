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
      { kind: 'project', id: 'pj', assignmentId: 'a1', role: 'member', rateBp: 3333, counted: true },
      { kind: 'project', id: 'free', assignmentId: 'a2', role: 'member', rateBp: 0, counted: false },
      { kind: 'external', id: 'x1', role: 'member', rateBp: 6667, counted: true },
    ]);
  });

  it('보고서에 포함, 월 오름차순', () => {
    const r = computeReport(data);
    expect(r.personMonths.map((x) => x.month)).toEqual(['2026-01', '2026-02', '2026-03']);
  });
});
