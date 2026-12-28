/** 참여율 현황: 기준일의 합계·잔여·3책5공·추가 가능 인건비 (개편 4차 G2 부록, D66). 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { Assignment, ExternalParticipation } from '../../src/domain/types';
import { openSalaryRecord } from '../../src/engine/estimate';
import { computeRateStatus, summarizeRates } from '../../src/engine/rateStatus';
import { assignment, external, preset } from './fixtures';
import { appendixData, TODAY } from './rateFixture';

const at = (d = appendixData(), date = TODAY) => computeRateStatus(d, date);

describe('부록 8명 (기준 시점 2026-12-23)', () => {
  it('합계와 잔여', () => {
    expect([...at()].map(([id, s]) => [id, s.totalBp / 100, s.remainingBp / 100])).toEqual([
      ['A', 99, 1], ['B', 40, 60], ['C', 18, 82], ['D', 77, 23], ['E', 0, 100], ['F', 75, 25], ['G', 60, 40], ['H', 30, 70],
    ]);
  });
  it('3책5공: 가상G 동시수행 5/5, 가상H 책임 3/3', () => {
    const s = at();
    expect(s.get('G')).toMatchObject({ concurrent: 5, maxConcurrent: 5, pi: 0, maxPI: 3, limit: { concurrent: 5 } });
    expect(s.get('H')).toMatchObject({ concurrent: 3, pi: 3, limit: { pi: 3 } });
    expect(s.get('A')!.limit).toBeUndefined();
  });
  it('추가 가능 인건비: 가상B 48,000,000 × 60% → 28,800,000, 연봉이 없으면 없음', () => {
    expect(at().get('B')).toMatchObject({ annual: 48_000_000, amount: 28_800_000 });
    expect(at().get('A')!.amount).toBeUndefined();
  });
  it('합계 줄: 잔여 401% (4.01명), 연봉 있는 1명 28,800,000원, 연봉 없는 7명 341%, 동시수행 상한 1명 40%', () => {
    expect(summarizeRates(at().values())).toEqual({
      people: 8, left: 0, remainingBp: 40_100, withSalary: 1, amount: 28_800_000, noSalary: 7, noSalaryBp: 34_100, limited: { people: 1, remainingBp: 4000, amount: 0 },
      later: { people: 0, remainingBp: 40_100, amount: 28_800_000 },
    });
  });
  it('기준 시점을 바꾸면 그날 진행 중인 과제만: 과제Y가 끝난 2027-09-01', () => {
    const s = at(undefined, '2027-09-01');
    expect(['A', 'B', 'C', 'G'].map((id) => s.get(id)!.remainingBp / 100)).toEqual([36, 70, 100, 50]);
    expect(s.get('G')!.concurrent).toBe(4);
    expect(at(undefined, '2027-08-31').get('A')!.remainingBp).toBe(100);
  });
  it('연차별 참여율 확인 권장: 95% 이상이거나 연차별로 다르게', () => {
    const d = appendixData();
    expect([...at(d)].filter(([, s]) => s.checkYears).map(([id]) => id)).toEqual(['A']);
    const split = d.assignments.flatMap(({ autoSpan: _, ...a }) => (a.id === 'B-x' ? [{ ...a, end: '2026-12' }, { ...a, id: 'z', start: '2027-01', rate: 50 }] : [a]));
    expect(at({ ...d, assignments: split }).get('B')!.checkYears).toBe(true);
  });
});

describe('앞으로 바뀌는 잔여 (D101)', () => {
  const E = (over: (Partial<Assignment> & Pick<Assignment, 'projectId'>)[], ext: Partial<ExternalParticipation>[] = [], people: Parameters<typeof appendixData>[0] = {}) => {
    const d = appendixData(people);
    return at({
      ...d,
      assignments: [...d.assignments, ...over.map((a, i) => assignment({ id: `e${i}`, personId: 'E', ...a }))],
      externalParticipations: ext.map((x) => external({ personId: 'E', ...x })),
    }).get('E')!;
  };
  it("지금 100%, 2027-03부터 80% → drop 20%. 끝나면 다시 늘어나는 것도 steps에", () => {
    const s = E([{ projectId: 'g1', start: '2027-03', end: '2027-10', rate: 80 }]);
    expect(s.remainingBp).toBe(10_000);
    expect(s.steps).toEqual([
      { from: '2027-03-01', remainingBp: 2000, causes: [{ name: '다른과제 g1', fromBp: 0, toBp: 8000 }] },
      { from: '2027-11-01', remainingBp: 10_000, causes: [{ name: '다른과제 g1', fromBp: 8000, toBp: 0 }] },
    ]);
    expect([s.drop, s.lowest]).toEqual([s.steps[0], s.steps[0]]);
  });
  it('늘었다가 원래로 돌아오는 것은 줄어드는 것이 아님, 이어지는 배정과 0%·미정은 바뀐 날이 아님', () => {
    const s = E([
      { projectId: 'g1', start: '2026-01', end: '2026-12', rate: 30 },
      { projectId: 'g2', start: '2027-03', end: '2027-05', rate: 30 },
      { projectId: 'g3', start: '2027-04', end: '2027-05', rate: 0 },
      { projectId: 'h1', start: '2027-04', end: '2027-05', rate: null },
    ]);
    expect(s.steps.map((x) => [x.from, x.remainingBp / 100])).toEqual([['2027-01-01', 100], ['2027-03-01', 70], ['2027-06-01', 100]]);
    expect(s.drop).toBeUndefined();
    const joined = E([{ projectId: 'g1', start: '2026-01', end: '2026-12', rate: 30 }, { projectId: 'g1', start: '2027-01', end: '2028-12', rate: 30 }]);
    expect(joined.steps.map((x) => x.from)).toEqual(['2029-01-01']);
  });
  it('여러 번 줄면 처음(drop)과 가장 낮은 때(lowest), 외부 과제 포함, 금액은 기준일 연봉으로', () => {
    const s = E([{ projectId: 'g1', start: '2027-03', end: '2027-12', rate: 20 }], [{ title: '외부Z', start: '2027-06-16', end: '2027-09', rate: 50 }], { persons: (p) => (p.id === 'E' ? { ...p, salaryHistory: [openSalaryRecord(48_000_000)] } : p) });
    expect([s.drop!.from, s.drop!.remainingBp]).toEqual(['2027-03-01', 8000]);
    expect(s.lowest).toEqual({ from: '2027-06-16', remainingBp: 3000, causes: [{ name: '외부Z', fromBp: 0, toBp: 5000 }], amount: 14_400_000 });
    expect(summarizeRates([s]).later).toEqual({ people: 1, remainingBp: 3000, amount: 14_400_000 });
  });
  it('퇴사 뒤의 변화는 보지 않음', () => {
    expect(E([{ projectId: 'g1', start: '2027-03', end: '2027-12', rate: 80 }], [], { persons: (p) => (p.id === 'E' ? { ...p, resignDate: '2027-02-28' } : p) }).steps).toEqual([]);
  });
  it('무작위: 어느 날의 잔여든 그날을 기준일로 다시 계산한 값과 같음', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    const ym = (i: number) => `${2026 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
    for (let round = 0; round < 40; round++) {
      const d = appendixData();
      const data = { ...d, assignments: d.projects.map((p, i) => { const s = 6 + rnd(24); return assignment({ id: `r${i}`, personId: 'E', projectId: p.id, start: ym(s), end: ym(s + rnd(12)), rate: rnd(41) }); }) };
      const s = at(data).get('E')!;
      for (let i = 12; i < 48; i++) {
        const day = `${ym(i)}-01`;
        expect((s.steps.filter((x) => x.from <= day).at(-1) ?? s).remainingBp).toBe(at(data, day).get('E')!.remainingBp);
      }
    }
  });
});

describe('경계', () => {
  it('상한 초과는 음수 잔여, 금액 0원, 합계 줄에서는 0%', () => {
    const d = { ...appendixData(), externalParticipations: [external({ personId: 'B', start: '2026-01', end: '2026-12', rate: 70 })] };
    const s = at(d).get('B')!;
    expect(s).toMatchObject({ totalBp: 11_000, externalBp: 7000, remainingBp: -1000, amount: 0, concurrent: 3 });
    expect(summarizeRates([s]).remainingBp).toBe(0);
  });
  it('미정은 합계 0%·과제 수 포함, 0%와 미산입 과제는 과제 수 제외', () => {
    const d = appendixData();
    const change = (rate: number | null) => at({ ...d, assignments: d.assignments.map((a) => (a.id === 'G-g1' ? { ...a, rate } : a)) }).get('G')!;
    expect(change(null)).toMatchObject({ totalBp: 5000, undecided: true, concurrent: 5 });
    expect(change(0)).toMatchObject({ totalBp: 5000, undecided: false, concurrent: 4 });
    const off = { ...d, projects: d.projects.map((p) => (p.id === 'g1' ? { ...p, countsTowardLimit: false } : p)) };
    expect(at(off).get('G')).toMatchObject({ totalBp: 6000, concurrent: 4 });
  });
  it('입사 전·퇴사 후·휴직은 합계 줄에서 뺌', () => {
    const d = appendixData({
      persons: (p) =>
        p.id === 'A' ? { ...p, hireDate: '2027-01-01' } : p.id === 'D' ? { ...p, resignDate: '2026-12-22' } : p.id === 'E' ? { ...p, leaves: [{ start: '2026-12', end: '2027-02', type: '육아휴직' }] } : p,
    });
    const s = at(d);
    expect(['A', 'D', 'E', 'B'].map((id) => s.get(id)!.presence)).toEqual(['beforeHire', 'afterResign', 'leave', 'active']);
    expect(summarizeRates(s.values())).toMatchObject({ people: 5, left: 3 });
  });
  it('천 원 미만 버림, 기준일에 적용되는 연봉, 상한은 가장 엄격한 프리셋', () => {
    const d = appendixData({ persons: (p) => (p.id === 'D' ? { ...p, salaryHistory: [openSalaryRecord(50_001_234, '2026-01'), openSalaryRecord(60_000_000, '2027-01')].map((r, i) => (i ? { ...r, openStart: undefined } : r)) as never } : p) });
    expect(at(d).get('D')!.amount).toBe(11_500_000); // 11,500,283.82
    expect(at(d, '2027-01-01').get('D')!.amount).toBe(13_800_000);
    const strict = { ...d, presets: [...d.presets, preset({ id: 's', maxTotalRate: 90, maxConcurrentProjects: 2 })], projects: d.projects.map((p) => (p.id === 'y' ? { ...p, rulePresetId: 's' } : p)) };
    expect(at(strict).get('D')).toMatchObject({ remainingBp: 1300, maxConcurrent: 2, limit: { concurrent: 2 } });
  });
});
