/**
 * 기준단가·월별 계상액 계산 (순수 함수, UI 의존 금지)
 *
 * 정밀도 설계
 * - 참여율은 basis point(1% = 100bp) 정수로 변환한다.
 * - 월 계상액 = 연간총액 × bp / (12 × 10000) 이므로, 분모 RAW_DENOMINATOR(120000)를 고정하고
 *   분자(연간총액 × bp)만 bigint로 보관한다. → 월별 금액에 소수가 생겨도 오차 없이 합산 가능.
 * - 원 단위 변환·반올림은 aggregate.ts의 셀(과제 × 인원 × 연차 × 현금/현물) 단위에서 1회만 적용한다.
 */
import type {
  Assignment,
  Dataset,
  FundSource,
  FundType,
  Person,
  Project,
  ProjectPeriod,
  Leave,
  RoundingRule,
  SalaryComponents,
  SalaryRecord,
  YearMonth,
} from '../domain/types';
import { dateToYm, monthRange, ymToIndex } from '../domain/yearMonth';

/** 원 금액의 분모: 12개월 × 10000bp */
export const RAW_DENOMINATOR = 120000n;

/** 1/120000 원 단위의 정확한 금액 */
export type RawAmount = bigint;

export function rateToBp(rate: number): number {
  return Math.round(rate * 100);
}

/** 연간 총액 = 기본급 + 포함 체크된 항목 합 */
export function annualTotal(s: SalaryComponents): number {
  let total = s.baseSalary;
  if (s.include.allowances) total += s.allowances;
  if (s.include.bonus) total += s.bonus;
  if (s.include.insuranceEmployer) total += s.insuranceEmployer;
  if (s.include.severanceReserve) total += s.severanceReserve;
  return total;
}

/** 그 월에 적용되는 급여: effectiveFrom ≤ month 인 이력 중 가장 최근 것 (입력 순서 무관) */
export function salaryForMonth(person: Person, month: YearMonth): SalaryRecord | undefined {
  const idx = ymToIndex(month);
  let best: SalaryRecord | undefined;
  let bestIdx = -1;
  for (const r of person.salaryHistory) {
    const i = ymToIndex(r.effectiveFrom);
    if (i <= idx && i > bestIdx) {
      best = r;
      bestIdx = i;
    }
  }
  return best;
}

/** 월 기준단가(원, 표시용 — 소수 포함 가능). 적용할 급여가 없으면 undefined */
export function monthlyUnitPrice(person: Person, month: YearMonth): number | undefined {
  const r = salaryForMonth(person, month);
  return r === undefined ? undefined : annualTotal(r.components) / 12;
}

/** 월 계상액(정확값). 그 월에 적용되는 급여 사용 */
export function monthlyCostRaw(person: Person, month: YearMonth, rate: number): RawAmount | undefined {
  const r = salaryForMonth(person, month);
  if (r === undefined) return undefined;
  return BigInt(annualTotal(r.components)) * BigInt(rateToBp(rate));
}

/** 입사월 이전 */
export function isBeforeHire(person: Person, month: YearMonth): boolean {
  return ymToIndex(month) < ymToIndex(dateToYm(person.hireDate));
}

/** 퇴사월 다음 달 이후 (퇴사월은 재직으로 본다) */
export function isAfterResign(person: Person, month: YearMonth): boolean {
  return person.resignDate !== undefined && ymToIndex(month) > ymToIndex(dateToYm(person.resignDate));
}

/** 그 월이 속한 휴직 (없으면 undefined) */
export function leaveAt(person: Person, month: YearMonth): Leave | undefined {
  const i = ymToIndex(month);
  return person.leaves.find((l) => ymToIndex(l.start) <= i && i <= ymToIndex(l.end));
}

/** 정확값 → 원(반올림 없음, 표시·디버그용) */
export function rawToWonExact(raw: RawAmount): number {
  return Number(raw) / Number(RAW_DENOMINATOR);
}

/** 정확값 → 원 단위 정수. 반올림 규칙을 적용하는 유일한 지점 */
export function applyRounding(raw: RawAmount, rule: RoundingRule): number {
  const unit = BigInt(rule.unit);
  const den = RAW_DENOMINATOR * unit;
  let units: bigint;
  switch (rule.mode) {
    case 'floor':
      units = raw / den;
      break;
    case 'ceil':
      units = (raw + den - 1n) / den;
      break;
    case 'round':
      // 사사오입(0.5 이상 올림)
      units = (raw * 2n + den) / (den * 2n);
      break;
  }
  return Number(units * unit);
}

/** 재원 → 현금/현물 구분 */
export function fundTypeOf(source: FundSource): FundType {
  return source === 'inKind' ? 'inKind' : 'cash';
}

/** 배정의 현금/현물 구분 (재원은 배정마다 저장, D35) */
export function resolveFundType(assignment: Assignment): FundType {
  return fundTypeOf(assignment.fundSource);
}

export function findPeriod(project: Project, month: YearMonth): ProjectPeriod | undefined {
  const idx = ymToIndex(month);
  return project.periods.find((p) => ymToIndex(p.start) <= idx && idx <= ymToIndex(p.end));
}

/** 월 단위 계상 내역 1행 */
export interface CostLine {
  assignmentId: string;
  personId: string;
  projectId: string;
  month: YearMonth;
  /** 적용된 급여 이력의 시작월 */
  salaryFrom: YearMonth;
  /** 과제 연차 */
  projectYear: number;
  fundType: FundType;
  fundSource: FundSource;
  rateBp: number;
  raw: RawAmount;
}

export type ExcludeReason = 'BEFORE_HIRE' | 'AFTER_RESIGN' | 'ON_LEAVE' | 'OUT_OF_PERIOD' | 'NO_SALARY';

/** 계상에서 빠진 배정 월 1건 (사유는 1개: 입사 전 > 퇴사 후 > 휴직 > 과제 기간 밖 > 급여 없음 순) */
export interface ExcludedMonth {
  assignmentId: string;
  personId: string;
  projectId: string;
  month: YearMonth;
  /** 과제 기간 안이면 연차 */
  projectYear?: number;
  reason: ExcludeReason;
}

type MonthOutcome =
  | { kind: 'line'; line: CostLine }
  | { kind: 'excluded'; excluded: ExcludedMonth };

/** 배정의 각 월을 '계상' 또는 '제외(사유)'로 분류. computeCostLines와 computeExcludedMonths가 공유 */
function classifyMonths(data: Pick<Dataset, 'persons' | 'projects' | 'assignments'>): MonthOutcome[] {
  const persons = new Map(data.persons.map((p) => [p.id, p]));
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  const out: MonthOutcome[] = [];

  for (const a of data.assignments) {
    const person = persons.get(a.personId);
    const project = projects.get(a.projectId);
    if (!person || !project) continue;
    const fundType = resolveFundType(a);
    const fundSource = a.fundSource;
    const rateBp = rateToBp(a.rate);
    const ids = { assignmentId: a.id, personId: person.id, projectId: project.id };

    for (const month of monthRange(a.start, a.end)) {
      const period = findPeriod(project, month);
      const salary = salaryForMonth(person, month);
      const reason: ExcludeReason | undefined = isBeforeHire(person, month)
        ? 'BEFORE_HIRE'
        : isAfterResign(person, month)
          ? 'AFTER_RESIGN'
          : leaveAt(person, month)
            ? 'ON_LEAVE'
            : !period
              ? 'OUT_OF_PERIOD'
              : !salary
                ? 'NO_SALARY'
                : undefined;
      if (reason || !period || !salary) {
        out.push({
          kind: 'excluded',
          excluded: { ...ids, month, ...(period ? { projectYear: period.year } : {}), reason: reason ?? 'NO_SALARY' },
        });
        continue;
      }
      out.push({
        kind: 'line',
        line: {
          ...ids,
          month,
          salaryFrom: salary.effectiveFrom,
          projectYear: period.year,
          fundType,
          fundSource,
          rateBp,
          raw: BigInt(annualTotal(salary.components)) * BigInt(rateBp),
        },
      });
    }
  }
  return out;
}

/**
 * 모든 배정을 월 단위 계상 내역으로 전개한다.
 * 다음 달은 계상하지 않는다(사유는 validate가 보고):
 * - 과제 기간 밖(OUT_OF_PERIOD), 입사월 이전(BEFORE_HIRE), 퇴사월 이후(AFTER_RESIGN),
 *   휴직(ON_LEAVE), 적용할 급여 없음(NO_SALARY)
 * - 존재하지 않는 인력·과제를 참조하는 배정
 */
export function computeCostLines(data: Pick<Dataset, 'persons' | 'projects' | 'assignments'>): CostLine[] {
  return classifyMonths(data).flatMap((o) => (o.kind === 'line' ? [o.line] : []));
}

/** 계상에서 빠진 배정 월 목록 (사유 포함). 계상 월 + 제외 월 = 배정 전체 월 */
export function computeExcludedMonths(data: Pick<Dataset, 'persons' | 'projects' | 'assignments'>): ExcludedMonth[] {
  return classifyMonths(data).flatMap((o) => (o.kind === 'excluded' ? [o.excluded] : []));
}
