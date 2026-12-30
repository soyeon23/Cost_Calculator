/**
 * 검토안을 '가정으로 포함' (수정 묶음 5 · 6번, D80). 순수 함수, 실제 과제·배정은 바꾸지 않는다.
 * - 켜진 검토안(assumed가 있는 것)을 임시 과제 하나와 배정으로 바꿔 데이터에 더한 뒤, 기존 함수(검토·참여율 현황·보고서)로 계산한다.
 * - 사람·역할·참여율·지급구분은 켤 때의 값 그대로. 검토안끼리 다시 제안하지 않으므로 서로 돌고 도는 계산이 없다.
 * - 검토안을 볼 때는 그 검토안 자신을 뺀다.
 */
import type { CapacityScenario, Dataset } from '../domain/types';
import { isUnderMin } from './minRate';
import { computeReview, reviewToProject, type ReviewPerson, type ReviewPick } from './projectReview';

export type AssumedScenario = CapacityScenario & { assumed: ReviewPick[] };

/** 임시 과제의 id. 실제 과제 id와 겹치지 않음 */
export const assumedProjectId = (scenarioId: string) => `assumed:${scenarioId}`;

/** 가정으로 포함한 검토안 (저장 순서). except = 지금 보는 검토안 */
export const assumedScenarios = (d: Pick<Dataset, 'capacityScenarios'>, except?: string): AssumedScenario[] =>
  (d.capacityScenarios ?? []).filter((s): s is AssumedScenario => s.assumed !== undefined && s.id !== except);

/** 데이터 + 켜진 검토안의 임시 과제·배정. 계산에만 쓰고 저장하지 않는다. 켜진 것이 없으면 데이터 그대로 */
export function withAssumptions(d: Dataset, except?: string): Dataset {
  return assumedScenarios(d, except).reduce<Dataset>((cur, s) => {
    const projectId = assumedProjectId(s.id);
    let n = 0;
    const { project, assignments } = reviewToProject(cur, s, s.assumed, { projectId, newId: () => `${projectId}:${++n}` });
    return { ...cur, projects: [...cur.projects, project], assignments: [...cur.assignments, ...assignments] };
  }, d);
}

/** missing 지운 사람 · absent 기간 내내 재직하지 않거나 휴직 · limit 3책5공 · over 투입 가능 참여율을 넘음 · under 과제의 최소 참여율보다 작음 (D99) · fund 현금 근거 없음 */
export type AssumptionProblem = { personId: string; kind: 'missing' | 'absent' | 'limit' | 'over' | 'under' | 'fund' };

/** 켠 뒤에 데이터나 다른 가정이 바뀌어 더는 맞지 않는 사람. 자동으로 끄지 않고 '다시 확인 필요'로 알린다 */
export function assumptionProblems(d: Dataset, s: AssumedScenario, today?: string): AssumptionProblem[] {
  const { personIds: _all, staffing: _need, plan: _plan, fixedRates: _fixed, includeIds: _include, autoIds: _auto, ...rest } = s; // 정해 둔 사람만 보므로 대상 인원·필요 인력·배정 방식·배정 참여율은 뺌
  const over = (x: ReviewPick, p: ReviewPerson) => (x.years ? p.byYear.some((y) => Math.round((x.years![y.year] ?? 0) * 100) > y.usableBp) : Math.round(x.rate * 100) > p.usableBp);
  const review = new Map(computeReview(withAssumptions(d, s.id), rest, today).persons.map((p) => [p.personId, p]));
  return s.assumed.flatMap((x): AssumptionProblem[] => {
    const p = review.get(x.personId);
    const kind = !p
      ? 'missing'
      : p.reason === 'beforeHire' || p.reason === 'afterResign' || p.reason === 'leave'
        ? 'absent'
        : p.limit?.concurrent !== undefined || (x.role === 'PI' && p.limit?.pi !== undefined)
          ? 'limit'
          : over(x, p)
            ? 'over'
            : (x.years ? Object.values(x.years) : [x.rate]).some((rate) => isUnderMin(rate, s.minRate))
              ? 'under'
              : x.fund === 'cash' && !p.canCash
                ? 'fund'
                : undefined;
    return kind ? [{ personId: x.personId, kind }] : [];
  });
}
