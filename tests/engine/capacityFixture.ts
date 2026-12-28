/**
 * docs/fix-batch-2.md 부록 테스트 예시 (가상). 가상 과제 2027-01-01~2027-06-30, 한 달 방식, 원 단위 · 월별 절사,
 * 3책5공 산입, 공고일 2026-12-01, 중소기업.
 * - 가상A 월 5,000,000: 다른 과제 100% (전 기간) → 여유 0%
 * - 가상B 월 4,000,000: 1~3월 80%(30% 과제가 3월에 끝남), 4월부터 50%
 * - 가상C 월 3,000,000: 12% 과제 5개 = 60%, 동시수행 이미 5개 → 3책5공
 * - 가상D 월 3,600,000: 80% → 여유 20% (원문은 70% + 최대 참여율 20%. 사람별 상한을 없애 같은 금액이 되게 바꿈, D84)
 * - 가상E 월 3,000,000: 2027-04-01 입사, 배정 없음 → 현금-신규채용
 */
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { assignment, dataset, person, project, salary } from './fixtures';

const monthly = (won: number) => [{ effectiveFrom: '2020-01', components: salary(won * 12) }];

export function appendixData(): Dataset {
  const long = { periods: [{ year: 1, start: '2026-01', end: '2027-12' }] };
  return dataset({
    persons: [
      person({ id: 'A', name: '가상A', position: '책임연구원', salaryHistory: monthly(5_000_000) }),
      person({ id: 'B', name: '가상B', position: '선임연구원', salaryHistory: monthly(4_000_000) }),
      person({ id: 'C', name: '가상C', position: '선임연구원', salaryHistory: monthly(3_000_000) }),
      person({ id: 'D', name: '가상D', position: '연구원', salaryHistory: monthly(3_600_000) }),
      person({ id: 'E', name: '가상E', position: '연구원', hireDate: '2027-04-01', salaryHistory: monthly(3_000_000) }),
    ],
    projects: [
      project({ id: 'PA', ...long }),
      project({ id: 'PB1', periods: [{ year: 1, start: '2026-04', end: '2027-03' }] }),
      project({ id: 'PB2', ...long }),
      ...[1, 2, 3, 4, 5].map((n) => project({ id: `PC${n}`, ...long })),
      project({ id: 'PD', ...long }),
    ],
    assignments: [
      assignment({ id: 'aA', personId: 'A', projectId: 'PA', start: '2026-01', end: '2027-12', rate: 100 }),
      assignment({ id: 'aB1', personId: 'B', projectId: 'PB1', start: '2026-04', end: '2027-03', rate: 30 }),
      assignment({ id: 'aB2', personId: 'B', projectId: 'PB2', start: '2026-01', end: '2027-12', rate: 50 }),
      ...[1, 2, 3, 4, 5].map((n) => assignment({ id: `aC${n}`, personId: 'C', projectId: `PC${n}`, start: '2026-01', end: '2027-12', rate: 12 })),
      assignment({ id: 'aD', personId: 'D', projectId: 'PD', start: '2026-01', end: '2027-12', rate: 80 }),
    ],
  });
}

export function appendixScenario(extra: Partial<CapacityScenario> = {}): CapacityScenario {
  return {
    id: 'cs-appendix',
    name: '2027 신규 가상 과제(검토)',
    start: '2027-01-01',
    end: '2027-06-30',
    countsTowardLimit: true,
    rulePresetId: 'default',
    announceDate: '2026-12-01',
    partialMonth: 'full',
    roundingOverride: { unit: 1, position: 'month' },
    savedAt: '2026-12-22T10:00',
    ...extra,
  };
}
