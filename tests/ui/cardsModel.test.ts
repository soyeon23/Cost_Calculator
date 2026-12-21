import { describe, expect, it } from 'vitest';
import { computeReport } from '../../src/engine/report';
import { createSampleDataset } from '../../src/sample/sampleData';
import { exceedGroups, fmtRange, initials, monthRanges, rateSummary, statusLabel } from '../../src/ui/cards/model';
import { dataset, person, project, salary } from '../engine/fixtures';

describe('monthRanges / fmtRange', () => {
  it('연속 달을 구간으로 묶음 (연도 경계 포함)', () => {
    expect(monthRanges(['2027-02', '2026-12', '2027-01', '2027-04'])).toEqual([
      { start: '2026-12', end: '2027-02', months: ['2026-12', '2027-01', '2027-02'] },
      { start: '2027-04', end: '2027-04', months: ['2027-04'] },
    ]);
    expect(monthRanges([])).toEqual([]);
  });
  it('표기: 같은 해 / 한 달 / 해 넘김', () => {
    expect(fmtRange({ start: '2027-01', end: '2027-03' })).toBe('2027-01~03');
    expect(fmtRange({ start: '2027-01', end: '2027-01' })).toBe('2027-01');
    expect(fmtRange({ start: '2026-11', end: '2027-02' })).toBe('2026-11~2027-02');
  });
});

describe('rateSummary / statusLabel: 월 최대 참여율 기준, 사실만 표시', () => {
  const base = (rates: [string, string, number][]) =>
    dataset({
      persons: [person({ id: 'p', name: '가', salaryByYear: { 2026: salary(36_000_000) } })],
      projects: [
        project({ id: 'a', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] }),
        project({ id: 'b', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] }),
      ],
      assignments: rates.map(([projectId, start, rate], i) => ({ id: `x${i}`, personId: 'p', projectId, role: 'member' as const, start, end: '2026-12', rate })),
    });

  it('전 기간 같으면 "합계 N%"', () => {
    const d = base([['a', '2026-01', 80]]);
    const s = rateSummary(d, computeReport(d), 'p');
    expect(s).toMatchObject({ maxBp: 8000, varies: false, limitBp: 10000, maxProjects: 1, projectLimit: 5 });
    expect(statusLabel(s)).toEqual({ text: '합계 80%', over: false });
  });

  it('달마다 다르면 최대값과 기간', () => {
    const d = base([['a', '2026-01', 60], ['b', '2026-10', 40]]);
    const s = rateSummary(d, computeReport(d), 'p');
    expect(statusLabel(s).text).toBe('최대 100% (2026-10~12)');
    expect(s.maxItems.map((i) => i.rateBp)).toEqual([6000, 4000]);
  });

  it('상한 초과는 엔진 RATE_OVER 달 기준', () => {
    const d = base([['a', '2026-01', 60], ['b', '2026-11', 50]]);
    const r = computeReport(d);
    const s = rateSummary(d, r, 'p');
    expect(s.overRanges.map(fmtRange)).toEqual(['2026-11~12']);
    expect(statusLabel(s)).toEqual({ text: '상한 초과 110% (2026-11~12)', over: true });
    const g = exceedGroups(d, r, 'p');
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ start: '2026-11', end: '2026-12', totalBp: 11000 });
    expect(g[0]!.items.map((x) => [x.project?.id, x.assignment?.id, x.item.rateBp])).toEqual([
      ['a', 'x0', 6000],
      ['b', 'x1', 5000],
    ]);
  });

  it('예시 데이터 이예시: 110% (2027-01~03), 외부 과제 포함 구성', () => {
    const d = createSampleDataset();
    const r = computeReport(d);
    const lee = d.persons.find((p) => p.name === '이예시')!;
    expect(statusLabel(rateSummary(d, r, lee.id)).text).toBe('상한 초과 110% (2027-01~03)');
    expect(exceedGroups(d, r, lee.id).map(fmtRange)).toEqual(['2027-01~03']);
  });

  it('배정 없음', () => {
    const d = base([]);
    expect(statusLabel(rateSummary(d, computeReport(d), 'p'))).toEqual({ text: '참여 없음', over: false });
  });
});

describe('initials', () => {
  it('한글 이름은 뒤 두 글자', () => {
    expect(initials('김가상')).toBe('가상');
    expect(initials('Kim Lee')).toBe('KI');
    expect(initials('')).toBe('?');
  });
});
