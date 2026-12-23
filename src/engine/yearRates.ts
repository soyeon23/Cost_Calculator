/**
 * 연차별 참여율 칸 ↔ 배정 (순수 함수, D53·D61). 인원·참여율 표, 사람별 배정 창, 엑셀 불러오기가 모두 이 함수를 쓴다.
 * - 저장은 지금 배정 구조 그대로다: 연차마다 한 줄, autoYear = 그 연차. 배정 없음 = 미참여(빈칸), null = 참여율 미정, 0 = 불참.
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
  if (cell.kind === 'single' && cell.rate === rate) return d.assignments; // 그대로면 나누지 않음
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

type YearRef = { personId: string; projectId: string; year: number; newId: () => string };
export type Attrs = Partial<Pick<Assignment, 'role' | 'fundSource'>>;

/** 그 연차와 겹치는 배정을 연차 경계에서 나누고, 연차 안의 조각만 바꿈(null = 지움). 겹치는 배정이 없으면 목록 그대로 */
function editYear(d: Data, ref: YearRef, fn: (row: Assignment) => Assignment | null): Assignment[] {
  const cell = yearCells(d, ref.personId, ref.projectId).find((c) => c.year === ref.year);
  const project = d.projects.find((p) => p.id === ref.projectId);
  const person = d.persons.find((p) => p.id === ref.personId);
  if (!cell || !project || !person || cell.assignments.length === 0) return d.assignments;
  const auto = autoPeriod(project, person, ref.year);
  const targets = new Set(cell.assignments.map((a) => a.id));
  return d.assignments.flatMap((a) =>
    targets.has(a.id)
      ? cutYear(a, cell.period, auto, ref.newId).flatMap(({ row, inYear }) => {
          const next = inYear ? fn(row) : row;
          return next ? [next] : [];
        })
      : [a],
  );
}

/** 이 해 참여 빼기: 그 연차의 배정만 지움 (빈칸 = 미참여, D61). 다른 연차는 그대로 */
export const removeYear = (d: Data, ref: YearRef): Assignment[] => editYear(d, ref, () => null);

/** 그 연차만 재원·역할 바꾸기 (표의 칸 메뉴). 이미 같으면 나누지 않음 */
export function setYearAttrs(d: Data, req: YearRef & { attrs: Attrs }): Assignment[] {
  const cell = yearCells(d, req.personId, req.projectId).find((c) => c.year === req.year);
  if (!cell || cell.assignments.every((a) => sameAttrs(a, req.attrs))) return d.assignments;
  return editYear(d, req, (row) => ({ ...row, ...req.attrs }));
}

/** 그 사람·과제의 모든 배정의 재원·역할 바꾸기 (배정 창의 과제 행) */
export function setPairAttrs(d: Pick<Dataset, 'assignments'>, personId: string, projectId: string, attrs: Attrs): Assignment[] {
  if (d.assignments.every((a) => !ofPair(a, personId, projectId) || sameAttrs(a, attrs))) return d.assignments;
  return d.assignments.map((a) => (ofPair(a, personId, projectId) ? { ...a, ...attrs } : a));
}

const sameAttrs = (a: Assignment, attrs: Attrs) => (attrs.role ?? a.role) === a.role && (attrs.fundSource ?? a.fundSource) === a.fundSource;

/** 한 연차 안의 '기간 – 참여율' 한 줄. id = 원래 배정(재원·역할을 이어받음) */
export interface YearLine {
  id?: string;
  start: string;
  end: string;
  rate: number | null;
}

/** 그 연차의 줄. 여러 연차에 걸친 배정은 연차 안으로 잘라 보여 줌 */
export function yearLines(d: Pick<Dataset, 'projects' | 'assignments'>, personId: string, projectId: string, year: number): YearLine[] {
  const cell = yearCells(d, personId, projectId).find((c) => c.year === year);
  if (!cell) return [];
  const { period } = cell;
  return cell.assignments.map((a) => ({
    id: a.id,
    start: startDateOf(a.start) < startDateOf(period.start) ? period.start : a.start,
    end: endDateOf(a.end) > endDateOf(period.end) ? period.end : a.end,
    rate: a.rate,
  }));
}

/** 그 연차를 '기간 – 참여율' 줄로 바꿈 (기간 나누기·기간 직접 정하기). 자동 기간과 같은 한 줄이면 자동 배정으로 */
export function setYearLines(d: Data, req: YearRef & { lines: readonly YearLine[] }): Assignment[] {
  const { personId, projectId, year, lines, newId } = req;
  const project = d.projects.find((p) => p.id === projectId);
  const person = d.persons.find((p) => p.id === personId);
  const cell = yearCells(d, personId, projectId).find((c) => c.year === year);
  if (!project || !person || !cell) return d.assignments;
  const now = yearLines(d, personId, projectId, year);
  if (now.length === lines.length && lines.every((l, i) => l.id === now[i]!.id && l.rate === now[i]!.rate && samePeriod(l, now[i]!))) return d.assignments;

  const auto = autoPeriod(project, person, year);
  const like = cell.assignments[0] ?? d.assignments.find((a) => ofPair(a, personId, projectId)) ?? newRow(d, project, person, year, cell.period, '');
  const rest = removeYear(d, req);
  const used = new Set(rest.map((a) => a.id));
  const rows = lines.map((l): Assignment => {
    const { autoYear: _, ...source } = cell.assignments.find((a) => a.id === l.id) ?? like;
    const id = l.id !== undefined && !used.has(l.id) ? l.id : newId();
    used.add(id);
    const single = lines.length === 1 && auto !== null && samePeriod(auto, l);
    return { ...source, id, start: l.start, end: l.end, rate: l.rate, ...(single ? { autoYear: year } : {}) };
  });
  // 원래 있던 자리에 넣음 (없던 칸이면 맨 뒤)
  const first = d.assignments.findIndex((a) => cell.assignments.includes(a));
  if (first < 0) return [...rest, ...rows];
  const ahead = new Set(d.assignments.slice(0, first).map((a) => a.id));
  const from = startDateOf(cell.period.start);
  const pos = rest.filter((a) => ahead.has(a.id) || (a.id === d.assignments[first]!.id && startDateOf(a.start) < from)).length;
  return [...rest.slice(0, pos), ...rows, ...rest.slice(pos)];
}

const clip = (a: Assignment, from: string, to: string): Assignment => ({
  ...a,
  start: startDateOf(a.start) < from ? asStart(from) : a.start,
  end: endDateOf(a.end) > to ? asEnd(to) : a.end,
});

/** 과제 전체 기간(첫 연차 시작 ~ 마지막 연차 끝) 밖의 배정 기간. 연차 칸에는 보이지 않음 */
export function outsideSpans(d: Pick<Dataset, 'projects' | 'assignments'>, personId: string, projectId: string): Required<Pick<YearLine, 'id' | 'start' | 'end' | 'rate'>>[] {
  const project = d.projects.find((p) => p.id === projectId);
  const span = project && wholeSpan(project);
  return d.assignments
    .filter((a) => ofPair(a, personId, projectId) && readable(a))
    .flatMap((a) => {
      const row = ({ start, end }: Span) => ({ id: a.id, start, end, rate: a.rate });
      const s = startDateOf(a.start);
      const e = endDateOf(a.end);
      if (!span || e < span.from || s > span.to) return [row(a)];
      return [
        ...(s < span.from ? [row({ start: a.start, end: asEnd(dayBefore(span.from)) })] : []),
        ...(e > span.to ? [row({ start: asStart(dayAfter(span.to)), end: a.end })] : []),
      ];
    });
}

/** 과제 기간 밖 부분만 잘라 냄. 계상되던 금액은 그대로 (기간 밖은 원래 계상 제외) */
export function trimOutside(d: Pick<Dataset, 'projects' | 'assignments'>, personId: string, projectId: string): Assignment[] {
  const outside = new Set(outsideSpans(d, personId, projectId).map((x) => x.id));
  if (outside.size === 0) return d.assignments;
  const project = d.projects.find((p) => p.id === projectId);
  const span = project && wholeSpan(project);
  return d.assignments.flatMap((a) => {
    if (!outside.has(a.id)) return [a];
    return !span || endDateOf(a.end) < span.from || startDateOf(a.start) > span.to ? [] : [clip(a, span.from, span.to)];
  });
}

function wholeSpan(p: Project): { from: string; to: string } | undefined {
  const list = periodsOf(p);
  if (list.length === 0) return undefined;
  return { from: list.map((x) => startDateOf(x.start)).sort()[0]!, to: list.map((x) => endDateOf(x.end)).sort().at(-1)! };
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
