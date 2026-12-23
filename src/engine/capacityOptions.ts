/**
 * 추가 과제 여력: 가정 반영과 부족할 때 선택지 (fix-batch-2 F4, D44). 모두 참고치, 실제 데이터는 바꾸지 않는다.
 * 모든 값은 데이터·가상 과제를 바꾼 사본으로 computeCapacity를 다시 돌려 얻는다(같은 계산 경로).
 *
 * - 신규 채용: 가정 월급여 · 입사일의 가상 인원 1명을 계산해 1인당 금액을 구하고, 현금 부족액 ÷ 1인당 금액 → 필요 인원(올림).
 *   공고일 기준 신규채용 인정 기간 밖이면 현물이라 현금 부족을 메우지 못함(필요 인원 없음, 안내).
 * - 연봉 인상: 가상 과제 기간에 적용되는 급여 이력의 모든 항목 × (1 + 인상률), 원 미만 버림. 대상은
 *   '가상 과제 시작일 기준 재직자'(기본) · 전체 · 고른 사람. 사용 가능 참여율이 모두 0인 사람은 '효과 없음'.
 * - 시작 시기 조정: 과제 기간 길이를 유지한 채 1·3·6개월 늦춤(연차도 늦춘 기간으로 다시 분할).
 * - 전문연구사업자 신고: 꺼져 있으면, 신고 시 현금 가능으로 바뀌는 금액(현물 계상 가능액) 참고 표시.
 * - 가정 반영: 가상 과제에 넣은 가정(신규 채용 N명 + 연봉 인상)을 모두 넣었을 때의 합계. 본 결과와 따로 보여 준다.
 */
import type { CapacityScenario, Dataset, FundSource, Person, RaiseTarget, SalaryRecord } from '../domain/types';
import { DATE_RE, endDateOf, monthRange, startDateOf, ymOf } from '../domain/yearMonth';
import type { CostSummary } from './aggregate';
import { computeCapacity, scenarioProject, type CapacityResult } from './capacity';
import { isAfterResign, isBeforeHire, salaryForMonth } from './cost';
import { dayAfter, dayBefore } from './split';
import { addMonthsToDate } from './suggest';

export const START_DELAYS = [1, 3, 6] as const;

/** 참여율 재조정은 계산하지 않고 안내만 (명세 F4) */
export const RATE_READJUST_NOTICE = '기존 과제 참여율 재조정: 실제 업무 비중이 바뀐 경우에만 협약변경으로 조정(제73조①제4호 확인)';

export const RAISE_TARGET_LABEL: Record<RaiseTarget, string> = {
  activeAtStart: '가상 과제 시작일 기준 재직자',
  all: '전체',
  selected: '고른 사람',
};

const HIRE_PREFIX = '__hire__';

export interface NewHireOption {
  monthlyPay: number;
  hireDate: string;
  /** 1인당 편성 가능액 (참여율 100%, 입사일부터 과제 종료까지) */
  perPerson: number;
  fundSource: FundSource;
  /** 현금-신규채용으로 인정되는지 (공고일 기준 인정 기간 안 · 중소·중견) */
  cash: boolean;
  /** 현금 부족액을 메우는 데 필요한 인원 (현금이 부족하고 1인당 현금이 있을 때만) */
  needed?: number;
}

export interface RaisePerson {
  personId: string;
  name: string;
  before: number;
  after: number;
  fundSource: FundSource;
  /** 사용 가능 참여율이 모두 0 → 인상 효과 없음 */
  noEffect: boolean;
}

export interface RaiseOption {
  rate: number;
  target: RaiseTarget;
  persons: RaisePerson[];
  /** 인상 후 합계와 늘어난 금액 (현금·현물 따로) */
  total: CostSummary;
  delta: CostSummary;
}

export interface CapacityOptions {
  /** 가상 과제에 신규 채용 가정이 있을 때 */
  newHire?: NewHireOption;
  /** 가상 과제에 연봉 인상 가정이 있을 때 */
  raise?: RaiseOption;
  delays: { months: number; start: string; end: string; total: CostSummary }[];
  /** 전문연구사업자 신고가 꺼져 있을 때: 신고 시 현금 가능으로 바뀌는 금액 */
  specialist?: { cashIfRegistered: number };
  /** 가정 반영(신규 채용 + 연봉 인상)을 모두 넣었을 때 */
  assumed?: { total: CostSummary; delta: CostSummary };
}

const diff = (a: CostSummary, b: CostSummary): CostSummary => ({ cash: a.cash - b.cash, inKind: a.inKind - b.inKind, total: a.total - b.total });

/** 가정 신규 채용 인원 (가상 인력). 급여 = 월급여 × 12(기본급), 다른 항목 없음 */
export function hirePersons(n: number, monthlyPay: number, hireDate: string): Person[] {
  const date = DATE_RE.test(hireDate) ? hireDate : startDateOf(hireDate);
  return Array.from({ length: n }, (_, i) => ({
    id: `${HIRE_PREFIX}${i + 1}`,
    name: `신규 채용 ${i + 1}(가정)`,
    position: '(가정)',
    hireDate: date,
    leaves: [],
    salaryHistory: [
      {
        effectiveFrom: ymOf(date),
        components: {
          baseSalary: monthlyPay * 12,
          allowances: 0,
          bonus: 0,
          insuranceEmployer: 0,
          severanceReserve: 0,
          include: { allowances: false, bonus: false, insuranceEmployer: false, severanceReserve: false },
        },
      },
    ],
  }));
}

export const isAssumedHire = (personId: string) => personId.startsWith(HIRE_PREFIX);

/** 인상 대상 사람 id (가상 과제 대상 인력 중) */
export function raiseTargets(data: Pick<Dataset, 'persons'>, s: CapacityScenario, target: RaiseTarget, chosen?: readonly string[]): Set<string> {
  const pj = scenarioProject(s);
  if (pj.periods.length === 0) return new Set();
  const first = ymOf(pj.periods[0]!.start);
  const pick = chosen ? new Set(chosen) : undefined;
  return new Set(
    data.persons
      .filter((p) => (target === 'activeAtStart' ? !isBeforeHire(p, first) && !isAfterResign(p, first) : target === 'selected' ? !!pick?.has(p.id) : true))
      .map((p) => p.id),
  );
}

/** 연봉 인상을 넣은 사본: 대상자의, 가상 과제 기간에 적용되는 급여 이력의 모든 항목 × (1 + 율), 원 미만 버림 */
export function applyRaise(data: Dataset, s: CapacityScenario, rate: number, ids: Set<string>): Dataset {
  const pj = scenarioProject(s);
  if (pj.periods.length === 0 || rate === 0) return data;
  const months = monthRange(ymOf(pj.periods[0]!.start), ymOf(pj.periods.at(-1)!.end));
  const factor = (v: number) => Math.floor((v * (10000 + Math.round(rate * 100))) / 10000);
  return {
    ...data,
    persons: data.persons.map((p) => {
      if (!ids.has(p.id)) return p;
      const used = new Set<SalaryRecord>(months.map((m) => salaryForMonth(p, m)).filter((r): r is SalaryRecord => r !== undefined));
      return {
        ...p,
        salaryHistory: p.salaryHistory.map((r) => {
          if (!used.has(r)) return r;
          const c = r.components;
          return {
            ...r,
            components: {
              ...c,
              baseSalary: factor(c.baseSalary),
              allowances: factor(c.allowances),
              bonus: factor(c.bonus),
              insuranceEmployer: factor(c.insuranceEmployer),
              severanceReserve: factor(c.severanceReserve),
            },
          };
        }),
      };
    }),
  };
}

/** 과제 기간 길이를 유지한 채 n개월 늦춘 기간 (YYYY-MM-DD) */
export function delayPeriod(start: string, end: string, n: number): { start: string; end: string } {
  const s = addMonthsToDate(startDateOf(start), n);
  const e = dayBefore(addMonthsToDate(dayAfter(endDateOf(end)), n));
  return { start: s, end: e };
}

export function computeCapacityOptions(data: Dataset, s: CapacityScenario, base: CapacityResult = computeCapacity(data, s)): CapacityOptions {
  const out: CapacityOptions = { delays: [] };
  if (base.months.length === 0) return out;

  // 신규 채용: 1인당 금액은 가상 인원 1명만 대상으로 계산
  if (s.newHire) {
    const [hire] = hirePersons(1, s.newHire.monthlyPay, s.newHire.hireDate);
    const one = computeCapacity({ ...data, persons: [...data.persons, hire!] }, { ...s, personIds: [hire!.id], maxRates: undefined, minRate: undefined });
    const p = one.persons[0];
    const perPerson = p?.amount ?? 0;
    const fundSource = p?.fundSource ?? 'inKind';
    const cash = fundSource !== 'inKind';
    const short = base.targets?.cash && base.targets.cash.diff < 0 ? -base.targets.cash.diff : 0;
    out.newHire = {
      monthlyPay: s.newHire.monthlyPay,
      hireDate: hire!.hireDate!,
      perPerson,
      fundSource,
      cash,
      ...(short > 0 && cash && perPerson > 0 ? { needed: Math.ceil(short / perPerson) } : {}),
    };
  }

  // 연봉 인상
  if (s.raise && s.raise.rate > 0) {
    const ids = raiseTargets(data, s, s.raise.target, s.raise.personIds);
    const raised = computeCapacity(applyRaise(data, s, s.raise.rate, ids), s);
    const before = new Map(base.persons.map((p) => [p.personId, p]));
    out.raise = {
      rate: s.raise.rate,
      target: s.raise.target,
      persons: raised.persons
        .filter((p) => ids.has(p.personId))
        .map((p) => ({
          personId: p.personId,
          name: p.name,
          before: before.get(p.personId)?.amount ?? 0,
          after: p.amount,
          fundSource: p.fundSource,
          noEffect: p.months.every((m) => m.usableBp === 0),
        })),
      total: raised.total,
      delta: diff(raised.total, base.total),
    };
  }

  // 시작 시기 조정
  out.delays = START_DELAYS.map((n) => {
    const d = delayPeriod(s.start, s.end, n);
    return { months: n, ...d, total: computeCapacity(data, { ...s, ...d }).total };
  });

  // 전문연구사업자 신고
  if (!data.company.specialistRegistered && base.total.inKind > 0) out.specialist = { cashIfRegistered: base.total.inKind };

  // 가정 반영 (신규 채용 N명 + 연봉 인상)
  if (s.newHire || (s.raise && s.raise.rate > 0)) {
    let d = data;
    if (s.raise && s.raise.rate > 0) d = applyRaise(d, s, s.raise.rate, raiseTargets(data, s, s.raise.target, s.raise.personIds));
    const hires = s.newHire ? hirePersons(s.newHire.count, s.newHire.monthlyPay, s.newHire.hireDate) : [];
    const withHires: Dataset = { ...d, persons: [...d.persons, ...hires] };
    const personIds = s.personIds ? [...s.personIds, ...hires.map((h) => h.id)] : undefined;
    const total = computeCapacity(withHires, { ...s, ...(personIds ? { personIds } : {}) }).total;
    out.assumed = { total, delta: diff(total, base.total) };
  }
  return out;
}
