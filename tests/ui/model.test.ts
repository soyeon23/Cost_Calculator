import { describe, expect, it } from 'vitest';
import { computeReport } from '../../src/engine/report';
import { createSampleDataset } from '../../src/sample/sampleData';
import {
  buildGrid,
  createQuickPerson,
  quickPersonDateErrors,
  draftAssignment,
  isDefaultAssignment,
  normalizeDateInput,
  parseRate,
  quickEnds,
  quickStarts,
  setLatestBaseSalary,
} from '../../src/ui/calculator/model';
import { dataset, person, project, salary } from '../engine/fixtures';

const NOW = new Date(2026, 11, 21);

describe('빠른 추가', () => {
  it('입사일(필수) · 퇴사일(선택) 검사: 월만 넣으면 입사 1일 · 퇴사 말일', () => {
    expect(quickPersonDateErrors('', '')).toEqual(['입사일: 입력 필요']);
    expect(quickPersonDateErrors('2026-13', '')).toEqual(['입사일: YYYY-MM 또는 YYYY-MM-DD']);
    expect(quickPersonDateErrors('2026-02-30', '')).toEqual(['입사일: YYYY-MM 또는 YYYY-MM-DD']);
    expect(quickPersonDateErrors('2026-04', '2026-03')).toEqual(['퇴사일: 입사일보다 뒤여야 함']);
    expect(quickPersonDateErrors('2026-04-15', '2026-04')).toEqual([]);
  });

  it('이름+기본급+입사일 → 입사일 그대로(짐작 표시 없음), 급여는 입사월부터 · 4대보험·퇴직급여충당금 추정', () => {
    const d = dataset({ projects: [project({ id: 'a', periods: [{ year: 1, start: '2026-04', end: '2027-03' }] })] });
    const p = createQuickPerson('p1', { name: ' 홍가상 ', baseSalary: 48_000_000, hireDate: '2026-04', resignDate: '2027-02' }, d);
    expect(p).toMatchObject({ id: 'p1', name: '홍가상', position: '', hireDate: '2026-04-01', resignDate: '2027-02-28', leaves: [] });
    expect(p).not.toHaveProperty('hireDateEstimated');
    expect(p).not.toHaveProperty('hireType');
    expect(p.salaryHistory).toHaveLength(1);
    expect(p.salaryHistory[0]).toMatchObject({
      effectiveFrom: '2026-04',
      estimated: ['insuranceEmployer', 'severanceReserve'],
      components: { baseSalary: 48_000_000, insuranceEmployer: 5_040_000, severanceReserve: 4_000_000 },
    });
  });

  it('기본급 수정: 가장 최근 이력만, 추정 항목이 남아 있으면 다시 추정', () => {
    const p = person({
      id: 'p1',
      salaryHistory: [
        { effectiveFrom: '2027-04', components: salary(40_000_000, { insuranceEmployer: 1, severanceReserve: 2 }), estimated: ['severanceReserve'] },
        { effectiveFrom: '2026-01', components: salary(30_000_000) },
      ],
    });
    const out = setLatestBaseSalary(p, 60_000_000, 0.105);
    const latest = out.salaryHistory.find((r) => r.effectiveFrom === '2027-04')!;
    expect(latest.components).toMatchObject({ baseSalary: 60_000_000, insuranceEmployer: 1, severanceReserve: 5_000_000 });
    expect(out.salaryHistory.find((r) => r.effectiveFrom === '2026-01')!.components.baseSalary).toBe(30_000_000);
  });

  it('급여 이력이 없으면 입사월부터 추정 이력 생성', () => {
    const out = setLatestBaseSalary(person({ id: 'p1', hireDate: '2025-09-15' }), 36_000_000, 0.105);
    expect(out.salaryHistory).toMatchObject([{ effectiveFrom: '2025-09', estimated: ['insuranceEmployer', 'severanceReserve'] }]);
  });
});

describe('기본값 배정', () => {
  const pj = project({
    id: 'pj',
    periods: [
      { year: 1, start: '2026-04', end: '2026-12' },
      { year: 2, start: '2027-01', end: '2027-12' },
    ],
  });

  const sme = { size: 'sme' as const, specialistRegistered: false };

  it('새 배정 초안: 참여 기간은 비움(짐작하지 않음), 재원은 제안값', () => {
    const hired = person({ id: 'p1', hireDate: '2026-02-02' });
    expect(draftAssignment('a1', hired, pj, sme)).toEqual({ id: 'a1', personId: 'p1', projectId: 'pj', role: 'member', start: '', end: '', rate: 0, fundSource: 'inKind' });
    expect(draftAssignment('a1', hired, { ...pj, announceDate: '2026-03-02' }, sme).fundSource).toBe('cashNewHire');
    expect(draftAssignment('a1', hired, { ...pj, announceDate: '2026-03-02' }, { ...sme, size: 'large' }).fundSource).toBe('inKind');
  });

  it('빠른 선택: [과제 시작부터] [입사월부터] [이번 달부터] / [과제 종료까지] [퇴사월까지]', () => {
    const p = person({ id: 'p1', hireDate: '2025-12-22', resignDate: '2027-06-30' });
    expect(quickStarts(p, pj, NOW)).toEqual([
      { label: '과제 시작부터', value: '2026-04' },
      { label: '입사월부터', value: '2025-12' },
      { label: '이번 달부터', value: '2026-12' },
    ]);
    expect(quickEnds(p, pj)).toEqual([
      { label: '과제 종료까지', value: '2027-12' },
      { label: '퇴사월까지', value: '2027-06' },
    ]);
    expect(quickEnds(person({ id: 'x' }), pj)).toEqual([{ label: '과제 종료까지', value: '2027-12' }]);
  });

  it('과제 전체 기간 · 참여 역할이면 과제 기간을 따라가는 배정 (재원은 보지 않음)', () => {
    const a = { id: 'a1', personId: 'p1', projectId: 'pj', role: 'member' as const, start: '2026-04', end: '2027-12', rate: 30, fundSource: 'inKind' as const };
    expect(isDefaultAssignment(a, pj)).toBe(true);
    expect(isDefaultAssignment({ ...a, fundSource: 'cashNewHire' }, pj)).toBe(true);
    expect(isDefaultAssignment({ ...a, start: '2026-05' }, pj)).toBe(false);
    expect(isDefaultAssignment({ ...a, role: 'PI' }, pj)).toBe(false);
  });
});

describe('입력 해석', () => {
  it('참여율: 빈칸 null, 0~100·소수 둘째 자리, 그 외 undefined', () => {
    expect(parseRate('')).toBeNull();
    expect(parseRate(' 50 ')).toBe(50);
    expect(parseRate('33.33')).toBe(33.33);
    expect(parseRate('12.')).toBe(12);
    expect(parseRate('100')).toBe(100);
    for (const bad of ['101', '1.234', '-1', 'abc', '1e2']) expect(parseRate(bad)).toBeUndefined();
  });

  it('입사·퇴사일: YYYY-MM이면 입사 1일·퇴사 말일, YYYY-MM-DD는 그대로', () => {
    expect(normalizeDateInput('2026-03', 'start')).toBe('2026-03-01');
    expect(normalizeDateInput('2028-02', 'end')).toBe('2028-02-29');
    expect(normalizeDateInput('2027-02', 'end')).toBe('2027-02-28');
    expect(normalizeDateInput('2026-06-15', 'start')).toBe('2026-06-15');
    expect(normalizeDateInput('2026/06', 'start')).toBe('2026-06-01');
    expect(normalizeDateInput('20260615', 'end')).toBe('2026-06-15');
    expect(normalizeDateInput('2026-02-30', 'end')).toBe('2026-02-30'); // 읽을 수 없으면 쓴 그대로 (저장 때 오류)
  });
});

describe('계산기 표 데이터 = 엔진 값', () => {
  const d = createSampleDataset();
  const r = computeReport(d);
  const g = buildGrid(d, r);

  it('과제·인력·전체 합계를 엔진 값 그대로 사용', () => {
    expect(g.total).toEqual(r.total);
    expect(g.columns.map((c) => c.total)).toEqual(r.projects.map((p) => p.total));
    for (const row of g.rows) {
      expect(row.total).toEqual(r.persons.find((p) => p.personId === row.person.id)?.total ?? { cash: 0, inKind: 0, total: 0 });
    }
    expect(g.isComplete).toBe(r.isComplete);
  });

  it('최대 월 참여율 = personMonths 최댓값 (외부 과제 포함)', () => {
    for (const row of g.rows) {
      const mine = r.personMonths.filter((m) => m.personId === row.person.id).map((m) => m.totalBp);
      expect(row.maxRateBp).toBe(mine.length ? Math.max(...mine) : undefined);
    }
    const lee = g.rows.find((x) => x.person.name === '이예시')!;
    expect(lee.maxRateBp).toBe(11000);
    expect(lee.rateOver.length).toBeGreaterThan(0);
    expect(lee.level).toBe('error');
  });

  it('오류가 난 배정의 칸은 오류 표시, 참고(info)는 색 없음', () => {
    const levels = g.rows.flatMap((row) => row.cells.map((c) => c.level));
    expect(levels.every((l) => l === undefined || l === 'error' || l === 'warning')).toBe(true);
    const pjB = g.columns.find((c) => c.issues.some((i) => i.code === 'CAP_NOT_SET'))!;
    expect(pjB.level).toBeUndefined();
  });
});
