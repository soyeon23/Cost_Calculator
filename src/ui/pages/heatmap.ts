/**
 * 월별 히트맵 화면용 순수 함수 (D83·D106). 값은 엔진의 personMonths(RATE_OVER 판정과 같은 합계)와 검증 결과를 그대로 쓴다.
 * 목적: 앞으로 누가, 언제, 얼마나 빠듯해지는지 미리 보는 것. 이미 넘은 것은 검증 목록에서 고칠 일이라 색 단계에 넣지 않는다.
 */
import type { Dataset, Issue, YearMonth } from '../../domain/types';
import { ymToIndex } from '../../domain/yearMonth';
import type { PersonMonthRate } from '../../engine/validate';
import { strictestLimits } from '../../engine/validate';
import { resolvePreset } from '../../rules';

export const monthKey = (personId: string, month: YearMonth) => `${personId}|${month}`;

/** 그 달의 상한: 참여한 내부 과제의 프리셋 중 가장 엄격한 값(검증과 같음) */
export function monthLimits(d: Pick<Dataset, 'projects' | 'presets'>, rate: PersonMonthRate) {
  const own = rate.items.flatMap((i) => (i.kind === 'external' ? [] : [d.projects.find((p) => p.id === i.id)?.rulePresetId]));
  return strictestLimits((own.length > 0 ? own : [undefined]).map((id) => resolvePreset(d.presets, id)));
}

/** low 여유 · mid 보통 · high 주의 · risk 초과 위험 · over 이미 초과 */
export type HeatLevel = 'low' | 'mid' | 'high' | 'risk' | 'over';
/** 상한 대비 %. 화면 표시용 구분이고 규정 수치가 아님. 95%는 참여율 현황의 '잔여 5% 이하'와 같은 기준 */
export const HEAT_FROM = { mid: 50, high: 80, risk: 95 } as const;

/** 그 달 합계의 단계. 초과는 RATE_OVER가 있는 달만 */
export function heatLevel(totalBp: number, limitBp: number, issues: readonly Pick<Issue, 'code'>[]): HeatLevel {
  if (issues.some((i) => i.code === 'RATE_OVER')) return 'over';
  const reached = (pct: number) => totalBp * 100 >= limitBp * pct;
  return reached(HEAT_FROM.risk) ? 'risk' : reached(HEAT_FROM.high) ? 'high' : reached(HEAT_FROM.mid) ? 'mid' : 'low';
}

/** 칸 색: 한 색의 밝기로 순서를 보이고 '초과 위험'이 가장 진함. 이미 초과는 단계 밖이라 연한 바탕에 빨간 글자 */
export const HEAT_CELL: Record<HeatLevel, string> = {
  low: 'bg-sage-100 text-slate-700',
  mid: 'bg-orange-100 text-slate-800',
  high: 'bg-orange-300 text-slate-900',
  risk: 'bg-orange-700 text-white',
  over: 'bg-red-50 text-red-700',
};

export interface HeatMonth {
  month: YearMonth;
  totalBp: number;
  limitBp: number;
  level: HeatLevel;
}

export interface Outlook {
  level: HeatLevel;
  /** 가장 높은 달의 합계와 남은 참여율(음수면 초과) */
  peakBp: number;
  leftBp: number;
  /** 가장 높은 값이 처음 이어지는 기간 */
  start: YearMonth;
  end: YearMonth;
}

/** 기간 안에서 남은 참여율이 가장 적은 때. 참여가 없으면 undefined. months는 달 순서 */
export function outlook(months: readonly HeatMonth[]): Outlook | undefined {
  const left = (m: HeatMonth) => m.limitBp - m.totalBp;
  let i = -1;
  months.forEach((m, k) => {
    if (i < 0 || left(m) < left(months[i]!)) i = k;
  });
  if (i < 0) return undefined;
  const peak = months[i]!;
  let end = peak.month;
  for (const m of months.slice(i + 1)) {
    if (ymToIndex(m.month) !== ymToIndex(end) + 1 || m.totalBp !== peak.totalBp) break;
    end = m.month;
  }
  // 초과한 달이 있어도 다른 달이 95~100%이면 초과 위험으로 봄 (맨 위에 보이게)
  const level = months.some((m) => m.level === 'risk') ? 'risk' : peak.level;
  return { level, peakBp: peak.totalBp, leftBp: left(peak), start: peak.month, end };
}

const ORDER: Record<HeatLevel, number> = { risk: 0, over: 1, high: 2, mid: 3, low: 4 };
/** 초과 위험 → 이미 초과 → 주의 → 보통 → 여유, 같은 단계는 남은 참여율이 적은 순. 참여가 없으면 맨 아래 */
export function compareOutlook(a: Outlook | undefined, b: Outlook | undefined): number {
  if (!a || !b) return Number(!a) - Number(!b);
  return ORDER[a.level] - ORDER[b.level] || a.leftBp - b.leftBp;
}

/** 숫자를 쓸 칸: 값이 바뀌는 달, 해가 바뀌는 달, 이번 달만. 같은 숫자를 달마다 되풀이하지 않음 */
export const showsValue = (month: YearMonth, now: YearMonth, bp: number, prevBp: number | undefined) => bp !== prevBp || month === now || month.endsWith('-01');

/** 내부 배정도 외부 과제도 전 기간에 하나도 없는 사람 */
export function unassignedIds(d: Pick<Dataset, 'persons' | 'assignments' | 'externalParticipations'>): Set<string> {
  const used = new Set([...d.assignments, ...d.externalParticipations].map((x) => x.personId));
  return new Set(d.persons.filter((p) => !used.has(p.id)).map((p) => p.id));
}
