/** 협약 인건비: 연차별 현금·현물 비교, 기존 합계(v7 이전 한도)와의 관계 (D46, fix-batch-3) */
import { describe, expect, it } from 'vitest';
import type { Project } from '../../src/domain/types';
import { compareLaborCost } from '../../src/engine/laborCost';
import { computeReport } from '../../src/engine/report';
import { parseBackupJson, parseBackupValue, serializeBackup } from '../../src/io/backup';
import { assignment, dataset, person, project, salary } from './fixtures';

/** 1차년도 계상액: 현금 6,000,000 · 현물 4,000,000 (연 10,000,000원, 60% + 40%) */
const make = (over: Partial<Project> = {}) =>
  dataset({
    persons: [person({ id: 'p1', salaryByYear: { 2026: salary(10_000_000) } })],
    projects: [project({ id: 'pj', name: '가상 과제', announceDate: '2025-12-01', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], ...over })],
    assignments: [
      assignment({ id: 'c', personId: 'p1', projectId: 'pj', rate: 60, fundSource: 'cashMinistry' }),
      assignment({ id: 'k', personId: 'p1', projectId: 'pj', rate: 40, fundSource: 'inKind' }),
    ],
  });
const issues = (over: Partial<Project>) =>
  computeReport(make(over))
    .issues.filter((i) => ['CAP_OVER', 'CAP_NOT_SET', 'LABOR_COST_REVIEW'].includes(i.code))
    .map((i) => `${i.level}|${i.code}|${i.projectYear}|${i.message.replace('[가상 과제] ', '')}`);
const agreed = (cash?: number, inKind?: number) => ({ laborCostAgreedByYear: { 1: { ...(cash !== undefined ? { cash } : {}), ...(inKind !== undefined ? { inKind } : {}) } } });

describe('재원별 비교', () => {
  it('두 재원 모두 정확히 같으면 통과', () => expect(issues(agreed(6_000_000, 4_000_000))).toEqual([]));
  it('현금만 1원 초과: 합계는 안이어도 현금 경고 1건', () =>
    expect(issues(agreed(5_999_999, 9_000_000))).toEqual(['warning|CAP_OVER|1|1차년도 현금 인건비 6,000,000원 > 협약 인건비(현금) 5,999,999원']));
  it('현물만 초과', () =>
    expect(issues(agreed(6_000_000, 3_000_000))).toEqual(['warning|CAP_OVER|1|1차년도 현물 인건비 4,000,000원 > 협약 인건비(현물) 3,000,000원']));
  it('둘 다 초과하면 재원마다 1건', () => expect(issues(agreed(0, 0))).toHaveLength(2));
  it('경고는 완성 여부에 영향 없음', () => {
    const r = computeReport(make(agreed(0, 0)));
    expect(r.isComplete).toBe(true);
    // 이 데이터는 한 사람이 같은 과제에 현금·현물을 섞어 쓰므로 섞임 경고도 1건 (D78)
    expect(r.issues.filter((i) => i.level === 'warning').map((i) => i.code).sort()).toEqual(['CAP_OVER', 'CAP_OVER', 'FUND_MIXED_IN_PROJECT']);
  });
});

describe('한쪽만 입력', () => {
  it('넣은 재원만 비교, 빈 재원에 계산 금액이 있으면 미입력 참고', () => {
    expect(issues(agreed(5_000_000))).toEqual([
      'warning|CAP_OVER|1|1차년도 현금 인건비 6,000,000원 > 협약 인건비(현금) 5,000,000원',
      'info|CAP_NOT_SET|1|1차년도 협약 인건비(현물) 미입력',
    ]);
    expect(issues(agreed(undefined, 4_000_000))).toEqual(['info|CAP_NOT_SET|1|1차년도 협약 인건비(현금) 미입력']);
  });
  it('빈 재원에 계산 금액이 없으면 안내 없음', () => {
    const d = make(agreed(6_000_000));
    const r = computeReport({ ...d, assignments: d.assignments.filter((a) => a.id === 'c') });
    expect(r.issues.filter((i) => i.code === 'CAP_NOT_SET')).toEqual([]);
  });
  it('둘 다 비면 연차마다 미입력 1건 (빈 객체도 같음)', () => {
    expect(issues({})).toEqual(['info|CAP_NOT_SET|1|1차년도 협약 인건비 미입력']);
    expect(issues(agreed())).toEqual(issues({}));
  });
});

describe('기존 합계 (v7 이전 연차별 한도)', () => {
  it('재원별 값이 없으면 지금처럼 현금 + 현물 합계와 비교', () => {
    expect(issues({ laborCostCapByYear: { 1: 10_000_000 } })).toEqual([]);
    expect(issues({ laborCostCapByYear: { 1: 9_999_999 } })).toEqual(['warning|CAP_OVER|1|1차년도 인건비 10,000,000원 > 협약 인건비(기존 합계) 9,999,999원']);
  });
  it('한쪽만 채우면 그 재원과 기존 합계를 함께 비교', () =>
    expect(issues({ laborCostCapByYear: { 1: 9_000_000 }, ...agreed(6_000_000) })).toEqual([
      'warning|CAP_OVER|1|1차년도 인건비 10,000,000원 > 협약 인건비(기존 합계) 9,000,000원',
      'info|CAP_NOT_SET|1|1차년도 협약 인건비(현물) 미입력',
    ]));
  it('둘 다 채우면 새 합계가 대신하고 기존 합계는 비교하지 않음', () => {
    expect(issues({ laborCostCapByYear: { 1: 1 }, ...agreed(6_000_000, 4_000_000) })).toEqual([]);
    const c = compareLaborCost({ laborCostCapByYear: { 1: 1 }, ...agreed(7_000_000, 4_000_000) }, 1, { cash: 6_000_000, inKind: 4_000_000 });
    expect(c).toMatchObject({ total: 11_000_000, legacyTotal: 1, replaced: true, over: { cash: false, inKind: false, total: false } });
  });
});

describe('확인 필요 · 저장 형식', () => {
  it('재원별 값만 있어도 기간이 바뀐 연차면 확인 필요, 값이 없으면 없음', () => {
    expect(issues({ ...agreed(6_000_000, 4_000_000), laborCostReviewYears: [1] })).toEqual(['info|LABOR_COST_REVIEW|1|1차년도(2026-01~2026-12): 기간이 바뀐 연차 — 협약 인건비 확인 필요']);
    expect(issues({ laborCostReviewYears: [1] }).filter((x) => x.includes('REVIEW'))).toEqual([]);
  });
  it('백업에 그대로 남고, 음수·없는 연차는 오류', () => {
    const d = make({ ...agreed(6_000_000), laborCostReviewYears: [1] });
    expect(parseBackupJson(serializeBackup(d))).toEqual({ ok: true, data: d });
    expect(parseBackupValue(make(agreed(-1))).ok).toBe(false);
    const r = parseBackupValue(make({ laborCostAgreedByYear: { 2: { cash: 1 } } }));
    expect(!r.ok && r.errors.join()).toContain('협약 인건비에 없는 연차 (2차년도)');
  });
  it('v7 백업은 기존 한도를 합계로만 옮기고 현금·현물로 나누지 않음', () => {
    const v7 = make({ laborCostCapByYear: { 1: 9_000_000 } });
    const r = parseBackupValue({ ...v7, version: 7 });
    expect(r.ok && r.migratedFrom).toBe(7);
    expect(r.ok && r.data.projects).toEqual(v7.projects);
  });
});
