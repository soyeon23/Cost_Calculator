/** B1: 협약 기준 스냅샷과 변경 비교 (D41, 고시 제73조①제4호) */
import { describe, expect, it } from 'vitest';
import type { Assignment, Dataset, FundSource, Project } from '../../src/domain/types';
import { projectSchema } from '../../src/domain/schema';
import { compareAgreement, createAgreementSnapshot, latestAgreement } from '../../src/engine/agreement';
import { computeReport } from '../../src/engine/report';
import { assignment, dataset, person, project, salary } from './fixtures';

const pj = (extra: Partial<Project> = {}) =>
  project({
    id: 'pj',
    name: '가상 과제',
    partialMonth: 'half',
    announceDate: '2026-03-02',
    roundingOverride: { unit: 1000, position: 'row' },
    periods: [{ year: 1, start: '2026-07-16', end: '2026-12-31' }],
    laborCostCapByYear: { 1: 1e12 },
    ...extra,
  });
const a = (id: string, personId: string, start: string, end: string, rate: number, fundSource: FundSource = 'cashNewHire'): Assignment =>
  assignment({ id, personId, projectId: 'pj', start, end, rate, fundSource });
const people = [
  person({ id: 'A', name: '가상A', position: '책임', salaryByYear: { 2026: salary(60_000_000) } }),
  person({ id: 'B', name: '가상B', position: '선임', salaryByYear: { 2026: salary(48_000_000) } }),
  person({ id: 'C', name: '가상C', position: '선임', salaryByYear: { 2026: salary(53_000_000) } }),
];
/** 부록 예시 1 당초 */
const before = (extra: Partial<Project> = {}) =>
  dataset({ persons: people, projects: [pj(extra)], assignments: [a('a1', 'A', '2026-07-16', '2026-12-31', 30), a('b1', 'B', '2026-07-16', '2026-12-31', 40), a('c1', 'C', '2026-08-01', '2026-12-31', 35)] });
/** 부록 예시 1 변경: 10/1부터 가상A 50% */
const changeA = (d: Dataset): Dataset => ({
  ...d,
  assignments: [a('a1', 'A', '2026-07-16', '2026-09-30', 30), a('a2', 'A', '2026-10-01', '2026-12-31', 50), ...d.assignments.filter((x) => x.id !== 'a1')],
});
const save = (d: Dataset, id = 'ag1', label = '최초 협약', savedAt = '2026-07-01T09:00'): Dataset => {
  const snap = createAgreementSnapshot(d, computeReport(d), 'pj', { id, label, savedAt });
  return { ...d, projects: d.projects.map((p) => (p.id === 'pj' ? { ...p, agreements: [...(p.agreements ?? []), snap] } : p)) };
};
const codes = (d: Dataset) => computeReport(d).issues.filter((i) => i.code.startsWith('AGREEMENT_'));

describe('스냅샷: 저장 시점의 계산 결과를 고정', () => {
  it('연차 × 재원 금액과 구간 행 (부록 예시 1 당초 24,779)', () => {
    const snap = createAgreementSnapshot(before(), computeReport(before()), 'pj', { id: 'ag1', label: '최초 협약', savedAt: '2026-07-01T09:00' });
    expect(projectSchema.safeParse({ ...pj(), agreements: [snap] }).success).toBe(true);
    expect(snap.cells).toEqual([{ projectYear: 1, fundSource: 'cashNewHire', amount: 24_779_000 }]);
    expect(snap.rows.map((r) => [r.name, r.position, r.annualSalary, r.start, r.end, r.months, r.rate, r.amount])).toEqual([
      ['가상A', '책임', 60_000_000, '2026-07-16', '2026-12', 5.5, 30, 8_250_000],
      ['가상B', '선임', 48_000_000, '2026-07-16', '2026-12', 5.5, 40, 8_800_000],
      ['가상C', '선임', 53_000_000, '2026-08', '2026-12', 5, 35, 7_729_000],
    ]);
    expect(snap.periods).toEqual(pj().periods);
    expect(snap).not.toHaveProperty('errorCount');
  });

  it('나중에 연봉·이름이 바뀌어도 스냅샷은 그대로', () => {
    const d = save(before());
    const raised: Dataset = { ...d, persons: d.persons.map((p) => (p.id === 'A' ? { ...p, name: '가상A2', salaryHistory: [{ ...p.salaryHistory[0]!, components: { ...p.salaryHistory[0]!.components, baseSalary: 90_000_000 } }] } : p)) };
    const snap = latestAgreement(raised.projects[0]!)!;
    expect(snap.rows[0]).toMatchObject({ name: '가상A', annualSalary: 60_000_000, amount: 8_250_000 });
  });

  it('저장 시점에 과제 관련 오류가 있으면 건수를 남김', () => {
    const d = before();
    const broken: Dataset = { ...d, assignments: [...d.assignments, a('x', 'C', '2026-06', '2026-06', 10)] }; // 과제 기간 밖
    const snap = createAgreementSnapshot(broken, computeReport(broken), 'pj', { id: 'ag1', label: 'x', savedAt: '2026-07-01T09:00' });
    expect(snap.errorCount).toBe(1);
  });

  it('최신 스냅샷이 기준 (스냅샷 2개)', () => {
    const d = save(changeA(save(before())), 'ag2', '1차 변경 승인', '2026-10-01T09:00');
    expect(latestAgreement(d.projects[0]!)!.label).toBe('1차 변경 승인');
    expect(codes(d)).toEqual([]); // 기준 = 변경 후 → 차이 없음
  });
});

describe('변경 비교: 연차별 판정, 사전 승인 필요(제73조①제4호)', () => {
  it('부록 예시 1: 현금 총액 +3,000 → 1차년도 현금 인건비 변경', () => {
    const d = changeA(save(before()));
    expect(compareAgreement(d.projects[0]!, computeReport(d).cells)).toEqual([
      { projectYear: 1, base: { cash: 24_779_000, newHire: 24_779_000, total: 24_779_000 }, current: { cash: 27_779_000, newHire: 27_779_000, total: 27_779_000 } },
    ]);
    const issues = codes(d);
    expect(issues).toEqual([
      expect.objectContaining({ level: 'warning', code: 'AGREEMENT_CASH_CHANGED', projectId: 'pj', projectYear: 1 }),
    ]);
    expect(issues[0]!.message).toBe('[가상 과제] 1차년도 현금 인건비 변경 — 사전 승인 필요(제73조①제4호) (협약 기준 24,779,000원 → 현재 27,779,000원, +3,000,000원)');
    expect(issues[0]).not.toHaveProperty('personId'); // 과제 경고로 집계
  });

  it('신규채용 현금 감액: 두 코드 모두 (현금 총액도 줄었으므로)', () => {
    const d = save(before());
    const cut: Dataset = { ...d, assignments: d.assignments.map((x) => (x.id === 'c1' ? { ...x, rate: 20 } : x)) };
    expect(codes(cut).map((i) => i.code)).toEqual(['AGREEMENT_CASH_CHANGED', 'AGREEMENT_NEW_HIRE_DECREASED']);
    expect(codes(cut)[1]!.message).toMatch(/^\[가상 과제\] 1차년도 신규채용 현금 인건비 감액 — 사전 승인 필요\(제73조①제4호\)/);
  });

  it('현금 총액은 같고 신규채용만 줄면(다른 현금으로 옮김) 감액 경고만', () => {
    const d = save(before());
    const moved: Dataset = { ...d, assignments: d.assignments.map((x) => (x.id === 'c1' ? { ...x, fundSource: 'cashMinistry' as const } : x)) };
    expect(codes(moved).map((i) => i.code)).toEqual(['AGREEMENT_NEW_HIRE_DECREASED']);
  });

  it('현물만 바뀌면 경고 없음', () => {
    const d = save(before());
    const withInKind: Dataset = { ...d, assignments: [...d.assignments, a('k1', 'C', '2026-08', '2026-12', 10, 'inKind')] };
    expect(codes(withInKind)).toEqual([]);
  });

  it('연차별: 전체 금액이 같아도 연차 사이에서 옮기면 두 연차 모두 경고', () => {
    const two = (r1: number, r2: number) =>
      dataset({
        persons: people,
        projects: [project({ id: 'pj', name: '가상 과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }, { year: 2, start: '2027-01', end: '2027-12' }] })],
        assignments: [a('y1', 'A', '2026-01', '2026-12', r1, 'cashMinistry'), a('y2', 'A', '2027-01', '2027-12', r2, 'cashMinistry')],
      });
    const d = save(two(30, 30));
    const shifted: Dataset = { ...d, assignments: two(20, 40).assignments };
    expect(computeReport(shifted).total.cash).toBe(computeReport(d).total.cash);
    expect(codes(shifted).map((i) => [i.code, i.projectYear])).toEqual([
      ['AGREEMENT_CASH_CHANGED', 1],
      ['AGREEMENT_CASH_CHANGED', 2],
    ]);
    expect(codes(shifted)[1]!.message).toContain('2차년도 현금 인건비 변경 — 사전 승인 필요(제73조①제4호)');
  });

  it('연차가 늘어난 경우: 기준에 없는 연차의 현금은 0원에서 바뀐 것으로 봄', () => {
    const d = save(before());
    const extended: Dataset = {
      ...d,
      projects: d.projects.map((p) => ({ ...p, periods: [...p.periods, { year: 2, start: '2027-01', end: '2027-06' }] })),
      assignments: [...d.assignments, a('b2', 'B', '2027-01', '2027-06', 40)],
    };
    expect(codes(extended).map((i) => [i.code, i.projectYear])).toEqual([['AGREEMENT_CASH_CHANGED', 2]]);
  });

  it('스냅샷이 없으면 비교·경고 없음', () => {
    expect(compareAgreement(pj(), computeReport(before()).cells)).toBeUndefined();
    expect(codes(changeA(before()))).toEqual([]);
  });
});
