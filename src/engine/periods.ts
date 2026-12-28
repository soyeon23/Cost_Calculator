/**
 * 협약 기간 → 연차 자동 분할 (C11, D40 · fix-batch-3에서 기준 변경): 항상 1월~12월(회계연도).
 * 1차 = 협약 시작일부터 그해 12월 31일까지, 다음 연차 = 1월 1일~12월 31일, 마지막 연차 = 협약 종료일까지 (겹침·빈틈 없음).
 * 경계가 1일·말일이면 YYYY-MM으로, 아니면 YYYY-MM-DD로 쓴다.
 * 과제 패널(협약 기간)과 추가 과제 여력(가상 과제 기간, D44)이 함께 쓴다. 저장된 과제의 연차는 자동으로 다시 나누지 않는다.
 */
import { readDate } from '../domain/dateInput';
import type { ProjectPeriod, ProjectStage } from '../domain/types';
import { daysInMonth, endDateOf, isYmOrDate, startDateOf, ymOf } from '../domain/yearMonth';
import { filterFundAdjust, fundAdjustList, type FundAdjust } from './fundAdjust';
import { dayAfter } from './split';

const MAX_YEARS = 20;
/** 1일이면 YYYY-MM, 아니면 그대로 */
export const asStart = (date: string) => (date.endsWith('-01') ? ymOf(date) : date);
/** 말일이면 YYYY-MM, 아니면 그대로 */
export const asEnd = (date: string) => (Number(date.slice(8)) === daysInMonth(ymOf(date)) ? ymOf(date) : date);
const readable = (v: string) => isYmOrDate(v) && readDate(v).ok; // 없는 날짜(2025-02-30)도 제외

/** from(YYYY-MM-DD)부터 그해 12월 31일까지, 협약 종료일(end)에서 자름 */
function yearFrom(year: number, from: string, end: string): ProjectPeriod {
  const dec31 = `${from.slice(0, 4)}-12-31`;
  return { year, start: asStart(from), end: asEnd(dec31 < end ? dec31 : end) };
}

/** 협약 기간을 연차로. 잘못된 입력·시작 > 종료면 null. 연차는 최대 20개 */
export function splitAgreement(start: string, end: string): ProjectPeriod[] | null {
  if (!readable(start) || !readable(end)) return null;
  const e = endDateOf(end);
  let from = startDateOf(start);
  if (from > e) return null;
  const out: ProjectPeriod[] = [];
  while (out.length < MAX_YEARS && from <= e) {
    out.push(yearFrom(out.length + 1, from, e));
    from = `${Number(from.slice(0, 4)) + 1}-01-01`;
  }
  return out;
}

/**
 * '+ 연차': 마지막 연차 다음 날부터 그해 12월까지(협약 종료일에서 자름). 연차가 없으면 협약 시작일부터.
 * - 'full': 협약 종료일까지 이미 다 나뉨 / 'agreement': 협약 기간을 먼저 넣어야 함 / 'last': 마지막 연차의 종료를 읽을 수 없음
 */
export function nextPeriod(periods: readonly ProjectPeriod[], agreement: { start: string; end: string }): ProjectPeriod | 'full' | 'agreement' | 'last' {
  if (!splitAgreement(agreement.start, agreement.end)) return 'agreement';
  const e = endDateOf(agreement.end);
  const last = periods.at(-1);
  if (last && !readable(last.end)) return 'last';
  const from = last ? startDateOf(dayAfter(endDateOf(last.end))) : startDateOf(agreement.start);
  if (from > e) return 'full';
  return yearFrom((last?.year ?? 0) + 1, from, e);
}

/** 두 기간 목록이 날짜로 같은지 (2026-01과 2026-01-01은 같은 시작) */
export const samePeriod = (a: Pick<ProjectPeriod, 'start' | 'end'>, b: Pick<ProjectPeriod, 'start' | 'end'>) =>
  [a, b].every((x) => isYmOrDate(x.start) && isYmOrDate(x.end))
    ? startDateOf(a.start) === startDateOf(b.start) && endDateOf(a.end) === endDateOf(b.end)
    : a.start === b.start && a.end === b.end;
export const samePeriods = (a: readonly ProjectPeriod[], b: readonly ProjectPeriod[]) =>
  a.length === b.length && a.every((x, i) => x.year === b[i]!.year && samePeriod(x, b[i]!));

export interface ResplitInput {
  before: readonly ProjectPeriod[];
  after: readonly ProjectPeriod[];
  /** 협약 인건비 값이 있는 연차 → 확인창에 보일 금액 글자 */
  costByYear: Readonly<Record<number, string>>;
  finalRateAdjust?: Readonly<Record<number, { target: number; personId: string }>>;
  fundAdjust?: FundAdjust;
  stages?: readonly ProjectStage[];
}

export interface ResplitPlan {
  /** 기간이 바뀌거나 생기거나 없어지는 연차 (연차 순) */
  changes: { year: number; before?: ProjectPeriod; after?: ProjectPeriod }[];
  /** 기간이 바뀌었는데 협약 인건비 값이 남는 연차 → '확인 필요' */
  reviewYears: number[];
  /** 없어지는 연차에 붙은 값 (확인하면 지움) */
  removed: string[];
  /** 지운 뒤의 끝자리 조정·단계 (없으면 undefined) */
  finalRateAdjust?: Record<number, { target: number; personId: string }>;
  fundAdjust?: FundAdjust;
  stages?: ProjectStage[];
}

/** 연차를 다시 나눌 때 무엇이 바뀌고 지워지는지. 값은 같은 차수에 그대로 남긴다 */
export function planResplit(input: ResplitInput): ResplitPlan {
  const { before, after, costByYear } = input;
  const b = new Map(before.map((x) => [x.year, x]));
  const a = new Map(after.map((x) => [x.year, x]));
  const changes = [...new Set([...b.keys(), ...a.keys()])]
    .sort((x, y) => x - y)
    .map((year) => ({ year, before: b.get(year), after: a.get(year) }))
    .filter((c) => !c.before || !c.after || !samePeriod(c.before, c.after))
    .map(({ year, before: x, after: y }) => ({ year, ...(x ? { before: x } : {}), ...(y ? { after: y } : {}) }));
  const has = (year: number) => costByYear[year] !== undefined;

  const removed: string[] = [];
  for (const year of [...b.keys()].filter((y) => !a.has(y))) {
    if (has(year)) removed.push(`${year}차 협약 인건비 ${costByYear[year]}`);
    const adj = input.finalRateAdjust?.[year];
    if (adj) removed.push(`${year}차 끝자리 조정 (목표 ${adj.target.toLocaleString('ko-KR')}원)`);
    for (const x of fundAdjustList(input.fundAdjust)) if (x.year === year) removed.push(`${year}차 ${x.kind === 'cash' ? '현금' : '현물'} 끝자리 조정 (목표 ${x.target.toLocaleString('ko-KR')}원)`);
  }
  const lastYear = Math.max(0, ...a.keys());
  const stages: ProjectStage[] = [];
  for (const s of input.stages ?? []) {
    if (s.fromYear > lastYear) removed.push(`단계 '${s.name}' (${s.fromYear}~${s.toYear}차)`);
    else if (s.toYear > lastYear) {
      removed.push(`단계 '${s.name}'의 ${lastYear + 1}~${s.toYear}차 (끝 연차를 ${lastYear}차로)`);
      stages.push({ ...s, toYear: lastYear });
    } else stages.push(s);
  }
  const adjust = Object.fromEntries(Object.entries(input.finalRateAdjust ?? {}).filter(([y]) => a.has(Number(y))));
  const funds = filterFundAdjust(input.fundAdjust, (x) => a.has(x.year));
  return {
    changes,
    ...(funds ? { fundAdjust: funds } : {}),
    reviewYears: changes.filter((c) => c.before && c.after && has(c.year)).map((c) => c.year),
    removed,
    ...(Object.keys(adjust).length > 0 ? { finalRateAdjust: adjust } : {}),
    ...(stages.length > 0 ? { stages } : {}),
  };
}

const span = (p: ProjectPeriod | undefined, none: string) => (p ? `${p.start}~${p.end}` : none);

/** 확인창 문구 */
export function resplitMessage(plan: ResplitPlan, hasAgreements: boolean): string {
  const lines = ['연차를 1월~12월 단위로 다시 나눌까요?', '', ...plan.changes.map((c) => `- ${c.year}차 ${span(c.before, '(없음)')} → ${span(c.after, '(없어짐)')}`)];
  if (plan.reviewYears.length > 0) lines.push('', `${plan.reviewYears.map((y) => `${y}차`).join(' · ')}의 협약 인건비는 값을 그대로 두고 '확인 필요'로 표시합니다.`);
  if (plan.removed.length > 0) lines.push('', '없어지는 연차의 값 (확인하면 지웁니다)', ...plan.removed.map((r) => `- ${r}`));
  if (hasAgreements) lines.push('', '협약 기준과 연차 기간이 달라집니다. 협약 변경 승인 후 새 협약 기준을 저장하세요.');
  lines.push('', '확인: 다시 나눔 · 취소: 지금 연차 그대로');
  return lines.join('\n');
}
