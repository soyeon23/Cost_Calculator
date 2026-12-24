/** 신규 과제 검토의 배정 방식·책임자 지정·여유 남기기 (D81). 부록 8명, 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset, Person } from '../../src/domain/types';
import { withAssumptions } from '../../src/engine/assumptions';
import { fundTypeOf } from '../../src/engine/cost';
import { openSalaryRecord } from '../../src/engine/estimate';
import { computeReview, leadProblem, reviewToProject } from '../../src/engine/projectReview';
import { computeReport } from '../../src/engine/report';
import { parseBackupValue } from '../../src/io/backup';
import { appendixData } from './rateFixture';

/** 가상B 4,800만 · 가상C 3,600만 (원문 테스트), 그 밖은 줄 때만 */
const PAY: Record<string, number> = { B: 48_000_000, C: 36_000_000 };
const data = (pay: Record<string, number> = PAY, over: Partial<Dataset> = {}, patch: (p: Person) => Person = (p) => p): Dataset => ({
  ...appendixData({ persons: (p) => patch({ ...p, salaryHistory: pay[p.id] ? [openSalaryRecord(pay[p.id]!)] : [] }) }),
  company: { size: 'sme', specialistRegistered: true },
  ...over,
});
const scenario = (over: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '신규', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-23T09:00',
  personIds: ['B', 'C'], funds: { B: 'cash', C: 'cash' }, staffing: { kind: 'roles', member: { count: 2, minRate: 10 } }, plan: { method: 'target' }, targetCash: 30_000_000, ...over,
});
const review = (d: Dataset, s: CapacityScenario) => {
  const r = computeReview(d, s);
  return { ...r, rate: (id: string) => r.proposal?.find((x) => x.personId === id)?.rate, target: r.plan?.targets[0] };
};
const won = (annual: number, rate: number) => Math.floor((annual * Math.round(rate * 100)) / 10_000 / 1000) * 1000;
const ALL = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

describe('목표 인건비 맞추기', () => {
  it('현금 3,000만(가상B·C 각 10% 이상, 여유 큰 순): 목표 이하, 0.01%만 더 올려도 넘고, 잔액이 가능한 조합 중 최소', () => {
    for (const targetCash of [30_000_000, 29_123_000, 17_777_000, 41_000_000]) {
      const r = review(data(), scenario({ targetCash }));
      const [b, c] = [r.rate('B')!, r.rate('C')!];
      const got = won(48_000_000, b) + won(36_000_000, c);
      expect(r.target).toEqual({ kind: 'cash', target: targetCash, got });
      expect(got).toBeLessThanOrEqual(targetCash);
      expect(Math.min(b, c)).toBeGreaterThanOrEqual(10);
      expect([b <= 60, c <= 82]).toEqual([true, true]);
      if (got < targetCash) {
        if (b < 60) expect(won(48_000_000, b + 0.01) + won(36_000_000, c)).toBeGreaterThan(targetCash);
        if (c < 82) expect(won(48_000_000, b) + won(36_000_000, c + 0.01)).toBeGreaterThan(targetCash);
      }
      // 모든 조합과 비교
      let best = 0;
      for (let x = 1000; x <= 6000; x++) {
        const rest = targetCash - won(48_000_000, x / 100);
        if (rest < 0) break;
        const y = Math.min(8200, Math.floor(((Math.floor(rest / 1000) + 1) * 1000 * 10_000 - 1) / 36_000_000));
        if (y >= 1000) best = Math.max(best, targetCash - rest + won(36_000_000, y / 100));
      }
      expect(got).toBe(best);
    }
  });
  it('여유 큰 순은 가상C부터, 연봉 높은 순은 가상B부터', () => {
    const room = review(data(), scenario({ targetCash: 20_000_000 }));
    expect([room.rate('B'), room.rate('C')]).toEqual([10.04, 42.17]); // 최소 10%에서 가상C만 올린 뒤, 잔액을 없애려고 0.04%p 주고받음
    const pay = review(data(), scenario({ targetCash: 20_000_000, plan: { method: 'target', order: 'salary' } }));
    expect(pay.rate('B')).toBeGreaterThan(34);
    expect(pay.rate('C')).toBeLessThan(10.2);
    expect([room.target!.got, pay.target!.got]).toEqual([20_000_000, 20_000_000]);
  });
  it('가능액보다 큰 목표: 부족 금액과 원인(인력 부족)', () => {
    const r = review(data(), scenario({ targetCash: 100_000_000 }));
    expect([r.rate('B'), r.rate('C')]).toEqual([60, 82]);
    expect(r.target).toEqual({ kind: 'cash', target: 100_000_000, got: 58_320_000, short: { amount: 41_680_000, reserve: 0, cap: 0, people: 41_680_000 } });
  });
  it('필요 인력만으로 목표를 넘으면 표시, 목표가 비면 최소 참여율 그대로', () => {
    expect(review(data(), scenario({ targetCash: 5_000_000 })).target).toEqual({ kind: 'cash', target: 5_000_000, got: 8_400_000, over: true });
    const none = review(data(), scenario({ targetCash: undefined } as never));
    expect([none.rate('B'), none.rate('C'), none.plan!.targets]).toEqual([10, 10, []]);
  });
  it('현금 목표는 현금인 사람, 현물 목표는 현물인 사람으로. 필요 인원으로 모자라면 사람을 더 넣음', () => {
    const d = data({ ...PAY, E: 60_000_000, H: 40_000_000 });
    const r = review(d, scenario({ personIds: ALL, funds: { E: 'inKind', H: 'inKind' }, targetCash: 50_000_000, targetInKind: 70_000_000, staffing: { kind: 'roles', member: { count: 1, minRate: 10 } } }));
    expect(r.plan).toMatchObject({ extra: 3, cash: 50_000_000, inKind: 70_000_000 });
    expect(r.plan!.targets.map((t) => [t.kind, t.got, t.short])).toEqual([['cash', 50_000_000, undefined], ['inKind', 70_000_000, undefined]]);
  });
  it('인원 추가 허용: 켜면 1명 더 넣어 채우고, 끄면 입력한 1명만으로 채워 나머지는 인력 부족', () => {
    const s = scenario({ targetCash: 50_000_000, staffing: { kind: 'roles', member: { count: 1, minRate: 10 } } });
    const on = review(data(), s);
    expect([on.proposal!.length, on.plan!.extra, on.target!.short]).toEqual([2, 1, undefined]);
    const off = review(data(), { ...s, plan: { method: 'target', noExtra: true } });
    expect(off.proposal).toEqual([{ personId: 'C', role: 'member', rate: 82 }]);
    expect([off.plan!.extra, off.target]).toEqual([0, { kind: 'cash', target: 50_000_000, got: 29_520_000, short: { amount: 20_480_000, reserve: 0, cap: 0, people: 20_480_000 } }]);
    // 책임자만 필요하면 참여연구원을 넣지 않음. 필요 인력을 넣지 않았으면 적용하지 않음
    const lead = review(data(), { ...s, piPersonId: 'B', staffing: { kind: 'roles', pi: { count: 1, minRate: 10 } }, plan: { method: 'target', noExtra: true } });
    expect([lead.proposal!.map((x) => x.personId), lead.target!.short!.people]).toEqual([['B'], 45_200_000]);
    const { staffing: _s, ...free } = s;
    expect(review(data(), { ...free, plan: { method: 'target', noExtra: true } }).target!.short).toBeUndefined();
  });
  it('현금이 모자라면 현물 → 현금으로 바꿀 사람과 금액', () => {
    const d = data({ ...PAY, E: 60_000_000 });
    const r = review(d, scenario({ personIds: ['B', 'C', 'E'], funds: { E: 'inKind' }, targetCash: 70_000_000 }));
    expect(r.target!.short).toMatchObject({ amount: 11_680_000 });
    expect(r.plan!.toCash).toEqual({ personIds: ['E'], gain: 11_680_000, short: 0, inKindLoss: 0 });
    // 신고하지 않은 회사는 현금 근거가 없어 참고도 없음
    expect(review({ ...d, company: { size: 'sme', specialistRegistered: false } }, scenario({ personIds: ['B', 'C', 'E'], targetCash: 70_000_000 })).plan!.toCash).toBeUndefined();
  });
  it('연봉 미입력: 금액에서 빼고 인원 수, 목표를 채우려고 올리지 않음', () => {
    const r = review(data({ B: 48_000_000 }), scenario({ targetCash: 10_000_000 }));
    expect([r.rate('C'), r.plan!.noSalary, r.plan!.cash, r.plan!.people.C!.amount]).toEqual([10, 1, 9_998_000, undefined]); // 48,000,000 × 20.83%, 0.01%는 4,800원
  });
  it('무작위: 목표 이하, 상한·예비 여유를 지키고, 부족 원인의 합 = 부족 금액', () => {
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let k = 0; k < 40; k++) {
      const d = data(Object.fromEntries(ALL.map((id) => [id, 24_000_000 + rand(60) * 1_000_003])));
      const reserve = rand(4) * 60;
      const personCap = [80, 90, 100][rand(3)]!;
      const s = scenario({
        personIds: ALL, funds: Object.fromEntries(ALL.map((id) => [id, rand(2) ? 'cash' : 'inKind'])), staffing: { kind: 'roles', pi: { count: 1, minRate: 10 }, member: { count: 1 + rand(3), minRate: 10 } }, piPersonId: 'E',
        targetCash: rand(120) * 1_000_000 + 1000, targetInKind: rand(120) * 1_000_000 + 1000, margin: { personCap, reserve, limitLast: true }, plan: { method: 'target', ...(rand(2) ? { order: 'salary' as const } : {}), ...(rand(2) ? { raisePI: true as const } : {}) },
      });
      const r = computeReview(d, s);
      for (const t of r.plan!.targets) {
        if (!t.over) expect(t.got).toBeLessThanOrEqual(t.target);
        if (t.short) expect(t.short.reserve + t.short.cap + t.short.people).toBe(t.short.amount);
        if (t.short) expect(Math.min(t.short.reserve, t.short.cap, t.short.people)).toBeGreaterThanOrEqual(0);
      }
      for (const x of r.proposal!) expect(Math.round(x.rate * 100)).toBeLessThanOrEqual(r.persons.find((p) => p.personId === x.personId)!.assignBp);
      const floor = computeReview(d, { ...s, plan: { method: 'target' }, targetCash: 1, targetInKind: 1 }).plan!.after;
      if (floor.reserveShortBp === 0 && r.plan!.extra === 0) expect(r.plan!.after.reserveShortBp).toBe(0);
    }
  });
});

describe('연차별 목표', () => {
  const years = scenario({ start: '2027-07-01', end: '2028-12-31', targetCash: 31_000_000, targetByYear: { 1: { cash: 11_000_000 }, 2: { cash: 20_000_000 } } });
  it('연차마다 그 기간의 금액으로 맞추고, 참여율은 연차마다 따로', () => {
    const r = review(data(), years);
    expect(r.plan!.targets).toEqual([{ year: 1, kind: 'cash', target: 11_000_000, got: 11_000_000 }, { year: 2, kind: 'cash', target: 20_000_000, got: 20_000_000 }]);
    const c = r.proposal!.find((x) => x.personId === 'C')!;
    expect(Object.keys(c.years!)).toEqual(['1', '2']);
    expect(c.rate).toBe(Math.max(...Object.values(c.years!)));
    // 두 연차가 같으면(목표가 작아 모두 최소 참여율) 총 사업기간 참여율 하나로
    const low = review(data(), { ...years, targetByYear: { 1: { cash: 1 }, 2: { cash: 1 } } });
    expect(low.proposal!.find((x) => x.personId === 'B')).toEqual({ personId: 'B', role: 'member', rate: 10 });
  });
  it('과제 만들기·가정으로 포함도 연차별 참여율 그대로, 만든 과제의 연차별 현금이 목표 이하', () => {
    const d = data();
    const r = review(d, years);
    let n = 0;
    const { project, assignments } = reviewToProject(d, years, r.proposal!.map((x) => ({ ...x, fund: 'cash' as const })), { projectId: 'new', newId: () => `n${++n}` });
    const next = { ...d, projects: [...d.projects, project], assignments: [...d.assignments, ...assignments] };
    const cells = computeReport(next).cells.filter((c) => c.projectId === 'new' && fundTypeOf(c.fundSource) === 'cash');
    for (const [year, target] of [[1, 11_000_000], [2, 20_000_000]] as const) {
      const sum = cells.filter((c) => c.projectYear === year).reduce((a, c) => a + c.amount, 0);
      expect(sum).toBeLessThanOrEqual(target);
      expect(sum).toBeGreaterThan(target - 5000);
    }
    const c = r.proposal!.find((x) => x.personId === 'C')!;
    expect(assignments.filter((a) => a.personId === 'C').map((a) => [a.autoYear, a.rate])).toEqual([[1, c.years![1]], [2, c.years![2]]]);
    const saved = { ...years, assumed: r.proposal! };
    const back = parseBackupValue(JSON.parse(JSON.stringify({ ...d, capacityScenarios: [saved] })));
    expect(back.ok && back.data.capacityScenarios![0]).toEqual(saved);
    expect(withAssumptions({ ...d, capacityScenarios: [saved] }).assignments.filter((a) => a.projectId === 'assumed:s' && a.personId === 'C').map((a) => a.rate)).toEqual([c.years![1], c.years![2]]);
  });
});

describe('최소 참여율 · 여유 최대', () => {
  it('최소 참여율 방식은 목표를 넣어도 그대로, 배정 방식이 없는 이전 검토안도 같음', () => {
    const a = review(data(), scenario({ plan: { method: 'min' } }));
    const { plan: _p, ...old } = scenario();
    expect(a.proposal).toEqual([{ personId: 'C', role: 'member', rate: 10 }, { personId: 'B', role: 'member', rate: 10 }]);
    expect(review(data(), old).proposal).toEqual(a.proposal);
  });
  it('여유 최대: 조건에 맞는 사람마다 이번 배정 최대까지, 책임자는 켰을 때만', () => {
    const s = scenario({ personIds: ALL, plan: { method: 'max' }, margin: { personCap: 90 }, piPersonId: 'E', staffing: { kind: 'roles', pi: { count: 1, minRate: 30 }, member: { count: 1, minRate: 20 } } });
    expect(review(data(), s).proposal!.map((x) => [x.personId, x.rate])).toEqual([['E', 30], ['C', 72], ['H', 60], ['B', 50]]);
    expect(review(data(), { ...s, plan: { method: 'max', raisePI: true } }).rate('E')).toBe(90);
  });
});

describe('연구책임자 지정', () => {
  const s = scenario({ personIds: ALL, staffing: { kind: 'roles', pi: { count: 1, minRate: 30 }, member: { count: 3, minRate: 20 } }, plan: { method: 'min' } });
  it('고르기 전에는 책임자 미지정(제안 없음), 고르면 참여연구원에서 빠짐', () => {
    const none = review(data(), s);
    expect([none.verdict!.ok, none.verdict!.lead, none.proposal, none.plan]).toEqual([false, 'unset', undefined, undefined]);
    const r = review(data(), { ...s, piPersonId: 'C' });
    expect(r.proposal!.map((x) => [x.personId, x.role, x.rate])).toEqual([['C', 'PI', 30], ['E', 'member', 20], ['H', 'member', 20], ['B', 'member', 20]]);
  });
  it('정할 수 없는 사람이면 다른 사람으로 바꾸지 않고 이유', () => {
    const lead = (over: Partial<CapacityScenario>, d = data()) => computeReview(d, { ...s, ...over }).verdict!.lead;
    expect(lead({ piPersonId: 'H' })).toBe('limit');
    expect(lead({ piPersonId: 'D' })).toBe('low');
    expect(lead({ piPersonId: 'B', margin: { personCap: 60 } })).toBe('cap');
    expect(lead({ piPersonId: 'Z' })).toBe('missing');
    expect(lead({ piPersonId: 'E' }, data(PAY, {}, (p) => (p.id === 'E' ? { ...p, resignDate: '2026-12-31' } : p)))).toBe('absent');
    expect(lead({ piPersonId: 'E', plan: { method: 'min', piRate: 20 } })).toBe('rateLow');
    expect(lead({ piPersonId: 'B', plan: { method: 'min', piRate: 70 } })).toBe('rateHigh');
    expect(lead({ piPersonId: 'E', plan: { method: 'min', piRate: 45 } })).toBeUndefined();
    expect(leadProblem(computeReview(data(), s).persons.find((p) => p.personId === 'E'), 3000)).toBeUndefined();
  });
  it('목표에는 책임자 금액도 그 지급구분으로 들어가고, 올리는 것은 켰을 때만', () => {
    const t = { ...s, piPersonId: 'B', personIds: ['B', 'C'], staffing: { kind: 'roles', pi: { count: 1, minRate: 30 }, member: { count: 1, minRate: 10 } } as const, plan: { method: 'target' } as const, targetCash: 50_000_000 };
    const r = review(data(), t);
    expect([r.rate('B'), r.rate('C'), r.target!.got]).toEqual([30, 82, 14_400_000 + 29_520_000]);
    const up = review(data(), { ...t, plan: { method: 'target', raisePI: true } });
    expect(up.target!.got).toBeGreaterThan(49_995_000);
    expect(up.rate('B')).toBeGreaterThan(40);
    expect(review(data(), { ...t, piPersonId: 'C', funds: { C: 'inKind' } }).target!.got).toBe(28_800_000); // 현물 책임자는 현금 목표에 안 들어감
  });
});

describe('여유 남기기', () => {
  const s = scenario({ personIds: ALL, piPersonId: 'E', staffing: { kind: 'roles', pi: { count: 1, minRate: 30 }, member: { count: 3, minRate: 20 } }, plan: { method: 'min' }, margin: { personCap: 90 } });
  it('사람별 상한 90%: 가상B(기존 40%)는 이번 배정 최대 50%, 투입 가능은 60% 그대로. 가상D·F는 최소 20%에 못 미침', () => {
    const r = computeReview(data(), s);
    const of = (id: string) => r.persons.find((p) => p.personId === id)!;
    expect([of('B').usableBp, of('B').assignBp]).toEqual([6000, 5000]);
    expect(['D', 'F', 'A'].map((id) => [of(id).assignBp, of(id).reason])).toEqual([[1300, 'cap'], [1500, 'cap'], [0, 'low']]);
    expect(r.verdict!.ok).toBe(true);
    // 사람별 최대 참여율과 둘 중 작은 값
    expect(computeReview(data(), { ...s, maxRates: { B: 35, C: 95 } }).persons.filter((p) => 'BC'.includes(p.personId)).map((p) => p.assignBp)).toEqual([3500, 7200]);
  });
  it('가정으로 포함한 과제까지 더해 상한을 봄', () => {
    const other = scenario({ id: 'o', assumed: [{ personId: 'B', role: 'member', rate: 15 }] });
    const d = withAssumptions({ ...data(), capacityScenarios: [other] }, 's');
    expect(computeReview(d, s).persons.find((p) => p.personId === 'B')).toMatchObject({ usableBp: 4500, assignBp: 3500 });
  });
  it('배정 후 상태: 회사 전체 잔여 401% → 311%, 그중 3책5공 상한 가상G 40%', () => {
    const { after, people } = computeReview(data(), s).plan!;
    expect(after).toEqual({ leftBp: 31_100, blockedBp: 4000, reserveBp: 0, reserveShortBp: 0, busy: { people: 1, added: 0 }, full: { people: 1, added: 0 } });
    expect([people.B, people.G]).toEqual([{ totalBp: 6000, leftBp: 4000, amount: 9_600_000 }, { totalBp: 6000, leftBp: 4000 }]);
  });
  it('예비 여유는 쓸 수 있는 잔여로 판단. 필요 인력만으로 넘으면 막지 않고 모자란 만큼 알림', () => {
    const r = computeReview(data(), { ...s, margin: { personCap: 90, reserve: 300 } });
    expect([r.verdict!.ok, r.plan!.after.reserveShortBp]).toEqual([true, 2900]); // 쓸 수 있는 잔여 271%
  });
  it('회사 예비 여유 300%: 목표를 덜 채우고, 예비 여유 몫과 인력 부족을 나눔', () => {
    // 쓸 수 있는 잔여 361%, 최소 20%를 넣으면 341%, 41%만 더 올릴 수 있음
    const t = scenario({ margin: { reserve: 300 }, targetCash: 100_000_000 });
    const r = review(data(), t);
    expect([r.rate('B'), r.rate('C'), r.plan!.after]).toEqual([10, 51, { leftBp: 34_000, blockedBp: 4000, reserveBp: 30_000, reserveShortBp: 0, busy: { people: 1, added: 0 }, full: { people: 1, added: 0 } }]);
    expect(r.target).toEqual({ kind: 'cash', target: 100_000_000, got: 23_160_000, short: { amount: 76_840_000, reserve: 35_160_000, cap: 0, people: 41_680_000 } });
    // 채울 수 있는 목표면 모두 예비 여유 때문
    expect(review(data(), { ...t, targetCash: 30_000_000 }).target!.short).toEqual({ amount: 6_840_000, reserve: 6_840_000, cap: 0, people: 0 });
    // 상한 90%까지 있으면 상한 몫을 따로
    expect(review(data(), scenario({ margin: { personCap: 90 }, targetCash: 100_000_000 })).target!.short).toEqual({ amount: 50_080_000, reserve: 0, cap: 8_400_000, people: 41_680_000 });
  });
  it('배정하면 동시수행 상한에 닿는 사람은 후순위 (끄면 여유 순)', () => {
    const d = data();
    const four = { ...d, assignments: [...d.assignments, ...['g1', 'g2', 'g3'].map((projectId) => ({ ...d.assignments.find((a) => a.id === 'G-g1')!, id: `C-${projectId}`, personId: 'C', projectId, rate: 1 }))] };
    const pick = (margin: CapacityScenario['margin']) => computeReview(four, scenario({ staffing: { kind: 'roles', member: { count: 1, minRate: 10 } }, plan: { method: 'min' }, margin: margin! }));
    expect(pick({ limitLast: true }).proposal!.map((x) => x.personId)).toEqual(['B']);
    const r = pick({});
    expect(r.proposal!.map((x) => x.personId)).toEqual(['C']);
    expect(r.plan!.after).toMatchObject({ full: { people: 2, added: 1 }, blockedBp: 4000 + 6900 });
  });
  it('제안대로 만들면 참여율·3책5공 경고 없음', () => {
    const d = data();
    const t = scenario({ personIds: ALL, piPersonId: 'E', staffing: s.staffing!, targetCash: 90_000_000, margin: { personCap: 90, limitLast: true } });
    let n = 0;
    const { project, assignments } = reviewToProject(d, t, computeReview(d, t).proposal!, { projectId: 'new', newId: () => `n${++n}` });
    const codes = computeReport({ ...d, projects: [...d.projects, project], assignments: [...d.assignments, ...assignments] }).issues.map((i) => i.code);
    expect(codes.filter((c) => ['RATE_OVER', 'CONCURRENT_OVER', 'PI_OVER'].includes(c))).toEqual([]);
  });
});

it('백업 왕복, 잘못된 값 거절', () => {
  const full = scenario({ plan: { method: 'target', order: 'salary', noExtra: true, raisePI: true, piRate: 35 }, margin: { personCap: 90, reserve: 300, limitLast: true }, maxRates: { B: 30 } });
  const d = { ...data(PAY, {}, (p) => (p.id === 'E' ? { ...p, piCapable: true } : p)), capacityScenarios: [full] };
  const r = parseBackupValue(JSON.parse(JSON.stringify(d)));
  expect(r.ok && [r.data.capacityScenarios, r.data.persons.find((p) => p.id === 'E')!.piCapable]).toEqual([[full], true]);
  for (const bad of [{ margin: { personCap: 120 } }, { plan: { method: 'auto' } }, { targetByYear: { x: { cash: 1 } } }]) expect(parseBackupValue({ ...d, capacityScenarios: [{ ...full, ...bad }] }).ok).toBe(false);
});
