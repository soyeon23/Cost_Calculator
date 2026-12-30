/**
 * 신규 과제 검토의 배정 방식 (D81). 순수 함수. 사람마다 넣을 수 있는 참여율은 projectReview.ts가 구해서 넘긴다.
 * - 직접 넣은 배정 참여율(fixedBp, D84): 어느 방식에서든 그 값으로 고정. 최소 참여율 이상이면 필요 인원으로 셈. 나머지 사람만 아래 방식대로
 * - [+ 배정]으로 넣은 사람(include, D104): 필요 인원으로 먼저 세고, 최소 참여율(정하지 않았으면 10%)부터 시작. 목표에 쓸 수 있으면 방식대로 더 올림
 * - 최소로 배정: 필요 인력만큼 최소 참여율로
 * - 목표 금액에 맞춰 배정: 필요 인력을 최소 참여율로 채운 뒤, 지급구분이 맞는 사람을 우선순위대로 0.01%씩 올림.
 *   그래도 모자라면 조건에 맞는 사람을 더 넣음. 결과는 목표 이하이고 누구도 0.01%를 더 올릴 수 없음.
 *   마지막에 두 사람을 조금(최대 1%p) 주고받아 잔액을 더 줄임
 * - '고르게 나눠서'(order = even, D84): 필요 인력을 채운 뒤 대상자 모두를 같은 폭으로 올림. 최대에 닿은 사람은 빼고 나머지를 계속.
 *   모두 0.01%를 더 올리면 목표를 넘을 때 멈춤. 같은 참여율을 지키려고 끝자리 주고받기는 하지 않아 잔액이 조금 남을 수 있음.
 *   동시수행 상한에 닿게 되는 사람은 다른 사람을 모두 올린 뒤
 * - '인원 가장 적게'(order = few, D110): 최대로 넣었을 때의 금액이 큰 사람부터 최대까지. '3책5공이 꽉 차는 사람은 나중에'보다 우선
 * - 최대로 배정: 조건에 맞는 사람마다 '이번 배정 최대'까지
 * - 책임자는 사용자가 고른 사람만. '책임자도 올리기'를 켰을 때만 올림
 * - 회사 예비 여유 = 배정 후 '쓸 수 있는 잔여'(동시수행 상한에 닿는 사람의 잔여는 뺌)가 이 값 아래로 내려가지 않게.
 *   목표를 채울 때만 멈추고, 필요 인력만으로 넘으면 알리기만 함
 * 구간(seg) = 기간 전체 하나, 연차별 목표면 연차마다 하나.
 * 금액(D86) = 사람 × 연차마다 반올림(프리셋, 기본 천 원 미만 버림)한 값의 합. 구간이 기간 전체여도 연차마다 나눠 버린다(segAmount).
 */
import type { ReviewStaffing, RoundingRule } from '../domain/types';
import { applyRounding, maxRawFor } from './cost';
import type { FundKind } from './fundKind';

export interface PlanSeg {
  /** 이 구간에 참여할 수 있는 달이 있음 */
  active: boolean;
  /** 상한까지 남은 참여율 (투입 가능) */
  usableBp: number;
  /** 1인 상한까지 적용한 이번 배정 최대 */
  assignBp: number;
  /** 기존 + 가정 과제 합이 가장 큰 날의 값 */
  usedBp: number;
  /** 참여율 1bp의 금액(정확값). 없으면 연봉 미입력 */
  perBp?: bigint;
  /** perBp를 연차마다 나눈 값. 합 = perBp. 금액은 이 칸마다 반올림 (D86) */
  parts: readonly bigint[];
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
  /** 직접 넣은 배정 참여율. 이번 배정 최대 이하인지는 projectReview.ts가 먼저 확인. 0 = 넣지 않음 */
  fixedBp?: number;
  /** [+ 배정]으로 넣은 사람: 최소 참여율부터 시작해 늘 배정에 넣고, 참여율은 배정 방식대로 (D104) */
  include?: boolean;
  segs: PlanSeg[];
}

export interface PlanTarget {
  seg: number;
  kind: FundKind;
  amount: number;
}

export interface PlanOptions {
  method: 'min' | 'target' | 'max';
  /** few = 인원 가장 적게: 최대로 넣었을 때의 금액이 큰 순 (D110) */
  order: 'room' | 'salary' | 'even' | 'few';
  staffing?: ReviewStaffing;
  /** 참여연구원의 최소 참여율(과제의 최소와 필요 인력 'n% 이상' 중 큰 값). 자동 배정은 0% 또는 이 값 이상 (D99) */
  minBp: number;
  /** 고른 책임자와 시작 참여율. 정할 수 없으면 없음 */
  lead?: { id: string; bp: number };
  raiseLead: boolean;
  /** 목표가 모자랄 때 필요 인원보다 더 넣지 않음 (필요 인력을 넣었을 때만 적용) */
  noExtra?: boolean;
  limitLast: boolean;
  reserveBp: number;
  targets: PlanTarget[];
  rounding: RoundingRule;
  /** 이미 정한 배정에서 시작해 목표까지 올리기만 함 (협약변경 반영 계획, D92). 필요 인력·직접 배정은 이 안에 들어 있음 */
  start?: ReadonlyMap<string, readonly number[]>;
  /** '고르게'에서도 [+ 배정]한 사람을 시작 참여율부터 (안에서만 씀) */
  includeFloor?: boolean;
}

export interface PlanRun {
  /** 배정한 사람 → 구간마다 참여율(bp). 넣은 순서 */
  rates: Map<string, number[]>;
  /** 필요 인력에 모자란 참여연구원 수 / 총 필요 참여율 */
  short: { member: number; rateBp: number };
  /** 필요 인원보다 더 넣은 참여연구원 수 */
  extra: number;
  /** 목표마다 채운 금액. done = 0.01%만 더 올려도 목표를 넘음(잔액만 남음), over = 필요 인력과 직접 배정만으로 목표를 넘음 */
  targets: (PlanTarget & { got: number; done: boolean; over: boolean })[];
}

const TUNE_BP = 100;
/** 최소 참여율이 없는 검토안에서 [+ 배정]한 사람의 시작 참여율 */
const INCLUDE_BP = 1000;

/** 참여율 bp의 금액: 연차마다 반올림한 값의 합 (D86) */
export const segAmount = (x: Pick<PlanSeg, 'parts'>, bp: number, rounding: RoundingRule): number => x.parts.reduce((n, raw) => n + applyRounding(raw * BigInt(bp), rounding), 0);

const seg = (p: PlanPerson, i: number) => p.segs[i]!;
const rateOf = (rates: ReadonlyMap<string, number[]>, p: PlanPerson, i: number) => rates.get(p.id)?.[i] ?? 0;
export const present = (p: PlanPerson) => p.segs.some((x) => x.active);

/** 배정 후 동시수행 상한에 닿아 있는지 */
export const blockedAfter = (p: PlanPerson, rates: ReadonlyMap<string, number[]>) => p.segs.some((x, i) => x.active && (rateOf(rates, p, i) > 0 ? x.wouldLimit : x.limited));
/** 배정 후 잔여: 남은 참여율이 가장 적은 구간의 값 */
export const leftAfter = (p: PlanPerson, rates: ReadonlyMap<string, number[]>) => Math.min(...p.segs.flatMap((x, i) => (x.active ? [Math.max(0, x.usableBp - rateOf(rates, p, i))] : [])));
/** 회사 전체에서 새 과제에 쓸 수 있는 배정 후 잔여 (동시수행 상한에 닿은 사람은 뺌) */
export const freeAfter = (all: readonly PlanPerson[], rates: ReadonlyMap<string, number[]>) => all.reduce((n, p) => (present(p) && !blockedAfter(p, rates) ? n + leftAfter(p, rates) : n), 0);

export function runPlan(all: readonly PlanPerson[], o: PlanOptions): PlanRun {
  const count = all[0]?.segs.length ?? 0;
  const rates = new Map<string, number[]>([...(o.start ?? [])].map(([id, row]) => [id, [...row]]));
  const set = (p: PlanPerson, i: number, bp: number) => {
    const row = rates.get(p.id) ?? Array.from({ length: count }, () => 0);
    row[i] = bp;
    rates.set(p.id, row);
  };
  const fillAll = (p: PlanPerson, bp: number) => p.segs.forEach((x, i) => set(p, i, x.active ? bp : 0));

  const wanted = new Set(o.method === 'target' ? o.targets.map((t) => t.kind) : []);
  const paid = (p: PlanPerson) => p.segs.some((x) => x.perBp !== undefined && x.perBp > 0n);
  // 순서: 동시수행 상한에 닿게 되는 사람은 뒤로 → 목표에 쓸 수 있는 사람 먼저 → 우선순위. 같으면 등록 순
  const last = (p: PlanPerson) => Number(o.limitLast && o.order !== 'few' && p.segs.some((x) => x.active && x.wouldLimit));
  const useful = (p: PlanPerson) => Number(wanted.size === 0 || (wanted.has(p.fund) && paid(p)));
  /** 최대로 넣었을 때의 금액 */
  const most = (p: PlanPerson) => p.segs.reduce((n, x) => n + segAmount(x, x.assignBp, o.rounding), 0);
  const few = o.method === 'target' && o.order === 'few' ? fewest() : undefined;
  const byOrder = (a: PlanPerson, b: PlanPerson) => last(a) - last(b) || useful(b) - useful(a) || (few ? Number(few.has(b.id)) - Number(few.has(a.id)) || most(b) - most(a) : 0) || (o.method === 'target' && o.order === 'salary' ? b.annual - a.annual : 0) || b.assignBp - a.assignBp;
  const pool =all.filter((p) => p.canMember && p.fixedBp === undefined && p.id !== o.lead?.id).sort((a, b) => Number(!!b.include) - Number(!!a.include) || byOrder(a, b));
  const lead = o.lead && all.find((p) => p.id === o.lead!.id);
  if (lead && !o.start) fillAll(lead, o.lead!.bp);
  /** 올릴 책임자: '책임자도 올리기'를 켰고 직접 넣은 값이 없을 때만 */
  const raised = lead && o.raiseLead && lead.fixedBp === undefined ? [lead] : [];
  const fixed = all.filter((p) => p.fixedBp && p.id !== o.lead?.id);
  if (!o.start) fixed.forEach((p) => fillAll(p, p.fixedBp!));

  // 1. 필요 인력: 직접 넣은 사람을 먼저 세고, 모자란 만큼 채움
  const short = { member: 0, rateBp: 0 };
  let required = 0;
  const { minBp } = o;
  /** 직접 넣은 사람 중 필요 인원으로 센 수 */
  let met = 0;
  if (o.start) {
    // 필요 인력은 시작 배정에서 이미 채움
  } else if (o.staffing?.kind === 'total') {
    met = fixed.length;
    let left = Math.round(o.staffing.rate * 100) - fixed.reduce((n, p) => n + p.fixedBp!, 0); // 총 필요 참여율은 100%를 넘을 수 있어 rateToBp를 쓰지 않음
    for (const p of pool) {
      if (left <= 0) break;
      const bp = Math.min(Math.max(left, minBp), p.assignBp);
      fillAll(p, bp);
      left -= bp;
      required++;
    }
    // 마지막 사람을 최소 참여율까지 올려 넘친 만큼, 앞 사람을 최소 참여율까지만 낮춰 합을 맞춤 (D99)
    for (const p of pool.slice(0, Math.max(0, required - 1)).reverse()) {
      if (left >= 0) break;
      const cut = Math.min(-left, Math.max(0, p.assignBp - minBp));
      fillAll(p, p.assignBp - cut);
      left += cut;
    }
    short.rateBp = Math.max(0, left);
  } else if (o.staffing?.member) {
    met = Math.min(o.staffing.member.count, fixed.filter((p) => p.fixedBp! >= minBp).length);
    required = Math.min(o.staffing.member.count - met, pool.length);
    pool.slice(0, required).forEach((p) => fillAll(p, minBp));
    short.member = o.staffing.member.count - met - required;
  }

  // [+ 배정]한 사람. '고르게'인데 최소 참여율이 없으면 다른 사람과 같은 참여율이 되게 0%부터 함께 올림(아래 more)
  const together = (p: PlanPerson) => o.method === 'target' && o.order === 'even' && minBp === 0 && !o.includeFloor && useful(p) === 1 && wanted.size > 0;
  if (!o.start) for (const p of pool) if (p.include && !rates.has(p.id) && !together(p)) fillAll(p, Math.min(minBp || INCLUDE_BP, p.assignBp));

  // 2. 최대로 배정
  if (o.method === 'max') for (const p of [...pool, ...raised]) fillAll(p, p.assignBp);

  // 3. 목표 맞추기: 현금 먼저, 그다음 현물
  const done = o.method === 'target' ? [...o.targets].sort((a, b) => Number(a.kind === 'inKind') - Number(b.kind === 'inKind') || a.seg - b.seg).map((t) => ({ ...t, ...reach(t) })) : [];
  // 목표가 이미 차 있어 함께 올리지 못한 사람: 시작 참여율로 다시 (넣기를 눌렀는데 빠지지 않게)
  if (!o.start && pool.some((p) => p.include && together(p) && !rates.has(p.id))) return runPlan(all, { ...o, includeFloor: true });
  return {
    rates,
    short,
    extra: Math.max(0, fixed.length + pool.filter((p) => rates.has(p.id)).length - met - required),
    targets: done.sort((a, b) => a.seg - b.seg || Number(a.kind === 'inKind') - Number(b.kind === 'inKind')),
  };

  /** 인원 가장 적게: 목표마다 금액이 큰 사람부터 최대로 넣어 채우는 데 꼭 필요한 사람. 필요 인력 자리를 이들로 먼저 채워야 현금·현물 목표가 함께 있을 때도 가장 적음 (D110) */
  function fewest(): Set<string> {
    const ids = new Set<string>();
    const settled = (p: PlanPerson) => (p.id === o.lead?.id && !(o.raiseLead && p.fixedBp === undefined) ? o.lead.bp : p.id === o.lead?.id ? undefined : p.fixedBp);
    for (const t of o.targets) {
      const own = all.filter((p) => p.fund === t.kind);
      const won = (p: PlanPerson) => segAmount(seg(p, t.seg), settled(p) ?? seg(p, t.seg).assignBp, o.rounding);
      let left = t.amount - own.filter((p) => p.id === o.lead?.id || p.fixedBp !== undefined).reduce((n, p) => n + won(p), 0);
      for (const p of own.filter((x) => x.canMember && x.fixedBp === undefined && x.id !== o.lead?.id).sort((a, b) => won(b) - won(a))) {
        if (left <= 0) break;
        ids.add(p.id);
        left -= won(p);
      }
    }
    return ids;
  }

  function reach({ seg: i, kind, amount: goal }: PlanTarget): { got: number; done: boolean; over: boolean } {
    const won = (p: PlanPerson, bp: number) => segAmount(seg(p, i), bp, o.rounding);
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
    /** 금액이 limit 이하인 가장 큰 참여율. 연차가 여럿이면 연차마다 버린 합이라 식으로 구할 수 없어 이분 탐색(이번 배정 최대까지) */
    const maxBp = (p: PlanPerson, limit: number) => {
      const x = seg(p, i);
      if (x.parts.length === 1) return Number(maxRawFor(limit, o.rounding) / x.perBp!);
      let [low, high] = [0, x.assignBp];
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (won(p, mid) <= limit) low = mid;
        else high = mid - 1;
      }
      return low;
    };
    const greedy = (people: readonly PlanPerson[]) => {
      for (const p of people) {
        const now = rateOf(rates, p, i);
        const up = Math.min(room(p), maxBp(p, won(p, now) + goal - sum()) - now);
        if (up > 0) set(p, i, now + up);
      }
    };
    /** 회사 예비 여유를 지키는지. free = 올리기 전의 쓸 수 있는 잔여 (이미 모자라면 더 줄지만 않으면 됨) */
    const holds = (free: number) => freeAfter(all, rates) >= Math.min(free, o.reserveBp);
    /** 고르게: 모두 같은 폭으로 올림. true = 모두 0.01%만 더 올려도 목표를 넘음 */
    const level = (group: readonly PlanPerson[]): boolean => {
      let act = [...group];
      for (;;) {
        const free = freeAfter(all, rates);
        act = act.filter((p) => {
          const now = rateOf(rates, p, i);
          if (now >= seg(p, i).assignBp) return false;
          set(p, i, now + 1);
          const allowed = holds(free);
          set(p, i, now);
          return allowed;
        });
        if (act.length === 0) return sum() === goal;
        const from = act.map((p) => [p, rateOf(rates, p, i)] as const);
        const raise = (x: number) => from.forEach(([p, bp]) => set(p, i, Math.min(seg(p, i).assignBp, bp + x)));
        const top = Math.max(...from.map(([p, bp]) => seg(p, i).assignBp - bp));
        let [low, high] = [0, top];
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          raise(mid);
          if (sum() <= goal && holds(free)) low = mid;
          else high = mid - 1;
        }
        raise(Math.min(top, low + 1));
        const over = sum() > goal;
        raise(low);
        if (over) return true;
        if (low === 0) return false; // 한 명씩은 되지만 함께 올리면 예비 여유를 넘김
      }
    };
    /** 정한 순서대로 올림. true = 끝자리 잔액만 남음 */
    const fill = (people: readonly PlanPerson[]): boolean => {
      if (o.order === 'even') return level(people.filter((p) => !last(p))) || level(people.filter((p) => last(p)));
      greedy(people);
      return sum() === goal || people.some((p) => room(p) >= 1);
    };

    let people = [...raised, ...pool.filter((p, n) => n < required || rateOf(rates, p, i) > 0)].filter(ok).sort(byOrder);
    const floors = new Map(people.map((p) => [p.id, rateOf(rates, p, i)]));
    if (sum() > goal) return { got: sum(), done: true, over: true };

    // 그래도 모자라면 조건에 맞는 사람을 더 넣음 (다른 연차에 이미 넣은 사람 먼저)
    const more = (o.noExtra && o.staffing ? pool.filter((p) => p.include) : pool).filter((p) => ok(p) && !people.includes(p)).sort((a, b) => Number(rates.has(b.id)) - Number(rates.has(a.id)));
    // 고르게는 처음부터 모두 넣고 함께 올림. 후순위인 사람은 아래에서 모자랄 때만
    const joined: PlanPerson[] = [];
    if (o.order === 'even') {
      for (const p of more) {
        if (last(p) || seg(p, i).assignBp < Math.max(1, minBp)) continue;
        const isNew = !rates.has(p.id);
        const free = freeAfter(all, rates);
        set(p, i, minBp);
        if (sum() > goal || !holds(free)) {
          if (isNew) rates.delete(p.id);
          else set(p, i, 0);
          continue;
        }
        if (isNew) joined.push(p);
        floors.set(p.id, minBp);
        people = [...people, p];
      }
    }
    let finished = fill(people);
    for (const p of more) {
      if (people.includes(p)) continue;
      if (finished) break;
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
      if (sum() > goal || !holds(free)) {
        undo();
        continue;
      }
      const reached = fill([...people, p]);
      if (sum() <= got) {
        undo();
        continue;
      }
      finished = reached;
      floors.set(p.id, floor);
      people = [...people, p];
    }
    if (finished && o.order !== 'even') tune();
    for (const p of joined) if (rates.get(p.id)!.every((bp) => bp === 0)) rates.delete(p.id); // 목표가 작아 0%로 남은 사람
    return { got: sum(), done: finished, over: false };

    /** 잔액 줄이기: 다 올리지 못한 사람과 다른 한 사람이 조금 주고받음 */
    function tune() {
      const total = sum();
      let rest = goal - total;
      const partial = people.filter((p) => rateOf(rates, p, i) < seg(p, i).assignBp);
      let best: { a: PlanPerson; b: PlanPerson; x: number; y: number } | undefined;
      const start = freeAfter(all, rates);
      const pairs = partial.slice(0, 1).flatMap((p) => people.filter((q) => q !== p).flatMap((q) => [[p, q], [q, p]] as const));
      for (let x = 1; x <= TUNE_BP && rest > 0; x++) {
        for (const [a, b] of pairs) {
          const [ra, rb] = [rateOf(rates, a, i), rateOf(rates, b, i)];
          if (ra - x < floors.get(a.id)!) continue;
          const others = total - won(a, ra) - won(b, rb);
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
