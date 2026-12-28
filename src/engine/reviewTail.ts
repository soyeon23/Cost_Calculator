/**
 * 신규 과제 검토의 끝자리 조정 (D96~D98): 고른 사람(없으면 기본값)으로 맞춘 금액을 검토 결과에 더한다. 순수 함수.
 * 화면(하단 요약 바·연차별 표·사람별 결과)과 엑셀이 같은 결과를 쓰고, 만든 과제의 계상액과도 같다. 참여율은 그대로.
 * 고른 값: 사람 id · '' = 조정 안 함 · 없음 = 기본값(배정 금액이 가장 큰 사람)
 */
import type { CapacityScenario, Dataset } from '../domain/types';
import { applyTail, defaultTailPerson, tailsOf, type Tail, type TailResult } from './fundAdjust';
import type { FundKind } from './fundKind';
import { reviewToProject, type ReviewPick, type ReviewPlan, type ReviewResult, type ReviewTargetResult } from './projectReview';

export type TailPersons = NonNullable<CapacityScenario['tailPersons']>;
export interface TailState {
  tails: Tail[];
  chosen: Partial<Record<FundKind, string>>;
  result: TailResult;
}

/** 이 배정으로 과제를 만들 때 목표 대비 남은 금액과, 고른(또는 기본) 조정 인원으로 맞춘 결과 */
export function tailState(d: Dataset, s: CapacityScenario, picks: readonly ReviewPick[], want: TailPersons | undefined): TailState | undefined {
  if (picks.length === 0) return undefined;
  let n = 0;
  const built = reviewToProject(d, s, picks, { projectId: 'tail-preview', newId: () => `tail-${n++}` });
  const tails = tailsOf(d, s, built);
  const chosen: TailState['chosen'] = {};
  for (const t of tails) {
    const own = want?.[t.kind];
    const id = own === '' || (own !== undefined && t.personIds.includes(own)) ? own : defaultTailPerson(d, t, built);
    if (id && t.short > 0) chosen[t.kind] = id;
  }
  return { tails, chosen, result: applyTail(d, tails, built, chosen) };
}

/** 검토안의 배정 제안에 끝자리 조정을 반영한 결과. 조정할 것이 없으면 결과는 그대로 */
export function reviewWithTail(d: Dataset, s: CapacityScenario, r: ReviewResult): { result: ReviewResult; tail?: TailState } {
  if (!r.plan || !r.proposal) return { result: r };
  const fundOf = new Map(r.persons.map((p) => [p.personId, p.fund]));
  const tail = tailState(d, s, r.proposal.map((x) => ({ ...x, fund: x.fund ?? fundOf.get(x.personId)! })), s.tailPersons);
  if (!tail || tail.result.changes.length === 0) return { result: r, ...(tail ? { tail } : {}) };
  return { result: { ...r, plan: tail.result.changes.reduce(addTail, r.plan) }, tail };
}

type Change = TailResult['changes'][number];

function addTail(plan: ReviewPlan, c: Change): ReviewPlan {
  const bump = <T extends { amount?: number }>(people: Record<string, T>): Record<string, T> => {
    const x = people[c.personId];
    return x?.amount === undefined ? people : { ...people, [c.personId]: { ...x, amount: x.amount + c.added } };
  };
  const add = <T extends Pick<ReviewPlan, 'cash' | 'inKind' | 'years'> & { people: Record<string, { amount?: number }> }>(x: T): T => ({
    ...x,
    [c.kind]: x[c.kind] + c.added,
    people: bump(x.people),
    years: x.years.map((y) => (y.year === c.year ? { ...y, [c.kind]: y[c.kind] + c.added, people: bump(y.people) } : y)),
  });
  const targets = plan.targets.map((t): ReviewTargetResult => {
    if (t.kind !== c.kind || (t.year !== undefined && t.year !== c.year)) return t;
    const { short, ...rest } = t;
    const next = { ...rest, got: t.got + c.added, tail: (t.tail ?? 0) + c.added };
    return short && next.got < t.target ? { ...next, short: cutShort(short, t.target - next.got) } : next;
  });
  const { toCash, amended, ...base } = add(plan);
  return {
    ...base,
    targets,
    tail: { cash: 0, inKind: 0, ...plan.tail, [c.kind]: (plan.tail?.[c.kind] ?? 0) + c.added },
    ...(toCash && targets.some((t) => t.kind === 'cash' && t.short) ? { toCash } : {}),
    // 협약변경 반영 계획에서 참여율이 바뀐 연차는 신청 계획과 금액이 달라 더하지 않음 (D92)
    ...(amended ? { amended: amended.changed.some((x) => x.year === c.year) ? amended : add(amended) } : {}),
  };
}

/** 원인별 부족 금액을 남은 부족에 맞춰 줄임: 인력 부족 → 최소 참여율 → 1인 상한 → 남겨둘 참여율 순. 합 = amount 유지 */
function cutShort(short: NonNullable<ReviewTargetResult['short']>, amount: number) {
  let cut = short.amount - amount;
  const take = (v: number) => {
    const n = Math.min(v, cut);
    cut -= n;
    return v - n;
  };
  const people = take(short.people);
  const min = take(short.min ?? 0);
  const cap = take(short.cap);
  return { amount, people, ...(min > 0 ? { min } : {}), cap, reserve: take(short.reserve) };
}
