/** B2: 목표 금액 역산 도우미 (D42). 목표 = 그 연차 전체 금액(지난 구간 포함), 0.01% 단위, 목표 이하 + 잔액 최소 */
import { describe, expect, it } from 'vitest';
import type { Assignment, Dataset, FundSource, Project } from '../../src/domain/types';
import { goalSeek, seekParticipants, type SeekInput } from '../../src/engine/goalSeek';
import { computeReport } from '../../src/engine/report';
import { assignment, dataset, person, project, salary } from './fixtures';
import { randomDataset } from './random';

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
const a = (id: string, personId: string, start: string, end: string, rate: number, fundSource: FundSource = 'cashNewHire', projectId = 'pj'): Assignment =>
  assignment({ id, personId, projectId, start, end, rate, fundSource });
const people = [
  person({ id: 'A', name: '가상A', salaryByYear: { 2026: salary(60_000_000) } }),
  person({ id: 'B', name: '가상B', salaryByYear: { 2026: salary(48_000_000) } }),
  person({ id: 'C', name: '가상C', salaryByYear: { 2026: salary(53_000_000) } }),
];
/** 부록 예시 1 당초 (24,779) */
const before = (extra: Partial<Project> = {}, more: Assignment[] = []): Dataset =>
  dataset({ persons: people, projects: [pj(extra)], assignments: [a('a1', 'A', '2026-07-16', '2026-12-31', 30), a('b1', 'B', '2026-07-16', '2026-12-31', 40), a('c1', 'C', '2026-08-01', '2026-12-31', 35), ...more] });
const ids = () => {
  let n = 0;
  return () => `new-${++n}`;
};
const input = (over: Partial<SeekInput>): SeekInput => ({ projectId: 'pj', projectYear: 1, fundType: 'cash', from: '2026-10-01', target: 27_779_000, mode: 'designated', designated: ['A'], ...over });
const seek = (d: Dataset, over: Partial<SeekInput>) => {
  const r = goalSeek(d, input(over), ids());
  if (!r.ok) throw new Error(r.reason);
  return r;
};
const yearCash = (d: Dataset) => computeReport(d).cells.filter((c) => c.projectId === 'pj' && c.projectYear === 1 && c.fundType === 'cash').reduce((s, c) => s + c.amount, 0);
const bpOf = (r: ReturnType<typeof seek>, id: string) => r.people.find((p) => p.personId === id)!.proposedBp;

describe('대상 인원과 참여율 여유', () => {
  it('그 과제·연차·재원의 배정이 적용 기간에 있는 사람, 여유 = 상한 − 다른 과제(외부 포함)', () => {
    const other = project({ id: 'other', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] });
    const d = { ...before({}, [a('o1', 'B', '2026-11', '2026-12', 30, 'inKind', 'other')]), projects: [pj(), other] };
    const d2: Dataset = { ...d, externalParticipations: [{ id: 'x1', personId: 'C', title: '가상 외부', organization: '가상', role: 'member', start: '2026-10', end: '2026-12', rate: 20 }] };
    expect(seekParticipants(d2, 'pj', 1, 'cash', '2026-10-01').map((p) => [p.personId, p.currentBp, p.headroomBp])).toEqual([
      ['A', 3000, 10000],
      ['B', 4000, 7000],
      ['C', 3500, 8000],
    ]);
  });
});

describe('지정한 사람에게 배분 (같은 폭 %p)', () => {
  it('부록 예시 1: 10/1부터 가상A만 → 50.00%, 합계 27,779 (잔액 0), 지난 구간 그대로', () => {
    const r = seek(before(), {});
    expect(bpOf(r, 'A')).toBe(5000);
    expect([r.proposedTotal, r.residual, r.adjustPersonId, r.defaultAdjust]).toEqual([27_779_000, 0, 'A', true]);
    const A = r.assignments.filter((x) => x.personId === 'A').map((x) => [x.start, x.end, x.rate]);
    expect(A).toEqual([
      ['2026-07-16', '2026-09-30', 30],
      ['2026-10-01', '2026-12-31', 50],
    ]);
    // 지정하지 않은 사람은 그대로
    expect(r.assignments.filter((x) => x.personId !== 'A')).toEqual(before().assignments.slice(1));
    expect(yearCash({ ...before(), assignments: r.assignments })).toBe(27_779_000);
  });

  it('반올림 방법이 반올림이어도 목표 이하 + 잔액 최소 (D47)', () => {
    const d = before({ roundingOverride: { unit: 1000, position: 'row', mode: 'round' } });
    const r = seek(d, { target: 28_000_000, designated: ['A', 'B'] });
    expect(r.proposedTotal).toBeLessThanOrEqual(28_000_000);
    const bump = r.assignments.map((x) => (x.personId === r.adjustPersonId && x.start === '2026-10-01' ? { ...x, rate: x.rate! + 0.01 } : x));
    expect(yearCash({ ...d, assignments: bump })).toBeGreaterThan(28_000_000);
  });

  it('목표 이하 + 잔액 최소: 조정 인원을 0.01%만 더 올리면 목표 초과', () => {
    const d = before();
    const r = seek(d, { target: 28_000_000, designated: ['A', 'B'] });
    expect(r.proposedTotal).toBeLessThanOrEqual(28_000_000);
    const bump = r.assignments.map((x) => (x.personId === r.adjustPersonId && x.start === '2026-10-01' ? { ...x, rate: x.rate! + 0.01 } : x));
    expect(yearCash({ ...d, assignments: bump })).toBeGreaterThan(28_000_000);
  });

  it('지정 인원은 같은 폭으로 올리고, 조정 인원만 끝자리를 더 올림 · 조정 인원을 바꾸면 다른 사람이 맞춤', () => {
    const d = before();
    const rA = seek(d, { target: 28_000_000, designated: ['A', 'B'], adjustPersonId: 'A' });
    const rB = seek(d, { target: 28_000_000, designated: ['A', 'B'], adjustPersonId: 'B' });
    expect([rA.adjustPersonId, rA.defaultAdjust, rB.adjustPersonId]).toEqual(['A', false, 'B']);
    // 같은 폭: 조정 인원이 아닌 사람의 증가 폭 = 공통 폭
    const stepA = bpOf(rA, 'B') - 4000; // A가 조정 → B는 공통 폭만
    const stepB = bpOf(rB, 'A') - 3000; // B가 조정 → A는 공통 폭만
    expect(stepA).toBe(stepB);
    expect(bpOf(rA, 'A') - 3000).toBeGreaterThanOrEqual(stepA);
    expect(bpOf(rB, 'B') - 4000).toBeGreaterThanOrEqual(stepB);
    expect([bpOf(rA, 'A'), bpOf(rA, 'B')]).not.toEqual([bpOf(rB, 'A'), bpOf(rB, 'B')]);
    expect(rA.proposedTotal).toBeLessThanOrEqual(28_000_000);
    expect(rB.proposedTotal).toBeLessThanOrEqual(28_000_000);
  });

  it('조정 인원 기본값 = 지정 인원 중 여유(상한)가 가장 큰 사람', () => {
    const r = seek(before(), { target: 28_000_000, designated: ['A', 'B'], maxRates: { A: 60 } });
    expect([r.adjustPersonId, r.defaultAdjust]).toEqual(['B', true]);
  });

  it('최대 참여율을 넘지 않음: 모자라면 잔액이 남고 capped 표시', () => {
    const r = seek(before(), { maxRates: { A: 45 } });
    expect(bpOf(r, 'A')).toBe(4500);
    expect(r.people.find((p) => p.personId === 'A')!.capped).toBe(true);
    expect(r.residual).toBeGreaterThan(0);
  });

  it('목표가 지금보다 작으면 같은 폭으로 내림 (0% 아래로는 안 감)', () => {
    const r = seek(before(), { target: 23_000_000 });
    expect(bpOf(r, 'A')).toBeLessThan(3000);
    expect(r.proposedTotal).toBeLessThanOrEqual(23_000_000);
  });

  it('목표가 바꿀 수 없는 금액(지난 구간·다른 인원)보다 작으면 실패', () => {
    const r = goalSeek(before(), input({ target: 10_000_000 }), ids());
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/^목표 금액이 바꾸지 않는 금액 /);
  });
});

describe('기존 비율대로 · 사람별 직접 지정', () => {
  it('비율대로: 모든 대상의 참여율에 같은 배율, 목표 이하 + 잔액 최소', () => {
    const r = seek(before(), { mode: 'proportional', target: 30_000_000 });
    expect(r.proposedTotal).toBeLessThanOrEqual(30_000_000);
    const [A, B, C] = ['A', 'B', 'C'].map((id) => bpOf(r, id)) as [number, number, number];
    const others = r.people.filter((p) => p.personId !== r.adjustPersonId);
    for (const p of others) expect(Math.abs(p.proposedBp / p.currentBp - (others[0]!.proposedBp / others[0]!.currentBp))).toBeLessThan(0.001);
    expect(A > 3000 && B > 4000 && C > 3500).toBe(true);
  });

  it('직접 지정: 입력한 참여율로 계산한 금액과 잔액만 (목표 초과면 음수)', () => {
    const r = seek(before(), { mode: 'manual', manualRates: { A: 60, B: 40, C: 35 } });
    expect(bpOf(r, 'A')).toBe(6000);
    expect(r.proposedTotal).toBe(27_779_000 + 1_500_000);
    expect(r.residual).toBe(-1_500_000);
  });
});

describe('무작위 데이터: 목표 이하 + 잔액 최소', () => {
  it.each([1, 2, 3, 4, 5, 6])('seed %i: 제안 합계 ≤ 목표, 조정 인원 +0.01%면 목표 초과(상한이면 예외), 지난 구간·다른 과제 그대로', (seed) => {
    const d = randomDataset(seed);
    let checked = 0;
    for (const p of d.projects) {
      for (const period of p.periods) {
        for (const fundType of ['cash', 'inKind'] as const) {
          const people = seekParticipants(d, p.id, period.year, fundType, period.start);
          if (people.length === 0) continue;
          const now = computeReport(d).cells.filter((c) => c.projectId === p.id && c.projectYear === period.year && c.fundType === fundType).reduce((s, c) => s + c.amount, 0);
          const r = goalSeek(d, { projectId: p.id, projectYear: period.year, fundType, from: period.start, target: now + 1_234_567, mode: 'designated', designated: people.map((x) => x.personId) }, ids());
          if (!r.ok) continue;
          checked++;
          expect(r.proposedTotal).toBeLessThanOrEqual(r.target);
          const applied: Dataset = { ...d, assignments: r.assignments };
          const yearAmt = (x: Dataset) => computeReport(x).cells.filter((c) => c.projectId === p.id && c.projectYear === period.year && c.fundType === fundType).reduce((s, c) => s + c.amount, 0);
          expect(yearAmt(applied)).toBe(r.proposedTotal);
          // 다른 과제 금액은 그대로
          const others = (x: Dataset) => computeReport(x).cells.filter((c) => c.projectId !== p.id).reduce((s, c) => s + c.amount, 0);
          expect(others(applied)).toBe(others(d));
          const adj = r.people.find((x) => x.personId === r.adjustPersonId)!;
          if (adj.proposedBp < adj.capBp) {
            const bumped = goalSeek(d, { projectId: p.id, projectYear: period.year, fundType, from: period.start, target: r.target, mode: 'manual', manualRates: Object.fromEntries(r.people.map((x) => [x.personId, (x.personId === adj.personId ? x.proposedBp + 1 : x.proposedBp) / 100])) }, ids());
            expect(bumped.ok && bumped.proposedTotal).toBeGreaterThan(r.target);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('적용 기간', () => {
  it('다음 연차로 이어지는 배정은 연차 끝에서 나눠 다음 연차는 그대로', () => {
    const d = dataset({
      persons: people,
      projects: [project({ id: 'pj', name: '가상', periods: [{ year: 1, start: '2026-01', end: '2026-12' }, { year: 2, start: '2027-01', end: '2027-12' }] })],
      assignments: [a('a1', 'A', '2026-01', '2027-12', 30, 'cashMinistry')],
    });
    const target = yearCash(d) + 3_000_000;
    const r = goalSeek(d, input({ from: '2026-07', target }), ids());
    if (!r.ok) throw new Error(r.reason);
    expect(r.assignments.map((x) => [x.start, x.end, x.rate])).toEqual([
      ['2026-01', '2026-06', 30],
      ['2026-07', '2026-12', 40],
      ['2027-01', '2027-12', 30],
    ]);
  });

  it('최종 참여율 방식 + 끝자리 조정이 있으면 그 연차 조정을 빼고 계산, 적용 때 해제 표시', () => {
    const d = before({ costMethod: 'finalRate', finalRateAdjust: { 1: { target: 26_500_000, personId: 'B' } } });
    const r = seek(d, { target: 26_500_000 });
    expect(r.clearsFinalRateAdjust).toBe(true);
    expect(r.proposedTotal).toBeLessThanOrEqual(26_500_000);
    const applied: Dataset = { ...d, assignments: r.assignments, projects: d.projects.map((p) => ({ ...p, finalRateAdjust: undefined })) };
    expect(yearCash(applied)).toBe(r.proposedTotal);
  });
});
