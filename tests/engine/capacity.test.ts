/**
 * 추가 과제 여력 (fix-batch-2 F2·F3, D44). 기대값은 docs/fix-batch-2.md 부록 예시 그대로.
 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { CAPACITY_PROJECT_ID, computeCapacity, scenarioProject } from '../../src/engine/capacity';
import { computeReport } from '../../src/engine/report';
import { assignment, dataset, external, person, project, salary } from './fixtures';
import { appendixData, appendixScenario } from './capacityFixture';

const MONTHS = ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'];
const byId = (r: ReturnType<typeof computeCapacity>, id: string) => r.persons.find((p) => p.personId === id)!;

describe('부록 예시', () => {
  const r = computeCapacity(appendixData(), appendixScenario({ targetCash: 15_000_000, targetInKind: 12_000_000 }));

  it('사람별 사용 가능 참여율·금액·재원', () => {
    expect(r.months).toEqual(MONTHS);
    const usable = (id: string) => byId(r, id).months.map((m) => m.usableBp / 100);
    expect(usable('A')).toEqual([0, 0, 0, 0, 0, 0]);
    expect(usable('B')).toEqual([20, 20, 20, 50, 50, 50]);
    expect(usable('C')).toEqual([0, 0, 0, 0, 0, 0]);
    expect(usable('D')).toEqual([20, 20, 20, 20, 20, 20]); // 여유 30%보다 작은 최대 참여율
    expect(usable('E')).toEqual([0, 0, 0, 100, 100, 100]);
    expect(r.persons.map((p) => [p.name, p.amount, p.fundSource])).toEqual([
      ['가상A', 0, 'inKind'],
      ['가상B', 8_400_000, 'inKind'],
      ['가상C', 0, 'inKind'],
      ['가상D', 4_320_000, 'inKind'],
      ['가상E', 9_000_000, 'cashNewHire'],
    ]);
    expect(byId(r, 'D').months[0]!.headroomBp).toBe(3000);
    expect(byId(r, 'C').concurrent).toBe(5);
  });

  it('합계: 현물 12,720,000 / 현금 9,000,000 / 전체 21,720,000, 연차 1개', () => {
    expect(r.total).toEqual({ cash: 9_000_000, inKind: 12_720_000, total: 21_720_000 });
    expect(r.byYear).toEqual([{ year: 1, start: '2027-01', end: '2027-06', total: r.total }]);
  });

  it('월별 여력: 1~3월 각 1,520,000, 4~6월 각 5,720,000', () => {
    expect(r.monthly.map((m) => m.amount)).toEqual([1_520_000, 1_520_000, 1_520_000, 5_720_000, 5_720_000, 5_720_000]);
    expect(r.monthly.reduce((s, m) => s + m.amount, 0)).toBe(r.total.total);
  });

  it('제외: 입사 전 1~3월(가상E), 3책5공(가상C), 여유 0%(가상A)', () => {
    expect(r.excluded.map((g) => [g.reason, g.persons.map((p) => [p.name, p.months.length])])).toEqual([
      ['beforeHire', [['가상E', 3]]],
      ['limit', [['가상C', 6]]],
      ['noHeadroom', [['가상A', 6]]],
    ]);
    expect(byId(r, 'E').months.slice(0, 3).map((m) => m.reason)).toEqual(['beforeHire', 'beforeHire', 'beforeHire']);
  });

  it('목표 현금 15,000,000 → 부족 6,000,000 / 현물 12,000,000 → 남음 720,000', () => {
    expect(r.targets).toEqual({
      cash: { target: 15_000_000, available: 9_000_000, diff: -6_000_000 },
      inKind: { target: 12_000_000, available: 12_720_000, diff: 720_000 },
    });
  });

  it('3책5공 산입을 끄면 가상C도 계산: 40% × 3,000,000 × 6 = 7,200,000 → 현물 19,920,000', () => {
    const off = computeCapacity(appendixData(), appendixScenario({ countsTowardLimit: false }));
    expect(byId(off, 'C').amount).toBe(7_200_000);
    expect(off.total.inKind).toBe(19_920_000);
    expect(off.excluded.map((g) => g.reason)).toEqual(['beforeHire', 'noHeadroom']);
  });

  it('실제 데이터는 그대로 (시뮬레이션), 가상 과제는 실제 보고서에 없음', () => {
    const d = appendixData();
    const before = JSON.stringify(d);
    const report = computeReport(d);
    computeCapacity(d, appendixScenario());
    expect(JSON.stringify(d)).toBe(before);
    expect(computeReport({ ...d, capacityScenarios: [appendixScenario()] }).total).toEqual(report.total);
  });
});

describe('판정 규칙', () => {
  const base = (extra: Partial<Dataset> = {}) =>
    dataset({
      persons: [person({ id: 'p', name: '가상', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(36_000_000) }] })],
      projects: [project({ id: 'x', periods: [{ year: 1, start: '2026-01', end: '2027-12' }] })],
      ...extra,
    });
  const sc = (extra: Partial<CapacityScenario> = {}) => appendixScenario({ maxRates: undefined, ...extra });

  it('여유 < 최소 참여율이면 여유 부족 (여유 0%와 구분)', () => {
    const d = base({ assignments: [assignment({ personId: 'p', projectId: 'x', start: '2027-01', end: '2027-03', rate: 90 })] });
    const r = computeCapacity(d, sc({ minRate: 20 }));
    expect(r.persons[0]!.months.map((m) => m.reason ?? '')).toEqual(['lowHeadroom', 'lowHeadroom', 'lowHeadroom', '', '', '']);
    expect(r.persons[0]!.amount).toBe(3 * 3_000_000);
  });

  it('외부 과제도 여유에서 빼고 과제 수에 셈. 0% 배정은 여유에 영향 없고 과제 수에서도 제외', () => {
    const d = base({
      externalParticipations: [external({ personId: 'p', start: '2027-01', end: '2027-06', rate: 25 })],
      assignments: [assignment({ personId: 'p', projectId: 'x', start: '2027-01', end: '2027-06', rate: 0 })],
    });
    const r = computeCapacity(d, sc());
    expect(r.persons[0]!.months.every((m) => m.usableBp === 7500)).toBe(true);
    expect(r.persons[0]!.concurrent).toBe(1);
  });

  it('연구책임자: 책임 과제가 이미 3개면 3책5공으로 제외, 참여연구원이면 계산', () => {
    const projects = [1, 2, 3].map((n) => project({ id: `x${n}`, periods: [{ year: 1, start: '2026-01', end: '2027-12' }] }));
    const d = base({ projects, assignments: projects.map((p) => assignment({ personId: 'p', projectId: p.id, role: 'PI', start: '2027-01', end: '2027-06', rate: 10 })) });
    expect(computeCapacity(d, sc({ piPersonId: 'p' })).excluded.map((g) => g.reason)).toEqual(['limit']);
    expect(computeCapacity(d, sc()).persons[0]!.months[0]!.usableBp).toBe(7000);
  });

  it('휴직: 육아휴직 달은 제외, 출산전후휴가는 월 지급액으로 계산', () => {
    const d = base();
    d.persons[0]!.leaves = [
      { start: '2027-01', end: '2027-02', type: '육아휴직' },
      { start: '2027-03', end: '2027-03', type: '출산전후휴가', monthlyPay: 1_000_000 },
    ];
    const r = computeCapacity(d, sc());
    expect(r.persons[0]!.months.map((m) => m.reason ?? '')).toEqual(['leave', 'leave', '', '', '', '']);
    expect(r.persons[0]!.months.map((m) => m.amount)).toEqual([0, 0, 1_000_000, 3_000_000, 3_000_000, 3_000_000]);
  });

  it('퇴사 후 달은 제외, 기간 전에 퇴사했거나 기간 뒤 입사면 대상 아님', () => {
    const d = base();
    d.persons.push(
      person({ id: 'gone', resignDate: '2026-12-31', salaryHistory: d.persons[0]!.salaryHistory }),
      person({ id: 'late', hireDate: '2027-07-01', salaryHistory: d.persons[0]!.salaryHistory }),
      person({ id: 'mid', resignDate: '2027-02-15', salaryHistory: d.persons[0]!.salaryHistory }),
    );
    const r = computeCapacity(d, sc());
    expect(r.persons.map((p) => p.personId)).toEqual(['p', 'mid']);
    expect(byId(r, 'mid').months.map((m) => m.reason ?? '')).toEqual(['', '', 'afterResign', 'afterResign', 'afterResign', 'afterResign']);
  });

  it('급여 이력이 없으면 참여율은 보이고 금액은 0원 [급여 없음]', () => {
    const d = base();
    d.persons[0]!.salaryHistory = [];
    const r = computeCapacity(d, sc());
    expect(r.persons[0]!.months.every((m) => m.usableBp === 10000 && m.reason === 'noSalary' && m.amount === 0)).toBe(true);
    expect(r.excluded.map((g) => g.reason)).toEqual(['noSalary']);
  });

  it('대상 인력 지정: 고른 사람만 (없는 id는 무시)', () => {
    const r = computeCapacity(appendixData(), appendixScenario({ personIds: ['B', 'E', 'deleted'] }));
    expect(r.persons.map((p) => p.personId)).toEqual(['B', 'E']);
  });

  it('공고일이 없으면 모두 현물 (신규채용 판정 안 함)', () => {
    const r = computeCapacity(appendixData(), appendixScenario({ announceDate: undefined }));
    expect(r.total).toEqual({ cash: 0, inKind: 21_720_000, total: 21_720_000 });
  });

  it('기간이 잘못되면 빈 결과', () => {
    const r = computeCapacity(appendixData(), appendixScenario({ start: '2027-07-01' }));
    expect([r.persons.length, r.total.total, r.months.length]).toEqual([0, 0, 0]);
  });

  it('새 과제 기본값: 일할, 천 원 · 구간 행별 절사. 연차는 1년 단위 자동 분할', () => {
    const p = scenarioProject(appendixScenario({ partialMonth: undefined, roundingOverride: undefined, start: '2027-01-16', end: '2028-06-30' }));
    expect([p.partialMonth, p.roundingOverride]).toEqual(['daily', { unit: 1000, position: 'row' }]);
    expect(p.periods).toEqual([
      { year: 1, start: '2027-01-16', end: '2028-01-15' },
      { year: 2, start: '2028-01-16', end: '2028-06' },
    ]);
  });
});

describe('교차 확인: 사용 가능 참여율로 실제 과제를 만들면', () => {
  /** 가상 과제를 실제 과제로, 사람별 달마다 사용 가능 참여율 배정 (F6 '채우기'와 같은 결과) */
  function asReal(d: Dataset, s: CapacityScenario): Dataset {
    const r = computeCapacity(d, s);
    const real = { ...r.project, id: 'NEW', code: 'RS-NEW' };
    const assignments = r.persons.flatMap((p) =>
      p.months
        .filter((m) => m.usableBp > 0)
        .map((m) => assignment({ personId: p.personId, projectId: 'NEW', start: m.month, end: m.month, rate: m.usableBp / 100, role: p.pi ? 'PI' : 'member', fundSource: p.fundSource })),
    );
    return { ...d, projects: [...d.projects, real], assignments: [...d.assignments, ...assignments] };
  }

  const cases: [string, Dataset, CapacityScenario][] = [
    ['부록 예시', appendixData(), appendixScenario()],
    ['부록 예시 · 3책5공 미산입', appendixData(), appendixScenario({ countsTowardLimit: false })],
    ['33.33% 배정 3개 (여유 0.01%)', (() => {
      const pj = [1, 2, 3].map((n) => project({ id: `q${n}`, periods: [{ year: 1, start: '2026-01', end: '2027-12' }] }));
      return dataset({
        persons: [person({ id: 'p', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(50_000_000) }] })],
        projects: pj,
        assignments: pj.map((x) => assignment({ personId: 'p', projectId: x.id, start: '2026-01', end: '2027-12', rate: 33.33 })),
      });
    })(), appendixScenario({ maxRates: undefined })],
  ];

  it.each(cases)('%s: 참여율 초과·3책5공 경고 없음, 금액이 여력 계산과 같음', (_n, d, s) => {
    const cap = computeCapacity(d, s);
    const report = computeReport(asReal(d, s));
    const codes = new Set(report.issues.map((i) => i.code));
    for (const c of ['RATE_OVER', 'RATE_OVERLAP_DAY', 'CONCURRENT_OVER', 'PI_OVER'] as const) expect(codes.has(c), c).toBe(false);
    const newCells = report.cells.filter((c) => c.projectId === 'NEW');
    const sum = newCells.reduce((t, c) => t + c.amount, 0);
    // 실제 과제는 달마다 배정 1건(월별 절사와 같은 결과), 여력은 같은 참여율 구간을 묶음: 원 단위 · 월별이면 같은 금액
    expect(sum).toBe(cap.total.total);
    expect(cap.persons.flatMap((p) => p.months).every((m) => m.usableBp >= 0)).toBe(true);
    expect(CAPACITY_PROJECT_ID).not.toBe('NEW');
  });
});
