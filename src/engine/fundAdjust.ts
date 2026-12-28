/**
 * 신규 과제 검토에서 만드는 과제의 끝자리 조정 (D96): 목표 금액에서 남은 금액을 현금·현물마다 고른 한 사람의 금액에 더해 목표와 맞춘다.
 * - 참여율은 그대로 두고 금액만 바꾼다(최종 참여율 방식, D39). 기존 끝자리 조정은 0.01% 단위라 목표 이하 최대까지지만, 이 조정은 원 단위로 정확히 맞춘다.
 * - 더하는 연차: 기간 전체 목표면 그 사람의 계상액이 있는 마지막 연차, 연차별 목표면 모자란 그 연차.
 */
import type { Assignment, CapacityScenario, Dataset, FundType, Project } from '../domain/types';
import { computeCellsFromData, type CostCell } from './aggregate';

export type FundAdjust = NonNullable<Project['fundAdjust']>;
export const FUND_KINDS = ['cash', 'inKind'] as const satisfies readonly FundType[];

/** 연차 순 · 현금 먼저 */
export const fundAdjustList = (x: FundAdjust | undefined): { year: number; kind: FundType; target: number; personId: string }[] =>
  Object.entries(x ?? {}).flatMap(([year, v]) => FUND_KINDS.flatMap((kind) => (v[kind] ? [{ year: Number(year), kind, ...v[kind] }] : [])));

/** 조건에 맞는 조정만 남김. 남은 것이 없으면 undefined */
export function filterFundAdjust(x: FundAdjust | undefined, keep: (a: { year: number; kind: FundType; personId: string }) => boolean): FundAdjust | undefined {
  const out: FundAdjust = {};
  for (const { year, kind, target, personId } of fundAdjustList(x)) if (keep({ year, kind, personId })) out[year] = { ...out[year], [kind]: { target, personId } };
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 그 연차의 끝자리 조정을 뺀 과제 (목표 금액 맞추기 D42). 현금·현물별 조정은 맞추는 재원만 뺌 */
export function withoutYearAdjust(p: Project, year: number, kind: FundType): Project {
  const { finalRateAdjust, fundAdjust, ...rest } = p;
  const total = Object.entries(finalRateAdjust ?? {}).filter(([y]) => Number(y) !== year);
  const funds = filterFundAdjust(fundAdjust, (a) => a.year !== year || a.kind !== kind);
  return { ...rest, ...(total.length > 0 ? { finalRateAdjust: Object.fromEntries(total) } : {}), ...(funds ? { fundAdjust: funds } : {}) };
}

export interface TailGoal {
  /** 연차별 목표면 연차 */
  year?: number;
  target: number;
  got: number;
  /** 목표 − 배정 금액. 음수면 목표를 넘음 */
  gap: number;
}

export interface Tail {
  kind: FundType;
  goals: TailGoal[];
  /** 모자란 금액의 합 (넘은 목표는 빼지 않음) */
  short: number;
  /** 이 재원으로 배정된 사람, 배정 금액이 큰 순 */
  personIds: string[];
  /** 끝자리로 볼 만한 금액: 배정된 사람의 참여율을 1%p씩 올리면 목표를 넘음. 이보다 크면 참여율·인원이 모자란 것이라 기본으로 고르지 않음 */
  small: boolean;
}

/** 끝자리 판단에 쓰는 참여율 폭 (%p) */
const TAIL_RATE = 1;

type Built ={ project: Project; assignments: Assignment[] };

const cellsOf = (d: Dataset, { project, assignments }: Built): CostCell[] =>
  computeCellsFromData({ ...d, projects: [{ ...project, costMethod: 'finalRate' }], assignments, externalParticipations: [] });
const sum = (cells: readonly CostCell[]) => cells.reduce((n, c) => n + c.amount, 0);
const inGoal = (g: { year?: number }) => (c: CostCell) => g.year === undefined || c.projectYear === g.year;

/** 목표가 있는 재원마다 남은 금액과 조정할 수 있는 사람 */
export function tailsOf(d: Dataset, s: CapacityScenario, built: Built): Tail[] {
  if (s.plan?.method !== 'target') return [];
  const cells = cellsOf(d, built);
  const raised = cellsOf(d, { ...built, assignments: built.assignments.map((a) => (a.rate ? { ...a, rate: a.rate + TAIL_RATE } : a)) });
  return FUND_KINDS.flatMap((kind): Tail[] => {
    const wished: { year?: number; target: number }[] = s.targetByYear
      ? built.project.periods.flatMap(({ year }) => (s.targetByYear![year]?.[kind] ? [{ year, target: s.targetByYear![year]![kind]! }] : []))
      : [kind === 'cash' ? s.targetCash : s.targetInKind].flatMap((target) => (target ? [{ target }] : []));
    if (wished.length === 0) return [];
    const mine = cells.filter((c) => c.fundType === kind && c.amount > 0);
    const goals = wished.map((g) => {
      const got = sum(mine.filter(inGoal(g)));
      return { ...g, got, gap: g.target - got };
    });
    const totals = new Map<string, number>();
    for (const c of mine) totals.set(c.personId, (totals.get(c.personId) ?? 0) + c.amount);
    return [
      {
        kind,
        goals,
        short: goals.reduce((n, g) => n + Math.max(0, g.gap), 0),
        personIds: [...totals].sort((a, b) => b[1] - a[1]).map(([id]) => id),
        small: goals.every((g) => g.gap <= 0 || sum(raised.filter((c) => c.fundType === kind && inGoal(g)(c))) > g.target),
      },
    ];
  });
}

export interface TailResult {
  project: Project;
  /** 바뀐 연차와 최종 참여율 (bp) */
  changes: { kind: FundType; year: number; personId: string; added: number; fromBp: number; toBp: number }[];
  /** 조정한 뒤에도 목표보다 모자란 금액 (연봉의 100%를 넘거나 그 연차에 계상액이 없음) */
  left: Record<FundType, number>;
}

/** 고른 사람으로 끝자리를 맞춘 과제. 고르지 않은 재원은 그대로 */
export function applyTail(d: Dataset, tails: readonly Tail[], built: Built, chosen: Partial<Record<FundType, string>>): TailResult {
  const before = cellsOf(d, built);
  const adjust: FundAdjust = {};
  for (const t of tails) {
    const personId = chosen[t.kind];
    if (!personId) continue;
    const ofKind = before.filter((c) => c.fundType === t.kind);
    for (const g of t.goals) {
      if (g.gap <= 0) continue;
      const years = ofKind.filter((c) => c.personId === personId && c.amount > 0 && inGoal(g)(c)).map((c) => c.projectYear);
      if (years.length === 0) continue;
      const year = Math.max(...years);
      adjust[year] = { ...adjust[year], [t.kind]: { target: sum(ofKind.filter((c) => c.projectYear === year)) + g.gap, personId } };
    }
  }
  const project: Project = Object.keys(adjust).length > 0 ? { ...built.project, costMethod: 'finalRate', fundAdjust: adjust } : built.project;
  const after = cellsOf(d, { ...built, project });
  const changes = fundAdjustList(adjust).flatMap(({ year, kind, personId }) => {
    const find = (cells: readonly CostCell[]) => cells.find((c) => c.projectYear === year && c.fundType === kind && c.personId === personId)!;
    const [a, b] = [find(before), find(after)];
    return [{ kind, year, personId, added: b.amount - a.amount, fromBp: a.finalRate!.finalBp, toBp: b.finalRate!.finalBp }];
  });
  const left = { cash: 0, inKind: 0 };
  for (const t of tails) left[t.kind] = t.goals.reduce((n, g) => n + Math.max(0, g.target - sum(after.filter((c) => c.fundType === t.kind && inGoal(g)(c)))), 0);
  return { project, changes, left };
}

/** 기본 조정 인원: 배정 금액이 가장 큰 사람(그 사람으로 맞출 수 없으면 다음 사람). 끝자리가 아니거나 남은 금액이 없으면 없음 */
export function defaultTailPerson(d: Dataset, t: Tail, built: Built): string | undefined {
  if (t.short === 0 || !t.small) return undefined;
  return t.personIds.find((id) => applyTail(d, [t], built, { [t.kind]: id }).left[t.kind] === 0);
}
