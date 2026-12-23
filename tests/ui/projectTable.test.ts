/** 과제별 표 (C10) + 연구수당 계상 한도 (B3) */
import { describe, expect, it } from 'vitest';
import { datasetSchema } from '../../src/domain/schema';
import { computeReport, missingInputs } from '../../src/engine/report';
import { parseBackupJson } from '../../src/io/backup';
import { DEFAULT_PRESET } from '../../src/rules';
import { agreedDetail, agreedText, projectTable, projectYears } from '../../src/ui/cards/projectTable';
import { createSampleDataset } from '../../src/sample/sampleData';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const d = dataset({
  persons: [person({ id: 'a', salaryByYear: { 2026: salary(60_000_000), 2027: salary(60_000_000) } })],
  projects: [
    project({
      id: 'p1',
      name: '가상 과제',
      periods: [
        { year: 1, start: '2026-01', end: '2026-12' },
        { year: 2, start: '2027-01', end: '2027-12' },
      ],
      laborCostCapByYear: { 1: 20_000_000, 2: 40_000_000 },
    }),
    project({ id: 'p2', name: '시작 전 과제', periods: [{ year: 1, start: '2027-04', end: '2028-03' }] }),
    project({ id: 'p3', name: '기간 없음', periods: [] }),
  ],
  assignments: [
    assignment({ id: 'x', personId: 'a', projectId: 'p1', start: '2026-01', end: '2027-12', rate: 50, fundSource: 'cashNewHire' }),
    assignment({ id: 'y', personId: 'a', projectId: 'p2', start: '2027-04', end: '2028-03', rate: 10 }),
  ],
});
const r = computeReport(d);

describe('연차별 값', () => {
  it('계상액 = 엔진 셀 합, 한도 대비 %, 연구수당 한도 = 계상액 × 20% (절사)', () => {
    expect(projectYears(d, r, d.projects[0]!)).toEqual([
      { year: 1, start: '2026-01', end: '2026-12', amount: 30_000_000, cash: 30_000_000, inKind: 0, cap: 20_000_000, capPct: 150, overCap: true, allowance: 6_000_000 },
      { year: 2, start: '2027-01', end: '2027-12', amount: 30_000_000, cash: 30_000_000, inKind: 0, cap: 40_000_000, capPct: 75, overCap: false, allowance: 6_000_000 },
    ]);
    const sum = projectYears(d, r, d.projects[0]!).reduce((s, y) => s + y.amount, 0);
    expect(sum).toBe(r.projects.find((p) => p.projectId === 'p1')!.total.total);
  });
  it('재원별 협약 인건비: 합계 안이어도 넘은 재원을 표시, 한쪽만 넣으면 그 재원만', () => {
    const at = (agreed: { cash?: number; inKind?: number }) => projectYears(d, r, { ...d.projects[0]!, laborCostCapByYear: {}, laborCostAgreedByYear: { 1: agreed } })[0]!;
    const over = at({ cash: 20_000_000, inKind: 40_000_000 });
    expect(over).toMatchObject({ cap: 60_000_000, capPct: 50, overCap: true, overText: '현금 초과' });
    expect(agreedText(over)).toBe('60,000,000');
    expect(agreedDetail(over)).toBe('현금 30,000,000 / 협약 20,000,000\n현물 0 / 협약 40,000,000');
    const only = at({ cash: 30_000_000 });
    expect([only.overCap, only.cap, only.overText, agreedText(only)]).toEqual([false, undefined, undefined, '현금 30,000,000']);
    expect(agreedText(at({}))).toBeUndefined();
  });
  it('연차별 미입력: 연봉 미입력 인원 수(0% 배정 제외)·참여율 미정 건수 (A4)', () => {
    const base = (rate: number | null, personId: string, id: string) => assignment({ id, personId, projectId: 'p1', start: '2027-01', end: '2027-12', rate });
    const d2 = dataset({
      ...d,
      persons: [...d.persons, person({ id: 'n1', salaryHistory: [] }), person({ id: 'n2', salaryHistory: [] })],
      assignments: [...d.assignments, base(20, 'n1', 'q1'), base(0, 'n2', 'q2'), base(null, 'a', 'q3')],
    });
    const r2 = computeReport(d2);
    expect(projectYears(d2, r2, d2.projects[0]!).map((y) => y.missing)).toEqual([undefined, '연봉 미입력 1명 제외 · 참여율 미정 1건 제외']);
    expect(missingInputs(d2, r2)).toEqual({ noSalaryPersons: 1, undecidedAssignments: 1 });
  });
  it('연구수당 비율은 프리셋 값', () => {
    expect(DEFAULT_PRESET.researchAllowanceRate).toBe(0.2);
    const d2 = { ...d, presets: d.presets.map((p) => ({ ...p, researchAllowanceRate: 0.15 })) };
    expect(projectYears(d2, r, d.projects[0]!)[0]!.allowance).toBe(4_500_000);
  });
});

describe('현재 연차', () => {
  it('오늘이 든 연차 / 시작 전(1차년도) / 종료(마지막 연차) / 기간 없음', () => {
    const t = (today: string) => projectTable(d, r, today).map((x) => [x.projectId, x.state, x.current?.year]);
    expect(t('2026-12-22')).toEqual([['p1', 'current', 1], ['p2', 'before', 1], ['p3', 'noPeriod', undefined]]);
    expect(t('2027-01-01')[0]).toEqual(['p1', 'current', 2]);
    expect(t('2028-01-02')[0]).toEqual(['p1', 'after', 2]);
  });
  it('예시 데이터: 모든 과제의 전체 기간 합계 = 엔진 과제 합계', () => {
    const s = createSampleDataset();
    const rs = computeReport(s);
    for (const row of projectTable(s, rs, '2027-06-15')) expect(row.total).toBe(rs.projects.find((p) => p.projectId === row.projectId)?.total.total ?? 0);
  });
});

describe('프리셋 항목', () => {
  it('없으면 불러올 때 기본값(0.2)으로 채움, 범위 밖은 오류', () => {
    const { researchAllowanceRate: _r, ...old } = DEFAULT_PRESET;
    const parsed = parseBackupJson(JSON.stringify({ ...d, presets: [old] }));
    expect(parsed.ok && parsed.data.presets[0]!.researchAllowanceRate).toBe(0.2);
    expect(datasetSchema.safeParse({ ...d, presets: [{ ...DEFAULT_PRESET, researchAllowanceRate: 1.5 }] }).success).toBe(false);
  });
});
