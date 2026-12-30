/** 월별 히트맵 화면용 순수 함수 (D83). 값은 엔진의 personMonths(RATE_OVER 판정과 같은 합계)와 검증 결과를 그대로 쓴다 */
import type { Dataset, Issue, YearMonth } from '../../domain/types';
import type { PersonMonthRate } from '../../engine/validate';
import { strictestLimits } from '../../engine/validate';
import { resolvePreset } from '../../rules';
import { rateTone, type RateTone } from '../util';

export const monthKey = (personId: string, month: YearMonth) => `${personId}|${month}`;

/** 그 달의 상한: 참여한 내부 과제의 프리셋 중 가장 엄격한 값(검증과 같음) */
export function monthLimits(d: Pick<Dataset, 'projects' | 'presets'>, rate: PersonMonthRate) {
  const own = rate.items.flatMap((i) => (i.kind === 'external' ? [] : [d.projects.find((p) => p.id === i.id)?.rulePresetId]));
  return strictestLimits((own.length > 0 ? own : [undefined]).map((id) => resolvePreset(d.presets, id)));
}

/** 그 달 합계의 상태. 초과는 RATE_OVER가 있는 달만 */
export function monthTone(d: Pick<Dataset, 'projects' | 'presets'>, rate: PersonMonthRate, issues: readonly Issue[]): RateTone {
  if (issues.some((i) => i.code === 'RATE_OVER')) return 'over';
  return rateTone(rate.totalBp, monthLimits(d, rate).maxRate * 100);
}

/** 칸 색 (D103): 초과만 강하게(빨강), 나머지는 회색 한 가지의 농도. 0 = 상한의 50% 미만 · 1 = 80% 미만 · 2 = 100% 미만 · 3 = 정확히 100% */
export const SHADES = ['bg-white text-slate-500', 'bg-slate-100 text-slate-600', 'bg-slate-200 text-slate-700', 'bg-slate-300 text-slate-900'] as const;
export const OVER_CELL = 'bg-red-600 font-semibold text-white';
export function cellColor(d: Pick<Dataset, 'projects' | 'presets'>, rate: PersonMonthRate, tone: RateTone): string {
  if (tone === 'over') return OVER_CELL;
  if (tone !== 'normal') return SHADES[tone === 'full' ? 3 : 2];
  return SHADES[rate.totalBp * 2 >= monthLimits(d, rate).maxRate * 100 ? 1 : 0];
}

/** '확인 필요': 고칠 것(상한 초과, 배정이 있는데 계상에서 빠지는 달)이나 주의할 것(과제 수 경고)이 있는 달. 100%까지 찬 것은 정상 (D103) */
export const needsCheck = (issues: readonly Issue[], excluded: boolean) => issues.length > 0 || excluded;

/** 내부 배정도 외부 과제도 전 기간에 하나도 없는 사람 */
export function unassignedIds(d: Pick<Dataset, 'persons' | 'assignments' | 'externalParticipations'>): Set<string> {
  const used = new Set([...d.assignments, ...d.externalParticipations].map((x) => x.personId));
  return new Set(d.persons.filter((p) => !used.has(p.id)).map((p) => p.id));
}
