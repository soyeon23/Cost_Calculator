/**
 * 협약 인건비와 계상 인건비 비교 (순수 함수, D46). 검증(CAP_OVER·CAP_NOT_SET)과 화면이 함께 쓴다.
 * - 연차마다 현금·현물 협약 인건비(둘 다 선택)를 같은 재원의 계상액과 비교한다. 넣은 재원만 비교.
 * - 기존 합계(laborCostCapByYear, v7 이전의 연차별 한도)는 현금 + 현물 합계와 비교한다.
 *   현금·현물을 모두 넣으면 새 합계가 대신하므로 비교하지 않는다. 짐작해서 나누지 않는다.
 */
import type { FundType, Project } from '../domain/types';

export interface LaborCostComparison {
  cash?: number;
  inKind?: number;
  /** 기존 합계 */
  legacyTotal?: number;
  /** 연차 협약 인건비 합계: 둘 다 있으면 현금 + 현물, 아니면 기존 합계 (한쪽만 있고 기존 합계도 없으면 없음) */
  total?: number;
  /** 현금·현물이 모두 있어 기존 합계를 대신함 */
  replaced: boolean;
  over: { cash: boolean; inKind: boolean; total: boolean };
  /** 한쪽만 넣었을 때: 비어 있는데 계상액이 있는 재원 */
  missing: FundType[];
  /** 아무 값도 없음 */
  empty: boolean;
}

export function compareLaborCost(
  project: Pick<Project, 'laborCostCapByYear' | 'laborCostAgreedByYear'>,
  year: number,
  amount: { cash: number; inKind: number },
): LaborCostComparison {
  const { cash, inKind } = project.laborCostAgreedByYear?.[year] ?? {};
  const legacyTotal = project.laborCostCapByYear?.[year];
  const replaced = cash !== undefined && inKind !== undefined;
  const any = cash !== undefined || inKind !== undefined;
  const total = replaced ? cash + inKind : legacyTotal;
  const missing: FundType[] = [];
  if (any && cash === undefined && amount.cash > 0) missing.push('cash');
  if (any && inKind === undefined && amount.inKind > 0) missing.push('inKind');
  return {
    ...(cash !== undefined ? { cash } : {}),
    ...(inKind !== undefined ? { inKind } : {}),
    ...(legacyTotal !== undefined ? { legacyTotal } : {}),
    ...(total !== undefined ? { total } : {}),
    replaced,
    over: {
      cash: cash !== undefined && amount.cash > cash,
      inKind: inKind !== undefined && amount.inKind > inKind,
      total: total !== undefined && amount.cash + amount.inKind > total,
    },
    missing,
    empty: !any && legacyTotal === undefined,
  };
}
