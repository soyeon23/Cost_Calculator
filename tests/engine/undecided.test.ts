/** 참여율 미정(rate = null) · 입사일 선택 · 적용 시작을 정하지 않은 연봉(openStart) — 수정 묶음 A2·A3 (D50) */
import { describe, expect, it } from 'vitest';
import { datasetSchema } from '../../src/domain/schema';
import type { Assignment, Dataset, Person } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { splitAt } from '../../src/engine/split';
import { suggestFundSource } from '../../src/engine/suggest';
import { assignment, dataset, external, person, project, salary } from './fixtures';

const OPEN = (won: number) => ({ effectiveFrom: '2000-01', components: salary(won), openStart: true as const });
const periods = [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-12' },
];
const codes = (d: Dataset, code: string) => computeReport(d).issues.filter((i) => i.code === code);

describe('참여율 미정', () => {
  // 사용자 예시: 연봉 48,000,000, 1·2차 미정, 3차 51% → 2027년 24,480,000
  const d = dataset({
    persons: [person({ id: 'A', name: '가상A', hireDate: '2020-03-02', salaryHistory: [OPEN(48_000_000)] })],
    projects: [project({ id: 'X', periods })],
    assignments: [
      assignment({ id: 'y1', personId: 'A', projectId: 'X', start: '2025-04', end: '2025-12', rate: null }),
      assignment({ id: 'y2', personId: 'A', projectId: 'X', start: '2026-01', end: '2026-12', rate: null }),
      assignment({ id: 'y3', personId: 'A', projectId: 'X', start: '2027-01', end: '2027-12', rate: 51 }),
    ],
  });

  it('미정 연차는 금액이 없고 3차만 24,480,000', () => {
    const r = computeReport(d);
    expect(r.cells.map((c) => [c.projectYear, c.amount])).toEqual([[3, 24_480_000]]);
    expect(r.total.total).toBe(24_480_000);
    expect(r.undecided).toHaveLength(9 + 12);
    expect(r.excluded).toEqual([]);
  });

  it('RATE_UNDECIDED(info) 배정 1건씩, 미완성으로 만들지 않음', () => {
    const r = computeReport(d);
    const mine = r.issues.filter((i) => i.code === 'RATE_UNDECIDED');
    expect(mine.map((i) => [i.level, i.assignmentId])).toEqual([['info', 'y1'], ['info', 'y2']]);
    expect(mine[0]!.message).toContain('참여율 미정 — 금액 제외, 3책5공 과제 수에는 포함');
    expect(r.isComplete).toBe(true);
    expect(r.issues.some((i) => i.code === 'ZERO_RATE')).toBe(false);
  });

  it('3책5공 미산입 과제의 미정은 과제 수에 넣지 않고 문구도 다름', () => {
    const v = { ...d, projects: d.projects.map((p) => ({ ...p, countsTowardLimit: false })) };
    expect(codes(v, 'RATE_UNDECIDED')[0]!.message).toContain('참여율 미정 — 금액 제외, 3책5공 과제 수에도 미산입');
    expect(computeReport(v).personMonths[0]!.items[0]).toMatchObject({ undecided: true, counted: false });
  });

  it('제외 사유가 있는 달(퇴사 후 등)은 미정이 아니라 제외로 보고', () => {
    const r = computeReport({ ...d, persons: d.persons.map((p) => ({ ...p, resignDate: '2026-06-30' })) });
    expect(r.excluded.filter((e) => e.assignmentId === 'y2').map((e) => e.reason)).toEqual(Array(6).fill('AFTER_RESIGN'));
    expect(r.undecided.filter((e) => e.assignmentId === 'y2')).toHaveLength(6);
  });

  it('저장 형식: null은 미정, 0은 불참, 빠지면 오류', () => {
    const parsed = datasetSchema.safeParse(JSON.parse(JSON.stringify(d)));
    expect(parsed.success && parsed.data.assignments.map((a) => a.rate)).toEqual([null, null, 51]);
    const { rate: _r, ...noRate } = d.assignments[0]!;
    expect(datasetSchema.safeParse({ ...d, assignments: [noRate] }).success).toBe(false);
  });
});

describe('참여율 미정과 규정 점검', () => {
  const many = (decided: number, undecided: number, zero = 0, role: Assignment['role'] = 'member') => {
    const n = decided + undecided + zero;
    const ids = Array.from({ length: n }, (_, i) => `P${i + 1}`);
    return dataset({
      persons: [person({ id: 'A', salaryHistory: [OPEN(48_000_000)] })],
      projects: ids.map((id) => project({ id })),
      assignments: ids.map((id, i) => assignment({ personId: 'A', projectId: id, start: '2026-01', end: '2026-01', rate: i < decided ? 10 : i < decided + undecided ? null : 0, role })),
    });
  };
  const count = (d: Dataset) => computeReport(d).personMonths[0]!.items.filter((i) => i.counted).length;

  it('동시수행 4개 + 미정 1개 → 5개(통과), 미정 2개 → 6개(초과)', () => {
    expect(count(many(4, 1))).toBe(5);
    expect(codes(many(4, 1), 'CONCURRENT_OVER')).toEqual([]);
    expect(count(many(4, 2))).toBe(6);
    expect(codes(many(4, 2), 'CONCURRENT_OVER')[0]!.message).toContain('동시수행 과제 6개 (상한 5개');
  });
  it('0%(불참)는 지금처럼 과제 수에서 제외', () => {
    expect(count(many(4, 1, 3))).toBe(5);
    expect(codes(many(4, 1, 3), 'CONCURRENT_OVER')).toEqual([]);
  });
  it('책임자 과제 수에도 미정을 넣음', () => {
    expect(codes(many(3, 0, 0, 'PI'), 'PI_OVER')).toEqual([]);
    expect(codes(many(3, 1, 0, 'PI'), 'PI_OVER')).toHaveLength(1);
  });
  it('참여율 합계에는 0%로: 외부 100% + 미정 → 초과 아님', () => {
    const d = many(0, 1);
    d.externalParticipations = [external({ personId: 'A', start: '2026-01', end: '2026-01', rate: 100 })];
    expect(computeReport(d).personMonths[0]!.totalBp).toBe(10000);
    expect(codes(d, 'RATE_OVER')).toEqual([]);
  });
});

describe('입사일이 비어 있음', () => {
  const { hireDate: _h, ...rest } = person({ id: 'A', name: '가상A', salaryHistory: [OPEN(36_000_000)] });
  const noHire: Person = rest;
  const d = dataset({
    persons: [noHire],
    projects: [project({ id: 'X', periods, announceDate: '2025-02-01', partialMonth: 'daily' })],
    assignments: [assignment({ personId: 'A', projectId: 'X', start: '2025-04', end: '2025-12', rate: 100, fundSource: 'cashNewHire' })],
  });

  it('과제 시작부터 계상하고 HIRE_DATE_MISSING(info) 1건, 입사 전·신규채용은 판정하지 않음', () => {
    const r = computeReport(d, { asOf: '2025-05-01' });
    expect(r.total.total).toBe(27_000_000);
    expect(r.issues.filter((i) => i.personId === 'A').map((i) => [i.level, i.code])).toEqual([['info', 'HIRE_DATE_MISSING']]);
    expect(r.isComplete).toBe(true);
  });
  it('재원 제안: 현물 + 안내', () => {
    expect(suggestFundSource(noHire, d.projects[0]!, d.company)).toEqual({ source: 'inKind', notes: ['입사일 미입력: 신규채용 판정 불가'] });
  });
  it('저장 형식에서 입사일은 선택, 퇴사일만 있어도 됨', () => {
    expect(datasetSchema.safeParse({ ...d, persons: [{ ...noHire, resignDate: '2026-01-31' }] }).success).toBe(true);
  });
});

describe('적용 시작을 정하지 않은 연봉 (openStart)', () => {
  const asg = assignment({ personId: 'A', projectId: 'X', start: '2026-01', end: '2027-12', rate: 100 });
  const base = (p: Person) => dataset({ persons: [p], projects: [project({ id: 'X' })], assignments: [asg] });

  it('effectiveFrom 이전 달에도 적용되고 급여 갱신 누락을 판정하지 않음', () => {
    const r = computeReport(base(person({ id: 'A', salaryHistory: [{ ...OPEN(24_000_000), effectiveFrom: '2027-06' }] })));
    expect(r.total.total).toBe(48_000_000);
    expect(r.issues.map((i) => i.code)).not.toContain('SALARY_STALE');
    expect(r.issues.map((i) => i.code)).not.toContain('NO_SALARY');
  });
  it('다음 이력이 있으면 그달부터 전환', () => {
    const r = computeReport(base(person({ id: 'A', salaryHistory: [OPEN(24_000_000), { effectiveFrom: '2027-01', components: salary(36_000_000) }] })));
    expect(r.total.total).toBe(24_000_000 + 36_000_000);
  });
  it('사람마다 1건까지', () => {
    const p = person({ id: 'A', salaryHistory: [OPEN(1), { ...OPEN(2), effectiveFrom: '2027-01' }] });
    expect(datasetSchema.safeParse(base(p)).success).toBe(false);
  });
});

it('기간 나누기: 연차 칸의 자동 기간 표시(autoYear)는 나눈 두 기간에서 빠짐, 참여율은 복사', () => {
  const [a, b] = splitAt(assignment({ id: 'a', personId: 'A', projectId: 'X', rate: null, autoYear: 1 }), '2026-07', 'b')!;
  expect([a, b].map((x) => ['autoYear' in x, x.rate, x.start, x.end])).toEqual([[false, null, '2026-01', '2026-06'], [false, null, '2026-07', '2026-12']]);
});
