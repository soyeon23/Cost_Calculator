/**
 * 추가 과제 여력: 목표가 가능액보다 클 때 필요한 연봉 인상률 역산 (수정 묶음 A7, D56). 참고치, 실제 데이터는 바꾸지 않는다.
 *
 * - 현금·현물 목표를 따로 본다. 한 사람은 재원 제안에 따라 한쪽에만 들어간다.
 * - 인상 대상: 추가 가능 금액이 있는 사람(고를 수 있음). 잔여가 없는 사람은 올려도 가능액이 늘지 않는다.
 *   연봉 미입력·참여율 미정 인원은 가능액에 없으므로 인원 수만 알린다.
 * - 인상률은 0.01% 단위로, 가능액이 목표 이상이 되는 최솟값. 가능액은 computeCapacity와 같은 계산(반올림 포함)이라 인상률에 따라 줄지 않는다 → 이분 탐색.
 * - 인상은 가상 과제가 시작하는 달부터 적용한다(그 달에서 급여 이력을 나눔). 기존 과제도 그 달부터 계상액이 늘어난다.
 */
import type { CapacityScenario, Dataset, FundType, Person, SalaryRecord, YearMonth } from '../domain/types';
import { compareYm } from '../domain/yearMonth';
import { computeCellsFromData, sumCells, type CostCell } from './aggregate';
import { computeCapacity, type CapacityPerson, type CapacityResult } from './capacity';
import { annualTotal, salaryForMonth } from './cost';
import { OPEN_START_YM } from './estimate';
import { compareLaborCost } from './laborCost';

/** 찾는 범위의 끝: 1,000% (0.01% 단위) */
export const MAX_RAISE_TICKS = 100_000;

export interface RaisedPerson {
  personId: string;
  name: string;
  /** 연봉(기본급 + 포함 항목): 가상 과제에 처음 편성되는 달 기준 */
  salaryBefore: number;
  salaryAfter: number;
  /** 추가 가능 금액 */
  amountBefore: number;
  amountAfter: number;
}

export interface NeededRaiseSide {
  fund: FundType;
  target: number;
  available: number;
  shortage: number;
  /** 필요 인상률(%). 없으면 인상으로 메울 수 없음(대상이 없거나 1,000%로도 모자람) */
  rate?: number;
  /** 인상 후 가능액 */
  after?: number;
  /** 인상 대상 (메울 수 없으면 빈 목록) */
  persons: RaisedPerson[];
  /** 고를 수 있는 사람: 이 재원으로 추가 가능 금액이 있는 사람 */
  candidates: { personId: string; name: string }[];
}

export interface ExistingImpact {
  projectId: string;
  name: string;
  before: number;
  after: number;
  /** 늘어난 연차마다 증가분과 협약 인건비 초과 */
  years: { year: number; delta: number; over?: string; wasOver: boolean }[];
  /** 전체 기간 협약 인건비 초과 */
  overTotal: boolean;
}

export interface NeededRaise {
  sides: NeededRaiseSide[];
  /** 인상해도 추가 가능 금액이 없는 사람 */
  noEffect: { personId: string; name: string }[];
  /** 가능액에서 뺀 인원 수 */
  excluded: { noSalary: number; undecided: number };
  /** 찾은 인상률을 적용했을 때 계상액이 늘어나는 기존 과제 */
  existing: ExistingImpact[];
}

/** 인상률(0.01% 단위 정수)을 month부터 적용한 인력. 앞선 달의 급여는 그대로. 항목마다 원 미만 버림 */
export function raiseFrom(p: Person, month: YearMonth, ticks: number): Person {
  if (ticks === 0 || p.salaryHistory.length === 0) return p;
  const up = (v: number) => Number((BigInt(v) * BigInt(10_000 + ticks)) / 10_000n);
  const raise = (r: SalaryRecord): SalaryRecord => {
    const c = r.components;
    return {
      ...r,
      components: { ...c, baseSalary: up(c.baseSalary), allowances: up(c.allowances), bonus: up(c.bonus), insuranceEmployer: up(c.insuranceEmployer), severanceReserve: up(c.severanceReserve) },
    };
  };
  const current = salaryForMonth(p, month);
  const history = p.salaryHistory.flatMap((r) => {
    if (r !== current) return [compareYm(r.effectiveFrom, month) >= 0 ? raise(r) : r];
    if (r.effectiveFrom === month && !r.openStart) return [raise(r)];
    // 지금 이력을 month에서 나눔. 적용 시작을 정하지 않은 연봉은 앞선 달에도 그대로 적용되게 남긴다
    const { openStart, ...rest } = raise(r);
    const old = compareYm(r.effectiveFrom, month) < 0 ? r : { ...r, effectiveFrom: OPEN_START_YM };
    return [old, { ...rest, effectiveFrom: month }];
  });
  return { ...p, salaryHistory: history };
}

const sideOf = (p: CapacityPerson): FundType => (p.fundSource === 'inKind' ? 'inKind' : 'cash');

/** 목표를 정했고 모자란 재원이 있을 때만 결과가 있다. chosen: 인상 대상으로 고른 사람 (없으면 후보 전체) */
export function computeNeededRaise(data: Dataset, s: CapacityScenario, base: CapacityResult = computeCapacity(data, s), chosen?: ReadonlySet<string>): NeededRaise | undefined {
  const short = (['cash', 'inKind'] as const).flatMap((fund) => {
    const t = base.targets?.[fund];
    return t && t.diff < 0 ? [{ fund, t }] : [];
  });
  const from = base.months[0];
  if (short.length === 0 || !from) return undefined;

  const persons = new Map(data.persons.map((p) => [p.id, p]));
  const ticksOf = new Map<string, number>();
  const sides = short.map(({ fund, t }): NeededRaiseSide => {
    const open = base.persons.filter((p) => sideOf(p) === fund && p.amount > 0);
    const candidates = open.map(({ personId, name }) => ({ personId, name }));
    const list = open.filter((p) => !chosen || chosen.has(p.personId));
    const ids = new Set(list.map((p) => p.personId));
    const head = { fund, target: t.target, available: t.available, shortage: -t.diff, candidates };
    // 대상자만 담아 다시 계산: 금액은 사람마다 따로 반올림하므로 나머지 인원의 금액은 그대로 더하면 된다
    const own = {
      ...data,
      persons: data.persons.filter((p) => ids.has(p.id)),
      assignments: data.assignments.filter((a) => ids.has(a.personId)),
      externalParticipations: data.externalParticipations.filter((x) => ids.has(x.personId)),
    };
    const rest = t.available - list.reduce((n, p) => n + p.amount, 0);
    const at = (ticks: number) => computeCapacity({ ...own, persons: own.persons.map((p) => raiseFrom(p, from, ticks)) }, { ...s, personIds: [...ids] });
    const enough = (ticks: number) => rest + at(ticks).total.total >= t.target;
    if (list.length === 0 || !enough(MAX_RAISE_TICKS)) return { ...head, persons: [] };
    let lo = 0; // 모자람
    let hi = MAX_RAISE_TICKS; // 충분
    // 단순 비율로 어림한 값 가까이에서 시작
    const guess = Math.min(MAX_RAISE_TICKS, Math.ceil((-t.diff / list.reduce((n, p) => n + p.amount, 0)) * 10_000) + 5);
    if (guess < hi && enough(guess)) hi = guess;
    if (hi === guess && guess > 20 && !enough(guess - 20)) lo = guess - 20;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (enough(mid)) hi = mid;
      else lo = mid;
    }
    const raised = at(hi);
    for (const id of ids) ticksOf.set(id, hi);
    return {
      ...head,
      rate: hi / 100,
      after: rest + raised.total.total,
      persons: list.map((p) => {
        const person = persons.get(p.personId)!;
        const month = p.months.find((m) => m.amount > 0)?.month ?? from;
        const annual = (x: Person) => {
          const r = salaryForMonth(x, month);
          return r ? annualTotal(r.components) : 0;
        };
        return {
          personId: p.personId,
          name: p.name,
          salaryBefore: annual(person),
          salaryAfter: annual(raiseFrom(person, from, hi)),
          amountBefore: p.amount,
          amountAfter: raised.persons.find((x) => x.personId === p.personId)!.amount,
        };
      }),
    };
  });

  const undecided = base.persons.filter((p) => p.months.some((m) => m.reason === 'undecided'));
  const noSalary = base.persons.filter((p) => p.amount === 0 && p.months.some((m) => m.reason === 'noSalary'));
  const out = new Set([...undecided, ...noSalary].map((p) => p.personId));
  return {
    sides,
    noEffect: base.persons.filter((p) => p.amount === 0 && !out.has(p.personId)).map(({ personId, name }) => ({ personId, name })),
    excluded: { noSalary: noSalary.length, undecided: undecided.length },
    existing: existingImpact(data, { ...data, persons: data.persons.map((p) => raiseFrom(p, from, ticksOf.get(p.id) ?? 0)) }),
  };
}

/** 기존 과제의 계상액 증가분과 협약 인건비 초과 (늘어난 과제만) */
function existingImpact(before: Dataset, after: Dataset): ExistingImpact[] {
  const [a, b] = [computeCellsFromData(before), computeCellsFromData(after)];
  return before.projects.flatMap((p) => {
    const of = (cells: CostCell[], year?: number) => sumCells(cells.filter((c) => c.projectId === p.id && (year === undefined || c.projectYear === year)));
    const total = { before: of(a).total, after: of(b).total };
    if (total.before === total.after) return [];
    const years = [...p.periods]
      .sort((x, y) => x.year - y.year)
      .flatMap(({ year }) => {
        const [x, y] = [of(a, year), of(b, year)];
        if (x.total === y.total) return [];
        const over = (v: typeof x) => {
          const c = compareLaborCost(p, year, v).over;
          const funds = [c.cash && '현금', c.inKind && '현물'].filter(Boolean).join('·');
          return funds || (c.total ? '합계' : '');
        };
        return [{ year, delta: y.total - x.total, ...(over(y) ? { over: over(y) } : {}), wasOver: over(x) !== '' }];
      });
    return [{ projectId: p.id, name: p.name || p.code || '(과제명 없음)', ...total, years, overTotal: p.laborCostCap !== undefined && total.after > p.laborCostCap }];
  });
}
