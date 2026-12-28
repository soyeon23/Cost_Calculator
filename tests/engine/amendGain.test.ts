/** 연봉 인상 시 협약변경으로 확보 가능한 참여율 (D93, 참고값). 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { SalaryRecord } from '../../src/domain/types';
import { computeAmendGain } from '../../src/engine/amendGain';
import { assignment, dataset, external, person, project, salary } from './fixtures';

const pay = (...rows: [from: string, won: number][]): SalaryRecord[] => rows.map(([effectiveFrom, won]) => ({ effectiveFrom, components: salary(won) }));
const DATE = '2027-02-01';
/** 과제는 2026-01~2027-12, 참여율 30% */
const gain = (salaryHistory: SalaryRecord[], rates: (number | null)[] = [30], date = DATE) =>
  computeAmendGain(
    dataset({
      persons: [person({ id: 'C', name: '가상C', salaryHistory })],
      projects: rates.map((_, i) => project({ id: `p${i}`, name: `과제${i}` })),
      assignments: rates.map((rate, i) => assignment({ personId: 'C', projectId: `p${i}`, start: '2026-01', end: '2027-12', rate })),
      externalParticipations: [external({ personId: 'C', start: '2026-01', end: '2027-12', rate: 10 })],
    }),
    date,
  ).get('C');

describe('협약변경으로 확보 가능한 참여율', () => {
  it('6,000만 → 6,600만, 30% → 새 27.28%(올림), 확보 2.72%. 새 참여율의 금액이 협약 때보다 모자라지 않음', () => {
    expect(gain(pay(['2025-01', 60_000_000], ['2027-01', 66_000_000]))).toEqual({ bp: 272, projects: [{ projectId: 'p0', name: '과제0', fromBp: 3000, toBp: 2728 }] });
    expect(66_000_000 * 0.2728).toBeGreaterThanOrEqual(60_000_000 * 0.3);
    expect(66_000_000 * 0.2727).toBeLessThan(60_000_000 * 0.3);
  });
  it('과제마다 따로 올림한 뒤 더함. 미정·외부 과제는 뺌', () => {
    const g = gain(pay(['2025-01', 60_000_000], ['2027-01', 66_000_000]), [30, 20, null]);
    expect([g!.bp, g!.projects.map((x) => x.toBp)]).toEqual([272 + 181, [2728, 1819]]);
  });
  it('이력 없음(과제 시작 때 연봉을 모름)·같음·인하는 없음', () => {
    expect(gain([])).toBeUndefined();
    expect(gain(pay(['2027-01', 66_000_000]))).toBeUndefined();
    expect(gain(pay(['2025-01', 60_000_000]))).toBeUndefined();
    expect(gain(pay(['2025-01', 60_000_000], ['2027-01', 55_000_000]))).toBeUndefined();
  });
  it('인상 전이거나 과제가 진행 중이 아닌 기준일에는 없음', () => {
    const raise = pay(['2025-01', 60_000_000], ['2027-01', 66_000_000]);
    expect(gain(raise, [30], '2026-12-31')).toBeUndefined();
    expect(gain(raise, [30], '2028-01-01')).toBeUndefined();
  });
});
