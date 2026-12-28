/**
 * 연도·연차 기준 보기 (수정 묶음 A5·A6, D55): 고른 기간의 인건비와 잔여 참여율·추가 가능 금액. 순수 함수, 오늘 날짜는 화면에서 받는다.
 *
 * - 과제마다 1차년도가 다른 해라서, 과제 전체를 볼 때는 연도(1월~12월), 과제 하나를 고르면 그 과제의 연차로 본다.
 * - 금액: 엔진 셀의 합. 연도를 걸치는 연차(12개월 단위 과제 등)는 그 해의 달만 다시 계산하고 '참고'로 표시한다(반올림을 나눠 하므로 연차 금액과 몇 천 원 다를 수 있음).
 * - 잔여: 달마다 (참여율 상한 − 모든 과제 참여율, 외부 포함). 추가 가능 금액 = Σ 월 단가 × 잔여 × 재직 비율, 원 미만 버림.
 *   입사 전·퇴사 후·휴직 달은 빼고, 참여율 미정은 0%로 본다. 월 판정은 추가 과제 여력(capacity.ts)과 같은 함수를 쓴다.
 * - 잔여의 기간: 기준월이 들어 있으면 기준월부터 끝까지, 지난 기간은 전체(참고), 앞으로의 기간은 전체.
 */
import type { Dataset, YearMonth } from '../domain/types';
import { compareYm, endDateOf, isYmOrDate, startDateOf, ymOf, ymToIndex, ymYear } from '../domain/yearMonth';
import { computeCells, EMPTY_SUMMARY, sumCells, type CostSummary } from './aggregate';
import { computeCapacity, type LimitReached } from './capacity';
import { computeCostLines } from './cost';
import type { CostReport } from './report';
import { yearCells } from './yearRates';

export interface Scope {
  /** 선택 상자의 값: 'all' · 'y2027' · 'p2'(2차) */
  key: string;
  label: string;
  /** 표시용 짧은 이름: '전체 기간' · '2027년' · '2차' */
  short: string;
  start: YearMonth;
  end: YearMonth;
  /** 연도 */
  year?: number;
  /** 과제의 연차 */
  projectId?: string;
  projectYear?: number;
}

/** 고를 수 있는 기간과 기본값(올해 · 현재 연차. 시작 전이면 처음, 끝났으면 마지막). 과제 기간이 없으면 빈 목록 */
export function scopeOptions(d: Pick<Dataset, 'projects'>, projectId: string | undefined, today: string): { options: Scope[]; defaultKey: string } {
  const periods = d.projects
    .filter((p) => projectId === undefined || p.id === projectId)
    .flatMap((p) => p.periods.filter((x) => isYmOrDate(x.start) && isYmOrDate(x.end)))
    .sort((a, b) => (startDateOf(a.start) < startDateOf(b.start) ? -1 : 1));
  if (periods.length === 0) return { options: [], defaultKey: 'all' };
  const start = ymOf(periods[0]!.start);
  const end = periods.map((x) => ymOf(x.end)).sort(compareYm).at(-1)!;
  const all: Scope = { key: 'all', label: '전체 기간', short: '전체 기간', start, end, ...(projectId !== undefined ? { projectId } : {}) };
  if (projectId !== undefined) {
    const years = periods.map((x): Scope => ({ key: `p${x.year}`, label: `${x.year}차 (${x.start}~${x.end})`, short: `${x.year}차`, start: ymOf(x.start), end: ymOf(x.end), projectId, projectYear: x.year }));
    const i = periods.findIndex((x) => today <= endDateOf(x.end));
    return { options: [all, ...years], defaultKey: (i < 0 ? years.at(-1)! : years[i]!).key };
  }
  const years: Scope[] = [];
  for (let y = ymYear(start); y <= ymYear(end); y++) years.push({ key: `y${y}`, label: `${y}년`, short: `${y}년`, start: `${y}-01`, end: `${y}-12`, year: y });
  const now = Math.min(Math.max(Number(today.slice(0, 4)), ymYear(start)), ymYear(end));
  return { options: [all, ...years], defaultKey: `y${now}` };
}

export interface ScopeAmounts {
  total: CostSummary;
  byPerson: Map<string, CostSummary>;
  /** 키 = `${personId}|${projectId}` */
  byPair: Map<string, number>;
  /** 연차가 그 해를 걸쳐 그 해의 달만 다시 계산한 과제 (참고값) */
  partialProjects: string[];
}

export function scopeAmounts(d: Dataset, r: CostReport, s: Scope): ScopeAmounts {
  let cells = r.cells.filter((c) => s.projectId === undefined || c.projectId === s.projectId);
  const partialProjects: string[] = [];
  if (s.projectYear !== undefined) cells = cells.filter((c) => c.projectYear === s.projectYear);
  else if (s.year !== undefined) {
    const place = (projectId: string, year: number) => {
      const x = d.projects.find((p) => p.id === projectId)?.periods.find((y) => y.year === year);
      if (!x || ymYear(ymOf(x.start)) > s.year! || ymYear(ymOf(x.end)) < s.year!) return 'out';
      return ymYear(ymOf(x.start)) === s.year && ymYear(ymOf(x.end)) === s.year ? 'in' : 'cross';
    };
    const crossing = new Set(cells.filter((c) => place(c.projectId, c.projectYear) === 'cross').map((c) => c.projectId));
    cells = cells.filter((c) => place(c.projectId, c.projectYear) === 'in');
    if (crossing.size > 0) {
      // 끝자리 조정(연차 목표 금액)은 한 해 몫에 맞지 않으므로 빼고 계산
      const part: Dataset = {
        ...d,
        projects: d.projects.map((p) => {
          const { finalRateAdjust: _, fundAdjust: _funds, ...rest } = p;
          return rest;
        }),
        assignments: d.assignments.filter((a) => crossing.has(a.projectId)),
      };
      const lines = computeCostLines(part).filter((l) => ymYear(l.month) === s.year && place(l.projectId, l.projectYear) === 'cross');
      const extra = computeCells(part, lines);
      cells = [...cells, ...extra];
      const hit = new Set(extra.map((c) => c.projectId));
      partialProjects.push(...d.projects.filter((p) => hit.has(p.id)).map((p) => p.id));
    }
  }
  const byPair = new Map<string, number>();
  const people = new Map<string, typeof cells>();
  for (const c of cells) {
    const key = `${c.personId}|${c.projectId}`;
    byPair.set(key, (byPair.get(key) ?? 0) + c.amount);
    people.set(c.personId, [...(people.get(c.personId) ?? []), c]);
  }
  return { total: cells.length > 0 ? sumCells(cells) : EMPTY_SUMMARY, byPerson: new Map([...people].map(([id, list]) => [id, sumCells(list)])), byPair, partialProjects };
}

export type YearAmount = { year: number; start: string; end: string; amount: number } & (
  | { state: 'amount' }
  /** 배정 없음 / 참여율 미정 / 0% / 연봉 미입력 */
  | { state: 'none' | 'undecided' | 'absent' | 'noSalary' }
);

/** 사람 × 과제의 연차별 금액 (펼친 행, 참여 인원 표) */
export function yearAmounts(d: Pick<Dataset, 'projects' | 'assignments'>, r: CostReport, personId: string, projectId: string): YearAmount[] {
  const here = (year: number) => (x: { personId: string; projectId: string; projectYear?: number }) => x.personId === personId && x.projectId === projectId && x.projectYear === year;
  return yearCells(d, personId, projectId).map((c) => {
    const amount = r.cells.filter(here(c.year)).reduce((n, x) => n + x.amount, 0);
    const state =
      c.kind === 'none'
        ? 'none'
        : c.assignments.every((a) => a.rate === null)
          ? 'undecided'
          : c.assignments.every((a) => a.rate === 0)
            ? 'absent'
            : amount === 0 && r.excluded.some((x) => x.reason === 'NO_SALARY' && here(c.year)(x))
              ? 'noSalary'
              : 'amount';
    return { year: c.year, start: c.period.start, end: c.period.end, amount, state };
  });
}

export interface RemainingScope {
  start: YearMonth;
  end: YearMonth;
  /** rest: 기준월부터 남은 달 / past: 지난 기간 전체(참고) / full: 앞으로의 기간 전체 */
  basis: 'rest' | 'past' | 'full';
}

/** 잔여를 계산할 달: 기준월이 기간 안이면 기준월부터 */
export function remainingScope(s: Pick<Scope, 'start' | 'end'>, baseMonth: YearMonth): RemainingScope {
  if (compareYm(s.end, baseMonth) < 0) return { start: s.start, end: s.end, basis: 'past' };
  if (compareYm(baseMonth, s.start) < 0) return { start: s.start, end: s.end, basis: 'full' };
  return { start: baseMonth, end: s.end, basis: 'rest' };
}

export interface Remaining {
  /** 재직·휴직 아님인 달 수. 0이면 계산할 달이 없음 */
  months: number;
  /** 잔여가 가장 적은 달의 잔여 참여율 (bp). 상한을 넘은 달은 0 */
  minBp: number;
  /** 달마다 잔여가 다름 */
  varies: boolean;
  /** 잔여가 같은 이어진 달끼리 묶은 구간 (계산에 넣은 달만, 시간순) */
  runs: { start: YearMonth; end: YearMonth; bp: number }[];
  /** 추가 가능 금액(원). 연봉이 하나도 없으면 없음 */
  amount?: number;
  /** 연봉이 없는 달이 일부 있어 금액에서 빠짐 */
  someNoSalary: boolean;
  /** 그 기간에 참여율 미정 배정이 있음 (0%로 보고 계산) */
  undecided: boolean;
  /** 3책5공 상한에 이미 닿은 달. 추가 과제 여력의 [3책5공] 제외와 같은 판정 (D58) */
  limit?: LimitReached & { months: YearMonth[]; /** 재직하는 모든 달 */ all: boolean };
}

function headroomRuns(ms: readonly { month: YearMonth; headroomBp: number }[]): Remaining['runs'] {
  const out: Remaining['runs'] = [];
  for (const m of ms) {
    const last = out.at(-1);
    if (last && last.bp === m.headroomBp && ymToIndex(m.month) === ymToIndex(last.end) + 1) last.end = m.month;
    else out.push({ start: m.month, end: m.month, bp: m.headroomBp });
  }
  return out;
}

const VIRTUAL = { name: '', countsTowardLimit: false, partialMonth: 'daily', roundingOverride: { unit: 1, position: 'cell' }, savedAt: '' } as const;

/** 사람마다 잔여 참여율과 추가 가능 금액. 그 기간에 재직하지 않는 사람은 months = 0 */
export function computeRemaining(d: Dataset, s: Pick<RemainingScope, 'start' | 'end'>): Map<string, Remaining> {
  const cap = computeCapacity(d, { ...VIRTUAL, id: 'remaining', start: s.start, end: s.end, rulePresetId: d.presets[0]?.id ?? 'default' });
  const found = new Map(cap.persons.map((p) => [p.personId, p]));
  return new Map(
    d.persons.map((p): [string, Remaining] => {
      const c = found.get(p.id);
      const ms = c?.months.filter((m) => m.reason !== 'beforeHire' && m.reason !== 'afterResign' && m.reason !== 'leave') ?? [];
      const heads = ms.map((m) => m.headroomBp);
      const limited = ms.filter((m) => m.limit);
      const most = (k: 'concurrent' | 'pi') => {
        const n = Math.max(0, ...limited.map((m) => m.limit![k] ?? 0));
        return n > 0 ? { [k]: n } : {};
      };
      // 잔여가 0인 달은 급여를 보지 않으므로 연봉이 전혀 없는지는 급여 이력으로 판단
      const noSalary = ms.filter((m) => m.reason === 'noSalary').length;
      const none = p.salaryHistory.length === 0 || (noSalary > 0 && noSalary === ms.filter((m) => m.headroomBp > 0).length);
      return [
        p.id,
        {
          months: ms.length,
          minBp: heads.length > 0 ? Math.min(...heads) : 0,
          varies: new Set(heads).size > 1,
          runs: headroomRuns(ms),
          ...(none ? {} : { amount: c?.amount ?? 0 }),
          someNoSalary: !none && noSalary > 0,
          undecided: c?.undecided ?? false,
          ...(limited.length > 0 ? { limit: { ...most('concurrent'), ...most('pi'), months: limited.map((m) => m.month), all: limited.length === ms.length } } : {}),
        },
      ];
    }),
  );
}
