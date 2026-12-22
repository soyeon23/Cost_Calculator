import { describe, expect, it } from 'vitest';
import type { Assignment, Dataset, Person, Project, RulePreset } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { computeCostLines } from '../../src/engine/cost';
import { monthRange } from '../../src/domain/yearMonth';
import type { CostSummary } from '../../src/engine/aggregate';
import { assignment, dataset, person, preset, project, salary } from './fixtures';
import { randomDataset } from './random';

describe('반올림 단위 — 인원 × 연차 × 현금/현물 셀에서 1회', () => {
  it('합계는 반올림된 현금 + 현물 (따로 반올림하지 않음)', () => {
    // 각 1,999원 → 천 원 절사 시 현금 1,000 / 현물 1,000. 합계를 따로 절사했다면 3,000원
    const data = dataset({
      persons: [
        person({ id: 'e', salaryByYear: { 2026: salary(23_988) } }),
        person({ id: 'n', salaryByYear: { 2026: salary(23_988) } }),
      ],
      projects: [project({ id: 'pj' })],
      assignments: [
        assignment({ personId: 'e', projectId: 'pj', start: '2026-01', end: '2026-01' }),
        assignment({ personId: 'n', projectId: 'pj', start: '2026-01', end: '2026-01', fundSource: 'cashNewHire' }),
      ],
    });
    const r = computeReport(data);
    expect(r.projects[0]!.total).toEqual({ cash: 1_000, inKind: 1_000, total: 2_000 });
    expect(r.total).toEqual({ cash: 1_000, inKind: 1_000, total: 2_000 });
  });

  it('같은 셀에 속한 배정 여러 건은 합친 뒤 1회만 반올림', () => {
    // 월 1,250,250원 × 12개월 = 15,003,000원. 배정별(6개월씩) 절사였다면 7,501,000 × 2 = 15,002,000원
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(30_006_000) } })],
      projects: [project({ id: 'pj' })],
      assignments: [
        assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-06', rate: 50 }),
        assignment({ personId: 'p1', projectId: 'pj', start: '2026-07', end: '2026-12', rate: 50 }),
      ],
    });
    const r = computeReport(data);
    expect(r.cells).toHaveLength(1);
    expect(r.projects[0]!.total.total).toBe(15_003_000);
  });

  it('연차가 다르면 별도 셀로 각각 반올림', () => {
    // 월 1,000,100원 × 6개월 = 6,000,600원 → 연차별 절사 6,000,000원 × 2
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(12_001_200) } })],
      projects: [
        project({
          id: 'pj',
          periods: [
            { year: 1, start: '2026-01', end: '2026-06' },
            { year: 2, start: '2026-07', end: '2026-12' },
          ],
        }),
      ],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12' })],
    });
    const p = computeReport(data).projects[0]!;
    expect(p.byYear.map((y) => y.total.total)).toEqual([6_000_000, 6_000_000]);
    expect(p.total.total).toBe(12_000_000);
  });

  it('현금·현물은 같은 인원·연차라도 별도 셀', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(23_988) } })],
      projects: [project({ id: 'pj' })],
      assignments: [
        assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-01', rate: 50, fundSource: 'cashMinistry' }),
        assignment({ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-01', rate: 50, fundSource: 'inKind' }),
      ],
    });
    // 각 999.5원 → 절사 0원
    const r = computeReport(data);
    expect(r.cells).toHaveLength(2);
    expect(r.total).toEqual({ cash: 0, inKind: 0, total: 0 });
  });
});

const add = (a: CostSummary, b: CostSummary): CostSummary => ({
  cash: a.cash + b.cash,
  inKind: a.inKind + b.inKind,
  total: a.total + b.total,
});
const sum = (xs: CostSummary[]) => xs.reduce(add, { cash: 0, inKind: 0, total: 0 });

describe('합계 불변식 (무작위 데이터 200건)', () => {
  const seeds = Array.from({ length: 200 }, (_, i) => i + 1);

  it.each(seeds)('seed %i', (seed) => {
    const data = randomDataset(seed);
    const r = computeReport(data);
    const units = new Map(data.projects.map((p) => [p.id, data.presets.find((x) => x.id === p.rulePresetId)!.rounding.unit]));

    const summaries: CostSummary[] = [r.total];
    for (const p of r.projects) {
      summaries.push(p.total, ...p.byPerson.map((x) => x.total));
      // 과제 합계 = 인원별 금액의 합 = 연차별 금액의 합
      expect(sum(p.byPerson.map((x) => x.total))).toEqual(p.total);
      expect(sum(p.byYear.map((y) => y.total))).toEqual(p.total);
      for (const y of p.byYear) {
        summaries.push(y.total, ...y.byPerson.map((x) => x.total));
        expect(sum(y.byPerson.map((x) => x.total))).toEqual(y.total);
      }
    }
    for (const person of r.persons) {
      summaries.push(person.total, ...person.byProject.map((x) => x.total));
      expect(sum(person.byProject.map((x) => x.total))).toEqual(person.total);
    }
    // 전체 합계 = 과제 합계의 합 = 인원 합계의 합
    expect(sum(r.projects.map((p) => p.total))).toEqual(r.total);
    expect(sum(r.persons.map((p) => p.total))).toEqual(r.total);

    // 모든 합계: 합계 = 현금 + 현물
    for (const s of summaries) expect(s.total).toBe(s.cash + s.inKind);

    // 셀 금액은 과제 프리셋의 반올림 단위의 배수
    for (const c of r.cells) expect(c.amount % units.get(c.projectId)!).toBe(0);
  });
});

describe('미완성 상태 (isComplete)', () => {
  const base = (start: string) =>
    dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(12_000_000) } })],
      projects: [project({ id: 'pj', periods: [{ year: 1, start: '2026-03', end: '2026-12' }] })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj', start, end: '2026-12' })],
    });

  it('오류가 없으면 완성', () => {
    const r = computeReport(base('2026-03'));
    expect(r).toMatchObject({ isComplete: true, errorCount: 0, warningCount: 0 });
    expect(r.total.total).toBe(10_000_000);
  });

  it('오류가 1건이라도 있으면 미완성 + 오류 개수, 금액은 계상 가능한 달만', () => {
    const r = computeReport(base('2026-01')); // 과제 기간 밖 2개월
    expect(r.isComplete).toBe(false);
    expect(r.errorCount).toBe(1);
    expect(r.errorCount).toBe(r.issues.filter((i) => i.level === 'error').length);
    expect(r.total.total).toBe(10_000_000);
  });

  it('오류 개수는 모든 오류를 센다', () => {
    const data = base('2026-01');
    data.persons[0]!.hireDate = '2026-02-10'; // BEFORE_HIRE 추가
    data.persons[0]!.resignDate = '2026-11-30'; // AFTER_RESIGN 추가 (OUT_OF_PERIOD는 유지)
    const r = computeReport(data);
    expect(r.isComplete).toBe(false);
    expect(r.errorCount).toBe(3);
  });

  it('경고만 있으면 완성 (경고 개수는 별도 반환)', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(12_000_000) } })],
      projects: Array.from({ length: 6 }, (_, i) => project({ id: `pj${i}` })),
      assignments: Array.from({ length: 6 }, (_, i) => assignment({ personId: 'p1', projectId: `pj${i}`, rate: 10 })),
    });
    const r = computeReport(data);
    expect(r.isComplete).toBe(true);
    expect(r.errorCount).toBe(0);
    expect(r.warningCount).toBe(12); // CONCURRENT_OVER × 12개월
  });
});

describe('info 수준 (CAP_NOT_SET)', () => {
  it('info는 isComplete·경고 수에 영향 없이 infoCount로만 집계', () => {
    const data = dataset({
      persons: [person({ id: 'p1', salaryByYear: { 2026: salary(12_000_000) } })],
      // 공고일을 넣어 공고일 미입력 안내(ANNOUNCE_DATE_MISSING)와 섞이지 않게 함
      projects: [project({ id: 'pj', announceDate: '2025-12-01', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] })],
      assignments: [assignment({ personId: 'p1', projectId: 'pj' })],
    });
    const r = computeReport(data);
    expect(r).toMatchObject({ isComplete: true, errorCount: 0, warningCount: 0, infoCount: 1 });
    expect(r.issues.map((i) => i.code)).toEqual(['CAP_NOT_SET']);
  });
});

describe('계상 달 + 제외 달 = 배정 전체 달 (무작위 데이터 200건)', () => {
  it.each(Array.from({ length: 200 }, (_, i) => i + 1))('seed %i', (seed) => {
    const data = randomDataset(seed);
    const r = computeReport(data);
    const lines = computeCostLines(data);
    for (const a of data.assignments) {
      const counted = lines.filter((l) => l.assignmentId === a.id).map((l) => l.month);
      const excluded = r.excluded.filter((e) => e.assignmentId === a.id).map((e) => e.month);
      expect([...counted, ...excluded].sort()).toEqual(monthRange(a.start, a.end));
    }
  });
});
