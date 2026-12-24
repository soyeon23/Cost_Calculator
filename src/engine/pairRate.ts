/**
 * 사람 × 과제 = 총 사업기간 참여율 1개 (개편 4차 G1, D65). 순수 함수.
 * - 저장은 지금 배정 구조 그대로 한 줄. autoSpan = 과제 기간 ∩ 재직 기간에 맞춘 자동 기간(과제 기간·입사일·퇴사일이 바뀌면 yearRates.refitAuto가 다시 맞춤).
 * - 참여율이 모두 같고 기간이 이어진 배정(이전의 연차별 배정 포함)은 숫자 하나로, 아니면 '연차별'로 보고 기간 가중평균을 낸다.
 * - 배정 없음 = 미참여, null = 미정, 0 = 불참 (D61과 같음)
 */
import type { Assignment, Dataset, FundSource } from '../domain/types';
import { endDateOf, isYmOrDate, startDateOf } from '../domain/yearMonth';
import { rateToBp } from './cost';
import { asEnd, asStart, samePeriod } from './periods';
import { dayAfter } from './split';
import { autoSpan, newRow, type Span } from './yearRates';

type Data = Pick<Dataset, 'persons' | 'projects' | 'assignments' | 'company'>;
type Ref = { personId: string; projectId: string };

export type PairRate = { assignments: Assignment[] } & (
  | { kind: 'none' }
  /** 참여 기간 내내 같은 참여율. auto = 과제 기간 ∩ 재직 기간 전체 */
  | { kind: 'single'; rate: number | null; span: Span; auto: boolean }
  /** 연차별로 다르게. averageBp = 정해진 구간의 기간 가중평균(0.01% 반올림), 모두 미정이면 null */
  | { kind: 'byYear'; averageBp: number | null; undecided: boolean; span: Span }
);

const isPair = (r: Ref) => (a: Assignment) => a.personId === r.personId && a.projectId === r.projectId;
const dayNo = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000;
/** 양끝을 포함한 일수 (YYYY-MM은 1일~말일) */
export const daysOf = (x: Span) => dayNo(endDateOf(x.end)) - dayNo(startDateOf(x.start)) + 1;

/** 재원이 섞인 배정의 대표 재원: 배정 일수의 합이 가장 긴 재원, 같으면 먼저 시작한 쪽 (D78). rows는 1건 이상 */
export function mainFundSource(rows: readonly Assignment[]): FundSource {
  const days = new Map<FundSource, number>();
  for (const a of [...rows].sort((x, y) => (startDateOf(x.start) < startDateOf(y.start) ? -1 : 1))) days.set(a.fundSource, (days.get(a.fundSource) ?? 0) + daysOf(a));
  return [...days].reduce((best, x) => (x[1] > best[1] ? x : best))[0];
}

/** Σ 참여율 × 일수 ÷ 참여한 일수. 같은 때 겹친 배정은 참여율을 더함 */
function averageBp(rows: readonly Assignment[]): number | null {
  const decided = rows.filter((a) => a.rate !== null);
  if (decided.length === 0) return null;
  let days = 0;
  let until = -Infinity;
  for (const a of decided) {
    const from = Math.max(dayNo(startDateOf(a.start)), until + 1);
    const to = dayNo(endDateOf(a.end));
    if (to >= from) days += to - from + 1;
    until = Math.max(until, to);
  }
  return Math.round(decided.reduce((s, a) => s + rateToBp(a.rate!) * daysOf(a), 0) / days);
}

export function pairRate(d: Pick<Dataset, 'persons' | 'projects' | 'assignments'>, ref: Ref): PairRate {
  const rows = d.assignments
    .filter((a) => isPair(ref)(a) && isYmOrDate(a.start) && isYmOrDate(a.end))
    .sort((a, b) => (startDateOf(a.start) < startDateOf(b.start) ? -1 : 1));
  if (rows.length === 0) return { kind: 'none', assignments: rows };
  const last = rows.reduce((x, a) => (endDateOf(a.end) > endDateOf(x.end) ? a : x));
  const span: Span = { start: rows[0]!.start, end: last.end };
  const joined = rows.every((a, i) => i === 0 || dayAfter(endDateOf(rows[i - 1]!.end)) === startDateOf(a.start));
  if (joined && rows.every((a) => a.rate === rows[0]!.rate)) {
    const project = d.projects.find((p) => p.id === ref.projectId);
    const person = d.persons.find((p) => p.id === ref.personId);
    const whole = project && person ? autoSpan(project, person) : null;
    return { kind: 'single', assignments: rows, rate: rows[0]!.rate, span, auto: whole !== null && samePeriod(whole, span) };
  }
  return { kind: 'byYear', assignments: rows, averageBp: averageBp(rows), undecided: rows.some((a) => a.rate === null), span };
}

export interface PairEdit extends Ref {
  rate: number | null;
  /** 참여 시작·종료를 직접 정함. null = 자동 기간으로 되돌림, 없으면 지금 기간 그대로 */
  span?: Span | null;
  newId: () => string;
  /** 새로 만들거나 합칠 때의 역할·재원 */
  attrs?: Partial<Pick<Assignment, 'role' | 'fundSource'>>;
}

/**
 * 총기간 참여율 넣기: 배정을 한 줄로 만든다.
 * - '연차별로 다르게' 배정은 덮어쓰지 않고 null을 돌려준다. force면 한 줄로 합친다(화면이 먼저 확인).
 * - 여러 줄의 역할·재원이 서로 다르면 줄은 그대로 두고 참여율만 바꾼다.
 */
export function setPairRate(d: Data, req: PairEdit, force = false): Assignment[] | null {
  const project = d.projects.find((p) => p.id === req.projectId);
  const person = d.persons.find((p) => p.id === req.personId);
  if (!project || !person) return null;
  const now = pairRate(d, req);
  if (now.kind === 'byYear' && !force) return null;
  const whole = autoSpan(project, person);
  const first = now.assignments[0];
  if (now.kind === 'single') {
    const sameSpan = req.span === undefined || (req.span === null ? now.auto : samePeriod(req.span, now.span));
    const sameAttrs = now.assignments.every((a) => (req.attrs?.role ?? a.role) === a.role && (req.attrs?.fundSource ?? a.fundSource) === a.fundSource);
    if (sameSpan && sameAttrs && now.rate === req.rate) return d.assignments;
    const uniform = now.assignments.every((a) => a.role === first!.role && a.fundSource === first!.fundSource);
    if (sameSpan && !uniform) {
      const ids = new Set(now.assignments.map((a) => a.id));
      return d.assignments.map((a) => (ids.has(a.id) ? { ...a, ...req.attrs, rate: req.rate } : a));
    }
  }
  const wanted = req.span === null ? undefined : (req.span ?? (now.kind === 'none' || (now.kind === 'single' && now.auto) ? undefined : now.span));
  // 재직 기간과 겹치지 않아도 넣은 값은 과제 기간으로 남기고, 입사 전·퇴사 후 오류로 알린다
  const span = wanted ?? whole ?? autoSpan(project, {});
  if (!span) return null; // 과제 기간이 없음
  const auto = wanted === undefined || (whole !== null && samePeriod(whole, wanted));
  const { autoYear: _y, autoSpan: _s, ...source } = first ?? newRow(d, project, person, 0, span, req.newId());
  const row: Assignment = { ...source, ...(first ? { fundSource: mainFundSource(now.assignments) } : {}), ...req.attrs, start: asStart(startDateOf(span.start)), end: asEnd(endDateOf(span.end)), rate: req.rate, ...(auto ? { autoSpan: true as const } : {}) };
  if (!first) return [...d.assignments, row];
  const drop = new Set(now.assignments.slice(1).map((a) => a.id));
  return d.assignments.flatMap((a) => (a.id === first.id ? [row] : drop.has(a.id) ? [] : [a]));
}

/** 이 과제 참여 빼기 (빈칸 = 미참여) */
export const removePair = (d: Pick<Dataset, 'assignments'>, ref: Ref): Assignment[] => (d.assignments.some(isPair(ref)) ? d.assignments.filter((a) => !isPair(ref)(a)) : d.assignments);

/** 그날의 참여율. 배정이 없으면 undefined, 미정만 있으면 null */
export function pairRateAt(p: PairRate, date: string): number | null | undefined {
  const rows = p.assignments.filter((a) => startDateOf(a.start) <= date && date <= endDateOf(a.end));
  if (rows.length === 0) return undefined;
  const decided = rows.filter((a) => a.rate !== null);
  return decided.length === 0 ? null : decided.reduce((s, a) => s + rateToBp(a.rate!), 0) / 100;
}
