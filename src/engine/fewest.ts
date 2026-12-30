/**
 * 목표 금액을 채우는 최소 인원과 그때의 참여율 (D110). 순수 함수, 시뮬레이션이라 검토안을 바꾸지 않는다.
 * '올리는 순서'를 '인원 가장 적게'(few: 한 사람이 채울 수 있는 금액이 큰 순)로 바꿔 처음부터 다시 배정한 결과다.
 * - 직접 넣은 참여율과 [+ 넣기]는 빼고 계산한다. 뺀 사람(0%)·책임자의 참여율·필요 인력·지급구분·1인 상한은 그대로 지킨다
 * - 큰 사람부터 최대로 넣으므로, k명으로 못 채우면 다른 어떤 k명으로도 못 채운다 (tests/engine/fewest.test.ts에서 모든 조합과 대조)
 * - 연차별 목표(연차마다 유리한 사람이 다름), 총 필요 참여율, '다른 과제용으로 남겨둘 참여율'(인원과 참여율 합이 서로 맞바뀜)은 최소라고 말할 수 없어 계산하지 않음
 */
import type { CapacityScenario, Dataset, ReviewPick } from '../domain/types';
import { computeReview } from './projectReview';

export interface Fewest {
  /** 이 구성으로 바꾼 검토안 */
  scenario: CapacityScenario;
  /** 사람과 참여율. 인원 = 길이 (책임자 포함) */
  picks: ReviewPick[];
}

/** 최소 인원으로 다시 배정하는 검토안: 직접 넣은 값과 [+ 넣기]를 지우고 순서만 바꿈 */
export function fewestScenario(s: CapacityScenario): CapacityScenario {
  const { fixedRates, includeIds: _include, autoIds: _auto, ...rest } = s;
  const lead = s.staffing?.kind === 'roles' && s.staffing.pi ? s.piPersonId : undefined;
  const kept = Object.entries(fixedRates ?? {}).filter(([id, rate]) => rate === 0 || id === lead);
  return { ...rest, ...(kept.length > 0 ? { fixedRates: Object.fromEntries(kept) } : {}), plan: { ...s.plan, method: 'target', order: 'few' } };
}

/** 목표를 채울 수 없거나 최소를 정할 수 없는 검토안이면 undefined */
export function fewestPeople(d: Dataset, s: CapacityScenario, today?: string): Fewest | undefined {
  if (s.plan?.method !== 'target' || s.targetByYear || s.staffing?.kind === 'total' || s.margin?.reserve || !(s.targetCash || s.targetInKind)) return undefined;
  const scenario = fewestScenario(s);
  const { proposal, plan } = computeReview(d, scenario, today);
  if (!proposal || !plan || plan.targets.some((t) => t.short || t.over)) return undefined;
  return { scenario, picks: proposal };
}
