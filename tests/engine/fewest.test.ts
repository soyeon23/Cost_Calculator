/** 목표를 채우는 최소 인원 (D110). 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { fewestPeople } from '../../src/engine/fewest';
import { computeReview } from '../../src/engine/projectReview';
import { parseBackupValue } from '../../src/io/backup';
import { assignment, dataset, person, project, salary } from './fixtures';

const pay = (won: number) => [{ effectiveFrom: '2020-01', components: salary(won) }];
interface Row {
  id: string;
  annual: number;
  used?: number;
}
const data = (rows: readonly Row[]): Dataset => ({
  ...dataset({
    persons: rows.map((x) => person({ id: x.id, name: `가상${x.id}`, salaryHistory: pay(x.annual) })),
    projects: [project({ id: 'x', name: '기존', periods: [{ year: 1, start: '2027-01', end: '2027-12' }] })],
    assignments: rows.flatMap((x) => (x.used ? [assignment({ personId: x.id, projectId: 'x', start: '2027-01', end: '2027-12', rate: x.used })] : [])),
  }),
  company: { size: 'sme', specialistRegistered: true },
});
const scenario = (over: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '신규', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-28T09:00',
  plan: { method: 'target' }, targetCash: 200_000_000, margin: { personCap: 100, limitLast: true }, minRate: 10, ...over,
});
const cash = (rows: readonly Row[]) => ({ funds: Object.fromEntries(rows.map((x) => [x.id, 'cash' as const])) });
const rates = (d: Dataset, s: CapacityScenario) => Object.fromEntries((fewestPeople(d, s)?.picks ?? []).map((x) => [x.personId, x.rate]));

/** 잔여가 큰 사람(A~C, 연봉 낮음)과 연봉이 높지만 잔여가 적은 사람(D)이 섞임 */
const TEAM: Row[] = [
  { id: 'A', annual: 40_000_000 }, { id: 'B', annual: 40_000_000 }, { id: 'C', annual: 40_000_000 },
  { id: 'D', annual: 100_000_000, used: 70 }, { id: 'E', annual: 80_000_000 }, { id: 'F', annual: 90_000_000, used: 10 },
];

describe('목표를 채우는 최소 인원', () => {
  it('1년 · 현금 2억: 채울 수 있는 금액이 큰 사람부터 최대로 (F 90% 8,100만 + E 100% 8,000만 + 나머지 3,900만)', () => {
    const d = data(TEAM);
    const s = scenario(cash(TEAM));
    expect(rates(d, s)).toEqual({ F: 90, E: 100, A: 97.5 });
    // 지금 방식(여유 큰 순)은 더 많은 사람이 필요
    expect(computeReview(d, s).proposal!.length).toBeGreaterThan(3);
    // 이 구성으로 바꾼 검토안을 계산해도 같은 결과이고 목표를 채움
    const next = computeReview(d, fewestPeople(d, s)!.scenario);
    expect([next.proposal!.length, next.plan!.cash, next.plan!.targets[0]!.short]).toEqual([3, 200_000_000, undefined]);
  });

  it('직접 넣은 참여율·[+ 넣기]는 빼고, 뺀 사람(0%)은 넣지 않음. 원래 검토안은 그대로', () => {
    const s = scenario({ ...cash(TEAM), fixedRates: { A: 20, F: 0 }, includeIds: ['B', 'C'], autoIds: ['C'] });
    const copy = structuredClone(s);
    const r = fewestPeople(data(TEAM), s)!;
    expect(r.picks.map((x) => x.personId)).not.toContain('F');
    expect([r.scenario.fixedRates, r.scenario.includeIds, r.scenario.autoIds, r.scenario.plan!.order]).toEqual([{ F: 0 }, undefined, undefined, 'few']);
    expect(s).toEqual(copy);
  });

  it('책임자는 정한 참여율로 함께 세고, 1인 상한을 지킴', () => {
    const s = scenario({ ...cash(TEAM), staffing: { kind: 'roles', pi: { count: 1, minRate: 10 } }, piPersonId: 'A', fixedRates: { A: 30 }, margin: { personCap: 80 } });
    const r = fewestPeople(data(TEAM), s)!;
    expect(r.picks.find((x) => x.personId === 'A')).toMatchObject({ role: 'PI', rate: 30 });
    expect(Math.max(...r.picks.map((x) => x.rate))).toBeLessThanOrEqual(80);
  });

  it('현금·현물 목표가 함께 있고 필요 인력이 있어도 목표마다 필요한 사람을 먼저 넣음', () => {
    const rows: Row[] = [{ id: 'A', annual: 90_000_000 }, { id: 'B', annual: 80_000_000 }, { id: 'C', annual: 40_000_000 }];
    const s = scenario({ funds: { A: 'cash', B: 'cash', C: 'inKind' }, targetCash: 50_000_000, targetInKind: 20_000_000, staffing: { kind: 'roles', member: { count: 2, minRate: 10 } } });
    expect(Object.keys(rates(data(rows), s)).sort()).toEqual(['A', 'C']);
  });

  it('목표를 못 채우거나 최소라고 말할 수 없는 조건이면 없음', () => {
    const d = data(TEAM);
    const none = (over: Partial<CapacityScenario>) => expect(fewestPeople(d, scenario({ ...cash(TEAM), ...over }))).toBeUndefined();
    none({ targetCash: 900_000_000 });
    none({ targetCash: undefined });
    none({ plan: { method: 'max' } });
    none({ targetByYear: { 1: { cash: 200_000_000 } } });
    none({ margin: { reserve: 100 } });
    none({ staffing: { kind: 'total', rate: 200 } });
  });

  it('무작위: 모든 조합을 따져 본 최소 인원과 같고, 참여율은 최소 이상·최대 이하', () => {
    let seed = 11;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    let checked = 0;
    for (let round = 0; round < 120; round++) {
      const rows = Array.from({ length: 3 + rand(5) }, (_, i): Row => ({ id: `P${i}`, annual: 30_000_000 + rand(80) * 1_000_000, used: rand(10) * 10 }));
      const kinds = rows.map(() => (rand(3) === 0 ? 'inKind' : 'cash') as 'cash' | 'inKind');
      const need = rand(4);
      const goal = { cash: 20_000_000 + rand(200) * 1_000_000, inKind: rand(2) * (10_000_000 + rand(40) * 1_000_000) };
      const s = scenario({
        funds: Object.fromEntries(rows.map((x, i) => [x.id, kinds[i]!])), targetCash: goal.cash, ...(goal.inKind ? { targetInKind: goal.inKind } : {}),
        ...(need ? { staffing: { kind: 'roles' as const, member: { count: need, minRate: 10 } } } : {}),
      });
      const d = data(rows);
      const r = fewestPeople(d, s);
      const most = rows.map((x) => (x.annual / 100) * (100 - (x.used ?? 0)));
      let best = Infinity;
      for (let mask = 1; mask < 1 << rows.length; mask++) {
        const on = rows.map((_, i) => (mask >> i) & 1);
        const n = on.reduce((a, b) => a + b, 0);
        if (n < need) continue;
        const ok = (['cash', 'inKind'] as const).every((k) => {
          const sum = (of: (i: number) => number) => rows.reduce((t, _, i) => t + (on[i] && kinds[i] === k ? of(i) : 0), 0);
          return goal[k] === 0 ? true : sum((i) => most[i]!) >= goal[k] && sum((i) => rows[i]!.annual / 10) <= goal[k];
        });
        if (ok) best = Math.min(best, n);
      }
      if (!r) {
        // 채울 수 있는 조합이 있는데 없다고 하지 않음 (필요 인력의 최소 참여율만으로 목표를 넘는 경우만 예외라 필요 인력이 없을 때 확인)
        if (!need) expect([round, best]).toEqual([round, Infinity]);
        continue;
      }
      checked++;
      expect([round, r.picks.length]).toEqual([round, best]);
      for (const x of r.picks) {
        const used = rows.find((y) => y.id === x.personId)!.used ?? 0;
        expect(x.rate >= 10 && x.rate <= 100 - used).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  it("'인원 가장 적게'로 저장한 검토안을 백업에서 다시 읽음", () => {
    const d = { ...data(TEAM), capacityScenarios: [scenario({ plan: { method: 'target', order: 'few' } })] };
    const r = parseBackupValue(JSON.parse(JSON.stringify(d)));
    expect(r.ok && r.data.capacityScenarios![0]!.plan!.order).toBe('few');
  });
});
