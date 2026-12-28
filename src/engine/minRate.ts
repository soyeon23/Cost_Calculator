/**
 * 과제별 최소 참여율 (사업 공고 기준, D99). 순수 함수.
 * - 규칙: 한 사람의 한 과제 참여율은 0%(불참) 또는 그 과제의 최소 참여율 이상.
 * - 값은 과제(Project.minRate)·검토안(CapacityScenario.minRate)마다 따로. 비어 있으면(또는 0%) 검사하지 않음.
 * - 검토안에서 필요 인력의 'n% 이상'이 더 크면 그 값이 우선.
 */
import type { CapacityScenario, Dataset, Role } from '../domain/types';
import { endDateOf, isYmOrDate, startDateOf } from '../domain/yearMonth';
import { rateToBp } from './cost';
import { dayAfter } from './split';

/** 검토안에서 그 역할의 필요 인력 'n% 이상' 값(%). 없으면 0 */
const needRate = (s: Pick<CapacityScenario, 'staffing'>, role: Role): number => (s.staffing?.kind === 'roles' ? ((role === 'PI' ? s.staffing.pi : s.staffing.member)?.minRate ?? 0) : 0);

/** 검토안에서 그 역할의 최소 참여율(%): 과제의 최소와 필요 인력 'n% 이상' 중 큰 값 */
export const scenarioMinRate = (s: Pick<CapacityScenario, 'staffing' | 'minRate'>, role: Role): number => Math.max(s.minRate ?? 0, needRate(s, role));

/** 직접 넣는 참여율이 지켜야 하는 최소(%). 과제의 최소를 정하지 않은 검토안은 이전처럼 막지 않음(0) */
export const directMinRate = (s: Pick<CapacityScenario, 'staffing' | 'minRate'>, role: Role): number => (s.minRate ? scenarioMinRate(s, role) : 0);

/** 규칙을 어기는 참여율인지: 0%와 미정은 어기지 않음 */
export const isUnderMin = (rate: number | null, min: number | undefined): boolean => !!min && rate !== null && rate > 0 && rateToBp(rate) < rateToBp(min);

export interface UnderMin {
  personId: string;
  projectId: string;
  /** 가장 낮은 참여율(%) */
  rate: number;
  /** 과제의 최소 참여율(%) */
  min: number;
}

/** 최소 참여율보다 낮게 잡힌 사람 × 과제. from = 기준일: 그 전에 끝난 기간은 보지 않음. 같은 날 여러 줄이면 합으로 봄 */
export function underMinPairs(d: Pick<Dataset, 'projects' | 'assignments'>, from: string): UnderMin[] {
  return d.projects.flatMap((project) => {
    if (!project.minRate) return [];
    const rows = d.assignments
      .filter((a) => a.projectId === project.id && isYmOrDate(a.start) && isYmOrDate(a.end))
      .map((a) => ({ personId: a.personId, rate: a.rate, start: startDateOf(a.start), end: endDateOf(a.end) }))
      .filter((a) => a.end >= from);
    return [...new Set(rows.map((a) => a.personId))].flatMap((personId): UnderMin[] => {
      const mine = rows.filter((a) => a.personId === personId);
      const days = [from, ...mine.flatMap((a) => [a.start, dayAfter(a.end)])].filter((x) => x >= from);
      const low = days.flatMap((day) => {
        const now = mine.filter((a) => a.start <= day && day <= a.end);
        if (now.some((a) => a.rate === null)) return []; // 미정이 섞인 날은 아직 판정할 수 없음
        const rate = now.reduce((n, a) => n + rateToBp(a.rate!), 0) / 100;
        return isUnderMin(rate, project.minRate) ? [rate] : [];
      });
      return low.length > 0 ? [{ personId, projectId: project.id, rate: Math.min(...low), min: project.minRate! }] : [];
    });
  });
}
