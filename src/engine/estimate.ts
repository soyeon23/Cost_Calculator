/**
 * 빠른 추가 인력의 급여 항목 추정 (순수 함수).
 * - 4대보험 기관부담분 = (기본급 + 수당 + 상여) × rules.insuranceEmployerRate, 원 미만 절사
 * - 퇴직급여충당금 = (기본급 + 수당 + 상여) ÷ 12, 원 미만 절사
 * 추정값은 SalaryRecord.estimated에 표시되고, 사용자가 직접 고치면 표시가 빠진다(화면 처리).
 */
import type { EstimatedField, SalaryComponents, SalaryRecord, YearMonth } from '../domain/types';

/** 추정 기준 금액: 기본급 + 수당 + 상여 (포함 체크와 무관) */
export function grossPay(c: SalaryComponents): number {
  return c.baseSalary + c.allowances + c.bonus;
}

/** 요율을 백만분율 정수로 바꿔 bigint로 계산 (부동소수 오차 없음) */
export function estimateInsurance(c: SalaryComponents, rate: number): number {
  const ppm = BigInt(Math.round(rate * 1_000_000));
  return Number((BigInt(grossPay(c)) * ppm) / 1_000_000n);
}

export function estimateSeverance(c: SalaryComponents): number {
  return Math.floor(grossPay(c) / 12);
}

const ESTIMATORS: Record<EstimatedField, (c: SalaryComponents, rate: number) => number> = {
  insuranceEmployer: estimateInsurance,
  severanceReserve: (c) => estimateSeverance(c),
};

/** 추정 표시가 남은 항목만 다시 계산한 새 이력 (원본 불변) */
export function applyEstimates(r: SalaryRecord, rate: number): SalaryRecord {
  if (!r.estimated || r.estimated.length === 0) return r;
  const components = { ...r.components };
  for (const f of r.estimated) components[f] = ESTIMATORS[f](components, rate);
  return { ...r, components };
}

/** 빠른 추가용 급여 이력: 기본급만 입력, 4대보험·퇴직급여충당금은 추정, 포함 체크 모두 켬 */
export function estimatedRecord(baseSalary: number, effectiveFrom: YearMonth, rate: number): SalaryRecord {
  return applyEstimates(
    {
      effectiveFrom,
      components: {
        baseSalary,
        allowances: 0,
        bonus: 0,
        insuranceEmployer: 0,
        severanceReserve: 0,
        include: { allowances: true, bonus: true, insuranceEmployer: true, severanceReserve: true },
      },
      estimated: ['insuranceEmployer', 'severanceReserve'],
    },
    rate,
  );
}

export const ESTIMATED_FIELD_LABEL: Record<EstimatedField, string> = {
  insuranceEmployer: '4대보험 기관부담분',
  severanceReserve: '퇴직급여충당금',
};
