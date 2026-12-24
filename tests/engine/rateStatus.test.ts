/** 참여율 현황: 기준일의 합계·잔여·3책5공·추가 가능 인건비 (개편 4차 G2 부록, D66). 모두 가상 */
import { describe, expect, it } from 'vitest';
import { openSalaryRecord } from '../../src/engine/estimate';
import { computeRateStatus, summarizeRates } from '../../src/engine/rateStatus';
import { external, preset } from './fixtures';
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
