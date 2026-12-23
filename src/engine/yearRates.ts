/**
 * 연차별 참여율 칸 ↔ 배정 (순수 함수, D53).
 * - 저장은 지금 배정 구조 그대로다: 연차마다 한 줄, autoYear = 그 연차. 빈칸 = 참여율 미정(null), 0 = 불참.
 * - 자동 기간 = 연차 시작일·입사일 중 늦은 날 ~ 연차 종료일·퇴사일 중 빠른 날. 과제 연차·입사일·퇴사일이 바뀌면 다시 맞춘다.
 * - 직접 정한 기간(autoYear 없음)은 바꾸지 않는다. 여러 연차에 걸친 배정의 한 연차를 고치면 그 연차만 나누고 다른 연차 금액은 그대로다.
 */
import type { Assignment, Dataset, Person, Project, ProjectPeriod } from '../domain/types';
import { endDateOf, isYmOrDate, startDateOf } from '../domain/yearMonth';
import { asEnd, asStart, samePeriod } from './periods';
import { dayAfter, dayBefore } from './split';
import { suggestFundSource } from './suggest';

type Span = { start: string; end: string };
type Data = Pick<Dataset, 'persons' | 'projects' | 'assignments' | 'company'>;

const readable = (x: Span) => isYmOrDate(x.start) && isYmOrDate(x.end);
const periodsOf = (p: Project): ProjectPeriod[] => p.periods.filter(readable).sort((a, b) => a.year - b.year);
const overlaps = (a: Span, b: Span) => startDateOf(a.start) <= endDateOf(b.end) && startDateOf(b.start) <= endDateOf(a.end);
const ofPair = (a: Assignment, personId: string, projectId: string) => a.personId === personId && a.projectId === projectId;

/** 그 연차의 자동 참여 기간. 없는 연차이거나 재직 기간과 겹치지 않으면 null */
export function autoPeriod(project: Project, person: Pick<Person, 'hireDate' | 'resignDate'>, year: number): Span | null {
  const period = periodsOf(project).find((x) => x.year === year);
  if (!period) return null;
  const from = startDateOf(period.start);
  const to = endDateOf(period.end);
  const start = person.hireDate && person.hireDate > from ? person.hireDate : from;
  const end = person.resignDate && person.resignDate < to ? person.resignDate : to;
  return start > end ? null : { start: asStart(start), end: asEnd(end) };
}

export type YearCell = { year: number; period: ProjectPeriod; assignments: Assignment[] } & (
  | { kind: 'none' }
  /** 그 연차 참여율이 하나. null = 미정 */
  | { kind: 'single'; rate: number | null }
  /** 연차 중간에 바뀌거나(→) 같은 때 여러 건(+). 칸에서 고칠 수 없음 */
  | { kind: 'mixed'; text: string }
);

const rateText = (r: number | null) => (r === null ? '미정' : `${r}%`);

/** 사람 × 과제의 연차별 참여율 칸 */
export function yearCells(d: Pick<Dataset, 'projects' | 'assignments'>, personId: string, projectId: string): YearCell[] {
  const project = d.projects.find((p) => p.id === projectId);
  if (!project) return [];
  const mine = d.assignments.filter((a) => ofPair(a, personId, projectId) && readable(a)).sort((a, b) => (startDateOf(a.start) < startDateOf(b.start) ? -1 : 1));
  return periodsOf(project).map((period) => {
    const list = mine.filter((a) => overlaps(a, period));
    const base = { year: period.year, period, assignments: list };
    if (list.length === 0) return { ...base, kind: 'none' };
    const parallel = list.some((a, i) => list.slice(i + 1).some((b) => overlaps(a, b)));
    if (!parallel && list.every((a) => a.rate === list[0]!.rate)) return { ...base, kind: 'single', rate: list[0]!.rate };
    return { ...base, kind: 'mixed', text: list.map((a) => rateText(a.rate)).join(parallel ? ' + ' : ' → ') };
  });
}

/** 연차 칸의 참여율을 바꾼 새 배정 목록. 여러 참여율이 섞인 칸이면 null (배정 창에서 고침) */
export function setYearRate(
  d: Data,
  req: { personId: string; projectId: string; year: number; rate: number | null; newId: () => string },
): Assignment[] | null {
  const { personId, projectId, year, rate, newId } = req;
  const project = d.projects.find((p) => p.id === projectId);
  const person = d.persons.find((p) => p.id === personId);
  const cell = yearCells(d, personId, projectId).find((c) => c.year === year);
  if (!project || !person || !cell || cell.kind === 'mixed') return null;
  const auto = autoPeriod(project, person, year);
  if (cell.kind === 'none') {
    const like = d.assignments.find((a) => ofPair(a, personId, projectId));
    // 재직 기간과 겹치지 않아도 넣은 값은 남기고, 입사 전·퇴사 후 오류로 알린다
    const span = auto ?? { start: cell.period.start, end: cell.period.end };
    return [...d.assignments, { ...newRow(d, project, person, year, span, newId()), rate, ...(like ? { role: like.role, fundSource: like.fundSource } : {}) }];
  }
  const targets = new Set(cell.assignments.map((a) => a.id));
  return d.assignments.flatMap((a) => (targets.has(a.id) ? cutYear(a, cell.period, auto, newId).map((x) => (x.inYear ? { ...x.row, rate } : x.row)) : [a]));
}

/** 배정을 연차 경계에서 나눔. 첫 조각이 원래 id를 유지. 연차 안에 다 들어 있으면 그대로 */
function cutYear(a: Assignment, period: ProjectPeriod, auto: Span | null, newId: () => string): { row: Assignment; inYear: boolean }[] {
  const from = startDateOf(period.start);
  const to = endDateOf(period.end);
  const before = startDateOf(a.start) < from;
  const after = endDateOf(a.end) > to;
  if (!before && !after) return [{ row: a, inYear: true }];
  const base = { ...a };
  delete base.autoYear;
  const mid: Span = { start: before ? period.start : a.start, end: after ? period.end : a.end };
  const pieces: { row: Assignment; inYear: boolean }[] = [
    ...(before ? [{ row: { ...base, end: asEnd(dayBefore(from)) }, inYear: false }] : []),
    { row: { ...base, ...mid, ...(auto && samePeriod(auto, mid) ? { autoYear: period.year } : {}) }, inYear: true },
    ...(after ? [{ row: { ...base, start: asStart(dayAfter(to)) }, inYear: false }] : []),
  ];
  return pieces.map((p, i) => (i === 0 ? p : { ...p, row: { ...p.row, id: newId() } }));
}

function newRow(d: Data, project: Project, person: Person, year: number, span: Span, id: string): Assignment {
  return {
    id,
    personId: person.id,
    projectId: project.id,
    role: 'member',
    ...span,
    rate: null,
    fundSource: suggestFundSource(person, project, d.company).source,
    autoYear: year,
  };
}

/** 인원 불러오기: 참여할 수 있는 연차마다 미정 배정을 만든다. 이미 배정이 있는 사람은 건너뜀 */
export function addPeople(d: Data, projectId: string, personIds: readonly string[], newId: () => string): Assignment[] {
  const project = d.projects.find((p) => p.id === projectId);
  if (!project) return d.assignments;
  const added = personIds.flatMap((id) => {
    const person = d.persons.find((p) => p.id === id);
    if (!person || d.assignments.some((a) => ofPair(a, id, projectId))) return [];
    return periodsOf(project).flatMap((x) => {
      const span = autoPeriod(project, person, x.year);
      return span ? [newRow(d, project, person, x.year, span, newId())] : [];
    });
  });
  return added.length > 0 ? [...d.assignments, ...added] : d.assignments;
}

/**
 * 자동 기간 배정(autoYear)을 지금 과제 연차·재직 기간에 다시 맞춘다. 직접 정한 기간은 그대로.
 * - 없어진 연차의 자동 배정은 지운다 (화면이 먼저 yearRatesLost로 알림)
 * - 재직 기간과 겹치지 않게 된 연차: 미정·불참이면 지우고, 참여율이 있으면 연차 전체로 남겨 입사 전·퇴사 후 오류로 알린다
 * - before(고치기 전 과제)를 주면 새로 생긴 연차에 미정 배정을 더한다 (자동 배정이 있던 사람만)
 */
export function refitAuto(d: Data, before?: Project, newId?: () => string): Assignment[] {
  if (!d.assignments.some((a) => a.autoYear !== undefined)) return d.assignments;
  let changed = false;
  const out: Assignment[] = [];
  const lastAuto = new Map<string, Assignment>();
  for (const a of d.assignments) {
    const project = d.projects.find((p) => p.id === a.projectId);
    const person = d.persons.find((p) => p.id === a.personId);
    if (a.autoYear === undefined || !project || !person) {
      out.push(a);
      continue;
    }
    lastAuto.set(`${a.personId}|${a.projectId}`, a);
    const period = periodsOf(project).find((x) => x.year === a.autoYear);
    const span = autoPeriod(project, person, a.autoYear) ?? (period && a.rate ? { start: period.start, end: period.end } : null);
    if (!span) {
      changed = true;
    } else if (span.start !== a.start || span.end !== a.end) {
      changed = true;
      out.push({ ...a, ...span });
    } else out.push(a);
  }
  const now = before && d.projects.find((p) => p.id === before.id);
  if (now && newId) {
    const old = new Set(before.periods.map((x) => x.year));
    for (const x of periodsOf(now).filter((y) => !old.has(y.year)))
      for (const like of [...lastAuto.values()].filter((a) => a.projectId === now.id)) {
        const person = d.persons.find((p) => p.id === like.personId)!;
        const span = autoPeriod(now, person, x.year);
        if (!span) continue;
        changed = true;
        // 그 사람의 마지막 자동 배정 바로 뒤에 (없으면 맨 끝)
        const at = out.reduce((n, a, i) => (ofPair(a, like.personId, now.id) && a.autoYear !== undefined ? i + 1 : n), out.length);
        out.splice(at, 0, { ...like, ...span, id: newId(), rate: null, autoYear: x.year });
      }
  }
  return changed ? out : d.assignments;
}

/** 연차가 없어지면 지워질 참여율: '3차 참여율 2명' (미정·불참은 빼고) */
export function yearRatesLost(d: Pick<Dataset, 'assignments'>, projectId: string, keepYears: readonly number[]): string[] {
  const lost = new Map<number, Set<string>>();
  for (const a of d.assignments)
    if (a.projectId === projectId && a.autoYear !== undefined && a.rate && !keepYears.includes(a.autoYear))
      lost.set(a.autoYear, new Set(lost.get(a.autoYear)).add(a.personId));
  return [...lost].sort((x, y) => x[0] - y[0]).map(([year, people]) => `${year}차 참여율 ${people.size}명`);
}
