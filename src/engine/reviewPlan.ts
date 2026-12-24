/**
 * 신규 과제 검토의 배정 방식 (D81). 순수 함수. 사람마다 넣을 수 있는 참여율은 projectReview.ts가 구해서 넘긴다.
 * - 최소 참여율: 필요 인력만큼 최소 참여율로
 * - 목표 인건비 맞추기: 필요 인력을 최소 참여율로 채운 뒤, 지급구분이 맞는 사람을 우선순위대로 0.01%씩 올림.
 *   그래도 모자라면 조건에 맞는 사람을 더 넣음. 결과는 목표 이하이고 누구도 0.01%를 더 올릴 수 없음.
 *   마지막에 두 사람을 조금(최대 1%p) 주고받아 잔액을 더 줄임
 * - 여유 최대: 조건에 맞는 사람마다 '이번 배정 최대'까지
 * - 책임자는 사용자가 고른 사람만. '책임자도 올리기'를 켰을 때만 올림
 * - 회사 예비 여유 = 배정 후 '쓸 수 있는 잔여'(동시수행 상한에 닿는 사람의 잔여는 뺌)가 이 값 아래로 내려가지 않게.
 *   목표를 채울 때만 멈추고, 필요 인력만으로 넘으면 알리기만 함
 * 구간(seg) = 기간 전체 하나, 연차별 목표면 연차마다 하나.
 */
import type { ReviewStaffing, RoundingRule } from '../domain/types';
import { applyRounding, maxRawFor, rateToBp } from './cost';
import type { FundKind } from './fundKind';

export interface PlanSeg {
  /** 이 구간에 참여할 수 있는 달이 있음 */
  active: boolean;
  /** 상한까지 남은 참여율 (투입 가능) */
  usableBp: number;
  /** 사람별 상한까지 적용한 이번 배정 최대 */
  assignBp: number;
  /** 기존 + 가정 과제 합이 가장 큰 날의 값 */
  usedBp: number;
  /** 참여율 1bp의 금액(정확값). 없으면 연봉 미입력 */
  perBp?: bigint;
  /** 이미 동시수행 상한 / 이번 과제를 더하면 상한에 닿음 */
  limited: boolean;
  wouldLimit: boolean;
}

export interface PlanPerson {
  id: string;
  /** 참여연구원으로 넣을 수 있음 (대상 인원, 최소 참여율 충족) */
  canMember: boolean;
  fund: FundKind;
  /** 우선순위 '연봉 높은 순'에 쓰는 연간 금액 */
  annual: number;
  assignBp: number;
  segs: PlanSeg[];
}

export interface PlanTarget {
  seg: number;
  kind: FundKind;
  amount: number;
}

export interface PlanOptions {
  method: 'min' | 'target' | 'max';
  order: 'room' | 'salary';
  staffing?: ReviewStaffing;
  /** 고른 책임자와 시작 참여율. 정할 수 없으면 없음 */
  lead?: { id: string; bp: number };
  raiseLead: boolean;
  /** 목표가 모자랄 때 필요 인원보다 더 넣지 않음 (필요 인력을 넣었을 때만 적용) */
  noExtra?: boolean;
  limitLast: boolean;
  reserveBp: number;
  targets: PlanTarget[];
  rounding: RoundingRule;
}

export interface PlanRun {
  /** 배정한 사람 → 구간마다 참여율(bp). 넣은 순서 */
  rates: Map<string, number[]>;
  /** 필요 인력에 모자란 참여연구원 수 / 총 필요 참여율 */
  short: { member: number; rateBp: number };
  /** 필요 인원보다 더 넣은 참여연구원 수 */
  extra: number;
  /** 목표마다 채운 금액. done = 0.01%만 더 올려도 목표를 넘음(잔액만 남음), over = 필요 인력만으로 목표를 넘음 */
  targets: (PlanTarget & { got: number; done: boolean; over: boolean })[];
}

const TUNE_BP = 100;

const seg = (p: PlanPerson, i: number) => p.segs[i]!;
const rateOf = (rates: ReadonlyMap<string, number[]>, p: PlanPerson, i: number) => rates.get(p.id)?.[i] ?? 0;
export const present = (p: PlanPerson) => p.segs.some((x) => x.active);

/** 배정 후 동시수행 상한에 닿아 있는지 */
export const blockedAfter = (p: PlanPerson, rates: ReadonlyMap<string, number[]>) => p.segs.some((x, i) => x.active && (rateOf(rates, p, i) > 0 ? x.wouldLimit : x.limited));
/** 배정 후 잔여: 가장 빠듯한 구간의 값 */
export const leftAfter = (p: PlanPerson, rates: ReadonlyMap<string, number[]>) => Math.min(...p.segs.flatMap((x, i) => (x.active ? [Math.max(0, x.usableBp - rateOf(rates, p, i))] : [])));
/** 회사 전체에서 새 과제에 쓸 수 있는 배정 후 잔여 (동시수행 상한에 닿은 사람은 뺌) */
export const freeAfter = (all: readonly PlanPerson[], rates: ReadonlyMap<string, number[]>) => all.reduce((n, p) => (present(p) && !blockedAfter(p, rates) ? n + leftAfter(p, rates) : n), 0);

export function runPlan(all: readonly PlanPerson[], o: PlanOptions): PlanRun {
  const count = all[0]?.segs.length ?? 0;
  const rates = new Map<string, number[]>();
  const set = (p: PlanPerson, i: number, bp: number) => {
    const row = rates.get(p.id) ?? Array.from({ length: count }, () => 0);
    row[i] = bp;
    rates.set(p.id, row);
  };
  const fillAll = (p: PlanPerson, bp: number) => p.segs.forEach((x, i) => set(p, i, x.active ? bp : 0));

  const wanted = new Set(o.method === 'target' ? o.targets.map((t) => t.kind) : []);
  const paid = (p: PlanPerson) => p.segs.some((x) => x.perBp !== undefined && x.perBp > 0n);
  // 순서: 동시수행 상한에 닿게 되는 사람은 뒤로 → 목표에 쓸 수 있는 사람 먼저 → 우선순위. 같으면 등록 순
  const last = (p: PlanPerson) => Number(o.limitLast && p.segs.some((x) => x.active && x.wouldLimit));
  const useful = (p: PlanPerson) => Number(wanted.size === 0 || (wanted.has(p.fund) && paid(p)));
  const byOrder = (a: PlanPerson, b: PlanPerson) => last(a) - last(b) || useful(b) - useful(a) || (o.method === 'target' && o.order === 'salary' ? b.annual - a.annual : 0) || b.assignBp - a.assignBp;
  const pool = all.filter((p) => p.canMember && p.id !== o.lead?.id).sort(byOrder);
  const lead = o.lead && all.find((p) => p.id === o.lead!.id);
  if (lead) fillAll(lead, o.lead!.bp);

  // 1. 필요 인력
  const short = { member: 0, rateBp: 0 };
  let required = 0;
  let minBp = 0;
  if (o.staffing?.kind === 'total') {
    let left = Math.round(o.staffing.rate * 100); // 총 필요 참여율은 100%를 넘을 수 있어 rateToBp를 쓰지 않음
    for (const p of pool) {
      if (left <= 0) break;
      const bp = Math.min(left, p.assignBp);
      fillAll(p, bp);
      left -= bp;
      required++;
    }
    short.rateBp = Math.max(0, left);
  } else if (o.staffing?.member) {
    minBp = rateToBp(o.staffing.member.minRate);
    required = Math.min(o.staffing.member.count, pool.length);
    pool.slice(0, required).forEach((p) => fillAll(p, minBp));
    short.member = o.staffing.member.count - required;
  }

  // 2. 여유 최대
  if (o.method === 'max') {
    for (const p of pool) fillAll(p, p.assignBp);
    if (lead && o.raiseLead) fillAll(lead, lead.assignBp);
  }

  // 3. 목표 맞추기: 현금 먼저, 그다음 현물
  const done = o.method === 'target' ? [...o.targets].sort((a, b) => Number(a.kind === 'inKind') - Number(b.kind === 'inKind') || a.seg - b.seg).map((t) => ({ ...t, ...reach(t) })) : [];
  return {
    rates,
    short,
    extra: Math.max(0, pool.filter((p) => rates.has(p.id)).length - required),
    targets: done.sort((a, b) => a.seg - b.seg || Number(a.kind === 'inKind') - Number(b.kind === 'inKind')),
  };

  function reach({ seg: i, kind, amount: goal }: PlanTarget): { got: number; done: boolean; over: boolean } {
    const won = (p: PlanPerson, bp: number) => applyRounding((seg(p, i).perBp ?? 0n) * BigInt(bp), o.rounding);
    const own = all.filter((p) => p.fund === kind);
    const sum = () => own.reduce((n, p) => n + won(p, rateOf(rates, p, i)), 0);
    /** 더 올릴 수 있는 폭: 이번 배정 최대와 회사 예비 여유 */
    const room = (p: PlanPerson) => {
      const now = rateOf(rates, p, i);
      const cap = seg(p, i).assignBp - now;
      if (o.reserveBp === 0 || blockedAfter(p, rates)) return cap;
      const slack = seg(p, i).usableBp - now - leftAfter(p, rates); // 다른 구간이 더 빠듯하면 잔여가 줄지 않음
      return Math.min(cap, slack + Math.max(0, freeAfter(all, rates) - o.reserveBp));
    };
    const ok = (p: PlanPerson) => p.fund === kind && seg(p, i).active && (seg(p, i).perBp ?? 0n) > 0n;
    /** 금액이 limit 이하인 가장 큰 참여율 */
    const maxBp = (p: PlanPerson, limit: number) => Number(maxRawFor(limit, o.rounding) / seg(p, i).perBp!);
    const greedy = (people: readonly PlanPerson[]) => {
      for (const p of people) {
        const now = rateOf(rates, p, i);
        const up = Math.min(room(p), maxBp(p, won(p, now) + goal - sum()) - now);
        if (up > 0) set(p, i, now + up);
      }
    };
    const settled = (people: readonly PlanPerson[]) => sum() === goal || people.some((p) => room(p) >= 1);

    let people = [...(lead && o.raiseLead ? [lead] : []), ...pool.filter((p, n) => n < required || rateOf(rates, p, i) > 0)].filter(ok).sort(byOrder);
    const floors = new Map(people.map((p) => [p.id, rateOf(rates, p, i)]));
    if (sum() > goal) return { got: sum(), done: true, over: true };
    greedy(people);

    // 그래도 모자라면 조건에 맞는 사람을 더 넣음 (다른 연차에 이미 넣은 사람 먼저)
    const more = (o.noExtra && o.staffing ? [] : pool).filter((p) => ok(p) && !people.includes(p)).sort((a, b) => Number(rates.has(b.id)) - Number(rates.has(a.id)));
    for (const p of more) {
      if (settled(people)) break;
      if (people.some((x) => rateOf(rates, x, i) < seg(x, i).assignBp)) break; // 예비 여유에 닿아 멈춤
      const floor = Math.max(1, minBp);
      if (seg(p, i).assignBp < floor) continue;
      const before = new Map([...people, p].map((x) => [x, rateOf(rates, x, i)]));
      const isNew = !rates.has(p.id);
      const undo = () => {
        for (const [x, bp] of before) set(x, i, bp);
        if (isNew) rates.delete(p.id);
      };
      const got = sum();
      for (const x of people) set(x, i, floors.get(x.id)!);
      const free = freeAfter(all, rates);
      set(p, i, floor);
      if (sum() > goal || freeAfter(all, rates) < Math.min(free, o.reserveBp)) {
        undo();
        continue;
      }
      greedy([...people, p]);
      if (sum() <= got) {
        undo();
        continue;
      }
      floors.set(p.id, floor);
      people = [...people, p];
    }
    const finished = settled(people);
    if (finished) tune();
    return { got: sum(), done: finished, over: false };

    /** 잔액 줄이기: 다 올리지 못한 사람과 다른 한 사람이 조금 주고받음 */
    function tune() {
      let rest = goal - sum();
      const partial = people.filter((p) => rateOf(rates, p, i) < seg(p, i).assignBp);
      let best: { a: PlanPerson; b: PlanPerson; x: number; y: number } | undefined;
      const start = freeAfter(all, rates);
      const pairs = partial.slice(0, 1).flatMap((p) => people.filter((q) => q !== p).flatMap((q) => [[p, q], [q, p]] as const));
      for (let x = 1; x <= TUNE_BP && rest > 0; x++) {
        for (const [a, b] of pairs) {
          const [ra, rb] = [rateOf(rates, a, i), rateOf(rates, b, i)];
          if (ra - x < floors.get(a.id)!) continue;
          const others = sum() - won(a, ra) - won(b, rb);
          const y = Math.min(seg(b, i).assignBp, maxBp(b, goal - others - won(a, ra - x))) - rb;
          if (y <= 0) continue;
          const left = goal - others - won(a, ra - x) - won(b, rb + y);
          if (left >= rest) continue;
          set(a, i, ra - x);
          set(b, i, rb + y);
          const allowed = freeAfter(all, rates) >= Math.min(start, o.reserveBp);
          set(a, i, ra);
          set(b, i, rb);
          if (!allowed) continue;
          rest = left;
          best = { a, b, x, y };
        }
      }
      if (best) {
        set(best.a, i, rateOf(rates, best.a, i) - best.x);
        set(best.b, i, rateOf(rates, best.b, i) + best.y);
      }
    }
  }
}
