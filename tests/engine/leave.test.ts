/** A2: 휴직 유형별 처리 (고시 제65조③ 단서, 제69조⑤, D36) */
import { describe, expect, it } from 'vitest';
import type { Leave } from '../../src/domain/types';
import { datasetSchema } from '../../src/domain/schema';
import { computeCostLines } from '../../src/engine/cost';
import { computeReport } from '../../src/engine/report';
import { assignment, dataset, person, project, salary } from './fixtures';

const one = (leave: Leave, rate = 50) =>
  dataset({
    persons: [person({ id: 'p', salaryByYear: { 2026: salary(36_000_000) }, leaves: [leave] })],
    projects: [project({ id: 'pj', announceDate: '2025-12-01', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e12 } })],
    assignments: [assignment({ id: 'a', personId: 'p', projectId: 'pj', start: '2026-01', end: '2026-12', rate })],
  });
const codes = (d: ReturnType<typeof one>) => computeReport(d).issues.map((i) => [i.level, i.code]);

describe('출산전후휴가: 회사 지급 의무 월 금액으로 계상', () => {
  it('휴가 달은 월 지급액 × 참여율, 그 밖의 달은 급여 기준', () => {
    // 급여 3,600만 → 월 300만 × 50% = 150만 (9개월), 휴가 3개월은 월 120만 × 50% = 60만
    const d = one({ start: '2026-04', end: '2026-06', type: '출산전후휴가', monthlyPay: 1_200_000 });
    const lines = computeCostLines(d);
    expect(lines).toHaveLength(12);
    expect(lines.filter((l) => l.leavePay).map((l) => l.month)).toEqual(['2026-04', '2026-05', '2026-06']);
    const r = computeReport(d);
    expect(r.total.total).toBe(9 * 1_500_000 + 3 * 600_000);
    expect(r.excluded).toEqual([]);
    expect(r.isComplete).toBe(true);
    expect(codes(d)).toEqual([]);
  });

  it('월 지급액 0원도 입력으로 봄 (계상액 0, 오류 없음)', () => {
    const d = one({ start: '2026-04', end: '2026-06', type: '출산전후휴가', monthlyPay: 0 });
    expect(computeReport(d).total.total).toBe(9 * 1_500_000);
    expect(computeReport(d).isComplete).toBe(true);
  });

  it('월 지급액이 없으면 계상 제외 + LEAVE_PAY_MISSING(error, 배정 × 휴가 1건)', () => {
    const d = one({ start: '2026-04', end: '2026-06', type: '출산전후휴가' });
    const r = computeReport(d);
    expect(r.excluded.map((e) => [e.month, e.reason])).toEqual([
      ['2026-04', 'LEAVE_PAY_MISSING'],
      ['2026-05', 'LEAVE_PAY_MISSING'],
      ['2026-06', 'LEAVE_PAY_MISSING'],
    ]);
    expect(r.issues).toMatchObject([{ level: 'error', code: 'LEAVE_PAY_MISSING', assignmentId: 'a', month: '2026-04' }]);
    expect(r.isComplete).toBe(false);
    expect(r.total.total).toBe(9 * 1_500_000);
  });

  it('급여 이력이 없어도 휴가 달은 월 지급액으로 계상 (그 밖의 달만 NO_SALARY)', () => {
    const d = one({ start: '2026-04', end: '2026-06', type: '출산전후휴가', monthlyPay: 1_000_000 });
    d.persons[0]!.salaryHistory = [];
    const r = computeReport(d);
    expect(r.total.total).toBe(3 * 500_000);
    expect(r.excluded.filter((e) => e.reason === 'NO_SALARY')).toHaveLength(9);
  });

  it('우선순위는 그대로: 퇴사 후 달은 휴가여도 퇴사 후로 제외', () => {
    const d = one({ start: '2026-04', end: '2026-06', type: '출산전후휴가', monthlyPay: 1_000_000 });
    d.persons[0]!.resignDate = '2026-04-30';
    const r = computeReport(d);
    expect(r.excluded.filter((e) => e.month === '2026-05' || e.month === '2026-06').map((e) => e.reason)).toEqual(['AFTER_RESIGN', 'AFTER_RESIGN']);
    expect(computeCostLines(d).filter((l) => l.leavePay).map((l) => l.month)).toEqual(['2026-04']);
  });

  it('휴가 달의 금액도 셀 단위 반올림 1회 (합계 = 현금 + 현물)', () => {
    const d = one({ start: '2026-04', end: '2026-06', type: '출산전후휴가', monthlyPay: 1_234_567 }, 33.33);
    const r = computeReport(d);
    expect(r.total.total).toBe(r.total.cash + r.total.inKind);
    // 3,600만 × 33.33% × 9/12 + 1,234,567 × 33.33% × 3, 천 원 미만 절사 1회
    const exact = (36_000_000 * 3333 * 9) / 12 / 10000 + (1_234_567 * 3333 * 3) / 10000;
    expect(r.total.total).toBe(Math.floor(exact / 1000) * 1000);
  });
});

describe('육아휴직: 직접비 계상 제외 + 간접비 안내', () => {
  it('ON_LEAVE(error) + PARENTAL_LEAVE_INDIRECT(info, 사람 × 휴직 1건)', () => {
    const d = one({ start: '2026-04', end: '2026-06', type: '육아휴직' });
    const r = computeReport(d);
    expect(r.excluded.map((e) => e.reason)).toEqual(['ON_LEAVE', 'ON_LEAVE', 'ON_LEAVE']);
    expect(codes(d)).toEqual([
      ['error', 'ON_LEAVE'],
      ['info', 'PARENTAL_LEAVE_INDIRECT'],
    ]);
    expect(r.issues[1]).toMatchObject({ personId: 'p', month: '2026-04', monthEnd: '2026-06' });
    expect(r.issues[1]!.message).toContain('4대보험 기관부담금·퇴직급여충당금은 간접비로 계상 가능(제69조⑤)');
  });

  it('배정과 겹치지 않는 육아휴직은 안내하지 않음', () => {
    const d = one({ start: '2027-04', end: '2027-06', type: '육아휴직' });
    expect(codes(d)).toEqual([]);
  });
});

describe('병가·기타: 지금처럼 계상 제외 + 사내 규정 확인', () => {
  it.each(['병가', '기타'] as const)('%s', (type) => {
    const r = computeReport(one({ start: '2026-04', end: '2026-05', type }));
    expect(r.excluded.map((e) => e.reason)).toEqual(['ON_LEAVE', 'ON_LEAVE']);
    expect(r.issues.map((i) => i.code)).toEqual(['ON_LEAVE']);
    expect(r.issues[0]!.message).toContain('사내 규정 확인');
  });
});

describe('스키마', () => {
  const withLeave = (leave: unknown) => ({ ...one({ start: '2026-04', end: '2026-06', type: '기타' }), persons: [{ ...person({ id: 'p' }), leaves: [leave] }] });
  it('출산전후휴가 + 월 지급액(0 이상 정수)', () => {
    expect(datasetSchema.safeParse(withLeave({ start: '2026-04', end: '2026-06', type: '출산전후휴가', monthlyPay: 1_000_000 })).success).toBe(true);
    expect(datasetSchema.safeParse(withLeave({ start: '2026-04', end: '2026-06', type: '출산전후휴가', monthlyPay: -1 })).success).toBe(false);
    expect(datasetSchema.safeParse(withLeave({ start: '2026-04', end: '2026-06', type: '출산전후휴가', monthlyPay: 1.5 })).success).toBe(false);
  });
  it('월 지급액은 출산전후휴가에만', () => {
    expect(datasetSchema.safeParse(withLeave({ start: '2026-04', end: '2026-06', type: '병가', monthlyPay: 1 })).success).toBe(false);
  });
});
