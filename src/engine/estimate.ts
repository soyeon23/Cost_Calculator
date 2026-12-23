/**
 * 새 급여 이력과 이전 버전의 추정값 표시 (순수 함수, D51).
 * - 4대보험 기관부담분·퇴직급여충당금은 더 추정하지 않는다. 새 이력의 두 항목은 비워 둔다(0).
 * - 이전 버전이 넣은 추정값(SalaryRecord.estimated)은 값을 그대로 두고 안내만 한다. 기본급을 고쳐도 다시 추정하지 않는다.
 */
import type { EstimatedField, Person, SalaryRecord, YearMonth } from '../domain/types';

/** 적용 시작을 모르고 입사일도 없을 때 쓰는 시작월 (openStart라 그 전 달에도 적용됨) */
export const OPEN_START_YM: YearMonth = '2000-01';

/** 연봉만 아는 새 급여 이력: 기본급 = 연봉, 다른 항목은 비움(넣으면 포함), 적용 시작은 정하지 않음(openStart) */
export function openSalaryRecord(annual: number, hireYm?: YearMonth): SalaryRecord {
  return {
    effectiveFrom: hireYm ?? OPEN_START_YM,
    components: {
      baseSalary: annual,
      allowances: 0,
      bonus: 0,
      insuranceEmployer: 0,
      severanceReserve: 0,
      include: { allowances: true, bonus: true, insuranceEmployer: true, severanceReserve: true },
    },
    openStart: true,
  };
}

export const ESTIMATED_FIELD_LABEL: Record<EstimatedField, string> = {
  insuranceEmployer: '4대보험 기관부담분',
  severanceReserve: '퇴직급여충당금',
};

/** 이전 버전의 추정값이 남아 있는 사람에게 보이는 안내. 없으면 undefined */
export function estimateNotice(p: Pick<Person, 'salaryHistory'>): string | undefined {
  const fields = new Set(p.salaryHistory.flatMap((r) => r.estimated ?? []));
  if (fields.size === 0) return undefined;
  const what = [fields.has('insuranceEmployer') ? '4대보험' : '', fields.has('severanceReserve') ? '퇴직급여충당금' : ''].filter(Boolean).join('·');
  return `${what} 추정값이 들어 있음 — 인력 상세에서 확인`;
}
