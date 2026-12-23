/**
 * 기준단가·월별 계상액 계산 (순수 함수, UI 의존 금지)
 *
 * 정밀도 설계
 * - 참여율은 basis point(1% = 100bp) 정수로 변환한다.
 * - 월 계상액 = 연간총액 × bp / (12 × 10000) × 그 달 계상 비율.
 *   계상 비율(일할 = 일수/말일, 반월 = 0.5, 한 달 = 1)은 FINE_SCALE(377,580 = 28·29·30·31의 최소공배수)을 분모로 하는 정수 분자다.
 *   그래서 분모 RAW_DENOMINATOR = 120000 × 377580을 고정하고 분자만 bigint로 보관한다 (D37).
 *   월급 1,000만 원만 넣어도 분자가 Number 안전 범위(약 9×10^15)를 넘으므로 모든 중간 계산은 bigint, 원 단위로 바꿀 때만 Number.
 * - 한 달 계상 달의 분자 = 기존(1/120000원 단위) 분자 × 377580 → 일할 입력이 없으면 결과가 이전과 같다.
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
  PartialMonthMode,
  RoundingRule,
  SalaryComponents,
  SalaryRecord,
  YearMonth,
} from '../domain/types';
import { dateToYm, daysInMonth, endDayOf, monthRange, startDayOf, ymOf, ymToIndex } from '../domain/yearMonth';

/** 그 달 계상 비율의 분모: 28·29·30·31의 최소공배수 (어느 달의 일할도 정수 분자) */
export const FINE_SCALE = 377_580n;

/** 원 금액의 분모: 12개월 × 10000bp × FINE_SCALE */
export const RAW_DENOMINATOR = 120000n * FINE_SCALE;

/** 1/RAW_DENOMINATOR 원 단위의 정확한 금액 */
export type RawAmount = bigint;

/**
 * 그 달 계상 비율 (분모 FINE_SCALE인 정수 분자). startDay~endDay = 그 달 안의 계상 시작·종료일 (D37)
 * - 일할: 일수 ÷ 그 달 일수
 * - 반월: 시작일이 1~15일이고 종료일이 16일~말일이면 1개월, 아니면 0.5개월 (같은 달 시작·종료도 같은 규칙)
 * - 한 달: 1개월
 */
export function monthFraction(mode: PartialMonthMode, startDay: number, endDay: number, dim: number): bigint {
  if (endDay < startDay) return 0n;
  switch (mode) {
    case 'full':
      return FINE_SCALE;
    case 'half':
      return startDay <= 15 && endDay >= 16 ? FINE_SCALE : FINE_SCALE / 2n;
    case 'daily':
      return (BigInt(endDay - startDay + 1) * FINE_SCALE) / BigInt(dim);
  }
}

/** 과제에 적용할 반올림 (D38·D47): 과제 설정이 있으면 그 단위·위치·방법(없으면 버림), 없으면 프리셋 규칙 · 셀별 */
export function effectiveRounding(project: Pick<Project, 'roundingOverride'>, preset: { rounding: RoundingRule }): Required<RoundingRule> {
  const o = project.roundingOverride;
  if (o) return { unit: o.unit, mode: o.mode ?? 'floor', position: o.position };
  return { unit: preset.rounding.unit, mode: preset.rounding.mode, position: preset.rounding.position ?? 'cell' };
}

/** 과제의 월 중 계산 방식 (없으면 한 달: 이전 데이터와 같은 결과) */
export const partialMonthOf = (project: Pick<Project, 'partialMonth'>): PartialMonthMode => project.partialMonth ?? 'full';

/** 기간 값(YYYY-MM 또는 YYYY-MM-DD)이 그 달 안에서 시작·끝나는 일. 그 달이 아니면 1일·말일 */
export function dayBounds(month: YearMonth, start: string, end: string): { startDay: number; endDay: number } {
  return {
    startDay: ymOf(start) === month ? startDayOf(start) : 1,
    endDay: ymOf(end) === month ? endDayOf(end) : daysInMonth(month),
  };
}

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

/**
 * 그 월에 적용되는 급여: effectiveFrom ≤ month 인 이력 중 가장 최근 것 (입력 순서 무관).
 * 그런 이력이 없으면 적용 시작을 정하지 않은 연봉(openStart, D50)
 */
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
  return best ?? person.salaryHistory.find((r) => r.openStart);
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
  return BigInt(annualTotal(r.components)) * BigInt(rateToBp(rate)) * FINE_SCALE;
}

/** 입사월 이전. 입사일이 비어 있으면 판정하지 않음 (HIRE_DATE_MISSING 안내, D50) */
export function isBeforeHire(person: Person, month: YearMonth): boolean {
  return person.hireDate !== undefined && ymToIndex(month) < ymToIndex(dateToYm(person.hireDate));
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
  // 정수부는 bigint로 나눠 정밀도 손실 없이, 나머지만 Number
  return Number(raw / RAW_DENOMINATOR) + Number(raw % RAW_DENOMINATOR) / Number(RAW_DENOMINATOR);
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

/**
 * 반올림한 금액이 needed(원) 이하가 되는 가장 큰 정확값 (역산용, D39·D47).
 * u = 단위, N = needed를 단위로 내린 값. 버림: 정확값 < N + u / 올림: ≤ N / 반올림(0.5 이상 올림): < N + u/2
 */
export function maxRawFor(needed: number, rule: Pick<RoundingRule, 'unit' | 'mode'>): RawAmount {
  const unit = BigInt(rule.unit);
  const n = (BigInt(needed) / unit) * unit;
  switch (rule.mode) {
    case 'floor':
      return (n + unit) * RAW_DENOMINATOR - 1n;
    case 'ceil':
      return n * RAW_DENOMINATOR;
    case 'round':
      return ((2n * n + unit) * RAW_DENOMINATOR) / 2n - 1n;
  }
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

/**
 * 계상 달의 계상 비율. 그 달 안의 계상 시작·종료일 = 배정·과제 연차 기간의 일과
 * (일할·반월이면) 입사·퇴사일로 좁힌 범위 (D37, 한 달 방식은 입사월·퇴사월도 전체).
 */
export function costFraction(mode: PartialMonthMode, month: YearMonth, a: Pick<Assignment, 'start' | 'end'>, period: ProjectPeriod, person: Person): bigint {
  if (mode === 'full') return FINE_SCALE;
  const ab = dayBounds(month, a.start, a.end);
  const pb = dayBounds(month, period.start, period.end);
  let startDay = Math.max(ab.startDay, pb.startDay);
  let endDay = Math.min(ab.endDay, pb.endDay);
  if (person.hireDate && dateToYm(person.hireDate) === month) startDay = Math.max(startDay, startDayOf(person.hireDate));
  if (person.resignDate && dateToYm(person.resignDate) === month) endDay = Math.min(endDay, endDayOf(person.resignDate));
  return monthFraction(mode, startDay, endDay, daysInMonth(month));
}

/** 참여율 합계용 그 달 비율: 배정 기간의 일만 본다 (과제 수·같은 날 겹침과 같은 기준, D37) */
export function rateFraction(mode: PartialMonthMode, month: YearMonth, a: Pick<Assignment, 'start' | 'end'>): bigint {
  if (mode === 'full') return FINE_SCALE;
  const b = dayBounds(month, a.start, a.end);
  return monthFraction(mode, b.startDay, b.endDay, daysInMonth(month));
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
  /** 연간 금액(원): 급여 이력의 연간 총액, 출산전후휴가 달은 월 지급액 × 12. raw = base × rateBp × fraction */
  base: bigint;
  /** 그 달 계상 비율 (분모 FINE_SCALE). 한 달 = FINE_SCALE */
  fraction: bigint;
  raw: RawAmount;
  /** 출산전후휴가 달: 급여 대신 휴가의 월 지급액으로 계산 (D36) */
  leavePay?: true;
}

export type ExcludeReason = 'BEFORE_HIRE' | 'AFTER_RESIGN' | 'ON_LEAVE' | 'LEAVE_PAY_MISSING' | 'OUT_OF_PERIOD' | 'NO_SALARY';

/**
 * 계상에서 빠진 배정 월 1건 (사유는 1개: 입사 전 > 퇴사 후 > 휴직 > 과제 기간 밖 > 급여 없음 순).
 * 휴직 자리의 사유는 유형에 따라 ON_LEAVE(육아휴직·병가·기타) 또는 LEAVE_PAY_MISSING(출산전후휴가인데 월 지급액 없음).
 */
export interface ExcludedMonth {
  assignmentId: string;
  personId: string;
  projectId: string;
  month: YearMonth;
  /** 과제 기간 안이면 연차 */
  projectYear?: number;
  reason: ExcludeReason;
}

/** 참여율 미정(rate = null)이라 금액을 계산하지 않은 배정 월 1건. 제외 사유가 있는 달은 ExcludedMonth로 본다 (D50) */
export interface UndecidedMonth {
  assignmentId: string;
  personId: string;
  projectId: string;
  month: YearMonth;
  projectYear: number;
}

type MonthOutcome =
  | { kind: 'line'; line: CostLine }
  | { kind: 'undecided'; undecided: UndecidedMonth }
  | { kind: 'excluded'; excluded: ExcludedMonth };

/** 배정의 각 월을 '계상'·'제외(사유)'·'참여율 미정'으로 분류. computeCostLines·computeExcludedMonths·computeUndecidedMonths가 공유 */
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
    const rateBp = a.rate === null ? undefined : rateToBp(a.rate);
    const ids = { assignmentId: a.id, personId: person.id, projectId: project.id };
    const mode = partialMonthOf(project);

    for (const month of monthRange(a.start, a.end)) {
      const period = findPeriod(project, month);
      const salary = salaryForMonth(person, month);
      const leave = leaveAt(person, month);
      // 출산전후휴가는 계상 가능: 월 지급액이 있으면 그 금액으로 (급여 이력 없어도 됨)
      const paidLeave = leave?.type === '출산전후휴가' && leave.monthlyPay !== undefined ? leave : undefined;
      const reason: ExcludeReason | undefined = isBeforeHire(person, month)
        ? 'BEFORE_HIRE'
        : isAfterResign(person, month)
          ? 'AFTER_RESIGN'
          : leave && !paidLeave
            ? leave.type === '출산전후휴가'
              ? 'LEAVE_PAY_MISSING'
              : 'ON_LEAVE'
            : !period
              ? 'OUT_OF_PERIOD'
              : !salary && !paidLeave
                ? 'NO_SALARY'
                : undefined;
      if (reason || !period || (!salary && !paidLeave)) {
        out.push({
          kind: 'excluded',
          excluded: { ...ids, month, ...(period ? { projectYear: period.year } : {}), reason: reason ?? 'NO_SALARY' },
        });
        continue;
      }
      if (rateBp === undefined) {
        out.push({ kind: 'undecided', undecided: { ...ids, month, projectYear: period.year } });
        continue;
      }
      const fraction = costFraction(mode, month, a, period, person);
      out.push({
        kind: 'line',
        line: {
          ...ids,
          month,
          // 휴가 달은 급여 이력이 없을 수 있음: 휴가 시작월 (급여 갱신 누락 판정에서는 빠짐)
          salaryFrom: paidLeave ? (salary?.effectiveFrom ?? paidLeave.start) : salary!.effectiveFrom,
          projectYear: period.year,
          fundType,
          fundSource,
          rateBp,
          fraction,
          // 정확값 = 연간 금액 × bp × 계상 비율. 휴가 달은 월 지급액 × 12를 연간 금액으로 본다 (월 지급액 × 참여율과 같음)
          base: BigInt(paidLeave ? paidLeave.monthlyPay! * 12 : annualTotal(salary!.components)),
          raw: BigInt(paidLeave ? paidLeave.monthlyPay! * 12 : annualTotal(salary!.components)) * BigInt(rateBp) * fraction,
          ...(paidLeave ? { leavePay: true as const } : {}),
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

/** 참여율 미정이라 금액을 계산하지 않은 배정 월 목록 (D50) */
export function computeUndecidedMonths(data: Pick<Dataset, 'persons' | 'projects' | 'assignments'>): UndecidedMonth[] {
  return classifyMonths(data).flatMap((o) => (o.kind === 'undecided' ? [o.undecided] : []));
}

/** 계상에서 빠진 배정 월 목록 (사유 포함). 계상 월 + 제외 월 + 참여율 미정 월 = 배정 전체 월 */
export function computeExcludedMonths(data: Pick<Dataset, 'persons' | 'projects' | 'assignments'>): ExcludedMonth[] {
  return classifyMonths(data).flatMap((o) => (o.kind === 'excluded' ? [o.excluded] : []));
}
