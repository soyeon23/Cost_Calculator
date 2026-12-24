/** 월별 히트맵 화면용 순수 함수 (D83). 값은 엔진의 personMonths(RATE_OVER 판정과 같은 합계)와 검증 결과를 그대로 쓴다 */
import type { Dataset, Issue, YearMonth } from '../../domain/types';
import type { PersonMonthRate } from '../../engine/validate';
import { strictestLimits } from '../../engine/validate';
import { resolvePreset } from '../../rules';
import { rateTone, type RateTone } from '../util';

export const monthKey = (personId: string, month: YearMonth) => `${personId}|${month}`;

/** 그 달 합계의 상태 색. 상한은 그 달 참여한 내부 과제의 프리셋 중 가장 엄격한 값(검증과 같음), 초과는 RATE_OVER가 있는 달만 */
export function monthTone(d: Pick<Dataset, 'projects' | 'presets'>, rate: PersonMonthRate, issues: readonly Issue[]): RateTone {
  if (issues.some((i) => i.code === 'RATE_OVER')) return 'over';
  const own = rate.items.flatMap((i) => (i.kind === 'external' ? [] : [d.projects.find((p) => p.id === i.id)?.rulePresetId]));
  const { maxRate } = strictestLimits((own.length > 0 ? own : [undefined]).map((id) => resolvePreset(d.presets, id)));
  return rateTone(rate.totalBp, maxRate * 100);
}

/** '확인 필요': 상한의 80% 이상이거나 과제 수 경고 (퇴사 후·휴직 달 배정의 과제 수 경고도 포함) */
export const needsCheck = (tone: RateTone | undefined, issues: readonly Issue[]) => (tone !== undefined && tone !== 'normal') || issues.length > 0;

/** 내부 배정도 외부 과제도 전 기간에 하나도 없는 사람 */
export function unassignedIds(d: Pick<Dataset, 'persons' | 'assignments' | 'externalParticipations'>): Set<string> {
  const used = new Set([...d.assignments, ...d.externalParticipations].map((x) => x.personId));
  return new Set(d.persons.filter((p) => !used.has(p.id)).map((p) => p.id));
}
