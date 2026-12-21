import { describe, expect, it } from 'vitest';
import type { Issue } from '../../src/domain/types';
import { validate } from '../../src/engine/validate';
import { computeReport } from '../../src/engine/report';
import { DEFAULT_PRESET } from '../../src/rules';
import { assignment, dataset, person, preset, project, salary } from './fixtures';

const stale = (issues: Issue[]) => issues.filter((i) => i.code === 'SALARY_STALE');
const rec = (effectiveFrom: string, base = 12_000_000) => ({ effectiveFrom, components: salary(base) });

describe('급여 갱신 누락 (SALARY_STALE, info)', () => {
  it('기본 프리셋 기준은 12개월', () => {
    expect(DEFAULT_PRESET.salaryStaleMonths).toBe(12);
  });

  it('적용 시작월보다 12개월 이상 지난 달부터, 이력당 1건 + 해당 기간', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryHistory: [rec('2026-01')] })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2027-06' })],
    });
    const issues = stale(validate(data));
    expect(issues).toMatchObject([
      { level: 'info', personId: 'p1', month: '2027-01', monthEnd: '2027-06', salaryFrom: '2026-01' },
    ]);
    expect(issues[0]!.message).toContain('2027-01~2027-06');
  });

  it('11개월째까지는 알림 없음', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryHistory: [rec('2026-01')] })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12' })],
    });
    expect(stale(validate(data))).toEqual([]);
  });

  it('이력이 여러 건이면 이력별로 따로 알림', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryHistory: [rec('2025-01'), rec('2026-06')] })],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2027-12' })],
    });
    expect(stale(validate(data)).map((i) => [i.salaryFrom, i.month, i.monthEnd])).toEqual([
      ['2025-01', '2026-01', '2026-05'],
      ['2026-06', '2027-06', '2027-12'],
    ]);
  });

  it('배정·과제가 여러 건이어도 사람별·이력별 1건', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryHistory: [rec('2026-01')] })],
      projects: [project({ id: 'a' }), project({ id: 'b' })],
      assignments: [
        assignment({ personId: 'p1', projectId: 'a', start: '2027-01', end: '2027-03', rate: 30 }),
        assignment({ personId: 'p1', projectId: 'b', start: '2027-02', end: '2027-08', rate: 30 }),
      ],
    });
    expect(stale(validate(data))).toMatchObject([{ month: '2027-01', monthEnd: '2027-08' }]);
  });

  it('기준 개월 수는 프리셋 값을 따르고, 여러 과제면 가장 엄격한 값', () => {
    const base = (presetA: string, presetB: string) =>
      dataset({
        persons: [person({ id: 'p1', salaryHistory: [rec('2026-01')] })],
        projects: [project({ id: 'a', rulePresetId: presetA }), project({ id: 'b', rulePresetId: presetB })],
        presets: [DEFAULT_PRESET, preset({ id: 'six', salaryStaleMonths: 6 }), preset({ id: 'long', salaryStaleMonths: 24 })],
        assignments: [
          assignment({ personId: 'p1', projectId: 'a', start: '2026-01', end: '2027-06', rate: 30 }),
          assignment({ personId: 'p1', projectId: 'b', start: '2027-03', end: '2027-03', rate: 30 }),
        ],
      });
    expect(stale(validate(base('six', 'six')))).toMatchObject([{ month: '2026-07', monthEnd: '2027-06' }]);
    // 과제 a는 24개월 기준(해당 없음), 과제 b(12개월)가 있는 2027-03만 해당
    expect(stale(validate(base('long', 'default')))).toMatchObject([{ month: '2027-03', monthEnd: '2027-03' }]);
  });

  it('계상되지 않는 달(휴직 등)은 판정하지 않음', () => {
    const data = dataset({
      persons: [
        person({ id: 'p1', salaryHistory: [rec('2026-01')], leaves: [{ start: '2027-01', end: '2027-12', type: '병가' }] }),
      ],
      projects: [project({ id: 'pj' })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-06', end: '2027-12' })],
    });
    expect(stale(validate(data))).toEqual([]);
  });

  it('계상액·isComplete·경고 수에 영향 없음', () => {
    const make = (months: number) =>
      dataset({
        persons: [person({ id: 'p1', salaryHistory: [rec('2026-01')] })],
        projects: [project({ id: 'pj', rulePresetId: 'p' })],
        presets: [preset({ id: 'p', salaryStaleMonths: months })],
        assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2027-12' })],
      });
    const off = computeReport(make(99));
    const on = computeReport(make(1));
    expect(stale(on.issues)).toHaveLength(1);
    expect(on.total).toEqual(off.total);
    expect(on.isComplete).toBe(off.isComplete);
    expect(on.warningCount).toBe(off.warningCount);
    expect(on.errorCount).toBe(off.errorCount);
    expect(on.infoCount).toBe(off.infoCount + 1);
  });
});
