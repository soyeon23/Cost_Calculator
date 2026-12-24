/**
 * 사람별 배정 창 (수정 묶음 3, D63): 한 사람의 모든 과제 × 연차별 참여율을 한 번에 입력한다.
 * - 고치는 동안에는 배정 목록의 사본(draft)만 바꾸고, [적용]에서 한꺼번에 저장한다. 바꾸는 함수는 인원·참여율 표와 같다(engine/yearRates.ts).
 * - 재원·역할은 그 과제의 모든 연차에 적용. 연차마다 다르면 '연차마다 다름'으로 두고, 고르기 전에는 바꾸지 않는다.
 * - 기간 나누기·기간 직접 정하기는 칸 아래 '기간 – 참여율' 줄에서 (sheet/lines.ts).
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { DATE_HINT, readDate } from '../../domain/dateInput';
import type { Assignment, Dataset, FundSource, Person, Project, ProjectPeriod, Role } from '../../domain/types';
import { endDateOf, isYmOrDate, ymOf, ymYear } from '../../domain/yearMonth';
import { NO_TOTAL, totalText, yearTotals } from '../../engine/rateSheet';
import { FUND_SOURCE_LABEL, NEW_HIRE_NOTICE, selectableFundSources, SPECIALIST_NOTICE, suggestFundSource } from '../../engine/suggest';
import { autoPeriod, outsideSpans, removeYear, setPairAttrs, setYearLines, setYearRate, trimOutside, yearCells, yearLines, type Attrs, type YearCell, type YearLine } from '../../engine/yearRates';
import { computeRemaining, remainingScope } from '../../engine/yearView';
import { useApp } from '../../store';
import { thisMonth } from '../calculator/model';
import { overlapsRanges } from '../calculator/split';
import { fullRange } from '../calculator/tags';
import { LimitTag, RemainingRate } from '../cards/PersonRow';
import { navStore, useNav, type AssignRequest } from '../nav';
import { btn, cx, getReport, inputCls, LEVEL_TEXT, newId, todayDate } from '../util';
import { byStart, cutLines, halve, lineError, linesOverlap, mergeLines, moveEdge } from './lines';
import { RATE_HINT, rateLabel, readRateText, ROLE_LABEL } from './model';
import { focusCell, moveByKey, RateCell, yearCellValue } from './RateCell';

export function PersonAssignDialog() {
  const req = useNav((s) => s.assign);
  const d = useApp((s) => s.dataset);
  const person = req && d.persons.find((p) => p.id === req.personId);
  return req && person ? <Dialog key={person.id} req={req} d={d} person={person} /> : null;
}

const keyOf = (projectId: string, year: number) => `${projectId}|${year}`;
const projectName = (p: Project) => p.name || p.code || '(과제명 없음)';
const calendarYears = (x: { start: string; end: string }) => [...new Set([ymYear(ymOf(x.start)), ymYear(ymOf(x.end))])].join('~');
const validPeriods = (p: Project) => p.periods.filter((x) => isYmOrDate(x.start) && isYmOrDate(x.end));
const isEnded = (p: Project, today: string) => validPeriods(p).length > 0 && validPeriods(p).every((x) => endDateOf(x.end) < today);

type OpenLines = ReadonlyMap<string, YearLine[]>;

/** 처음부터 펼쳐 둘 줄: 기간 나누기로 연 칸, 상한을 넘은 구간이 걸친 칸 */
function initialLines(d: Dataset, req: AssignRequest): OpenLines {
  const out = new Map<string, YearLine[]>();
  for (const p of d.projects)
    for (const c of yearCells(d, req.personId, p.id)) {
      if (c.kind === 'none') continue;
      const lines = yearLines(d, req.personId, p.id, c.year);
      if (req.split && p.id === req.projectId && c.year === req.year) out.set(keyOf(p.id, c.year), lines.length > 1 ? lines : (halve(lines[0]!) ?? lines));
      if (req.overRanges) {
        const cut = cutLines(lines, req.overRanges);
        if (cut.length > lines.length) out.set(keyOf(p.id, c.year), cut);
      }
    }
  return out;
}

function Dialog({ req, d, person }: { req: AssignRequest; d: Dataset; person: Person }) {
  const update = useApp((s) => s.update);
  const today = todayDate();
  const [draft, setDraft] = useState(d.assignments);
  /** 배정이 아직 없는 과제에서 먼저 고른 재원·역할 */
  const [pending, setPending] = useState<ReadonlyMap<string, Attrs>>(new Map());
  const [open, setOpen] = useState<OpenLines>(() => initialLines(d, req));
  const [message, setMessage] = useState<string>();
  const area = useRef<HTMLDivElement>(null);
  const now: Dataset = { ...d, assignments: draft };

  const ended = d.projects.filter((p) => isEnded(p, today));
  const [showEnded, setShowEnded] = useState(() => ended.some((p) => p.id === req.projectId || [...open.keys()].some((k) => k.startsWith(`${p.id}|`))));
  const projects = d.projects.filter((p) => showEnded || !ended.includes(p));

  const mine = useMemo<Dataset>(
    () => ({ ...d, persons: [person], assignments: draft.filter((a) => a.personId === person.id), externalParticipations: d.externalParticipations.filter((x) => x.personId === person.id) }),
    [d, person, draft],
  );
  const result = getReport(mine);

  const close = () => navStore.getState().openAssign(undefined);
  const askClose = () => {
    const badInput = area.current?.querySelector('[aria-invalid=true], [data-editing=true]');
    if ((draft !== d.assignments || badInput) && !window.confirm('적용하지 않은 변경이 있습니다.\n저장하지 않고 닫을까요?')) return;
    close();
  };

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const row = projects.findIndex((p) => p.id === req.projectId);
    const col = row < 0 ? -1 : yearCells(d, person.id, projects[row]!.id).findIndex((c) => c.year === req.year);
    focusCell(area.current, Math.max(0, row), Math.max(0, col));
    if (row > 0) area.current?.querySelector(`[data-project="${row}"]`)?.scrollIntoView?.({ block: 'nearest' });
    const from = opener?.closest('[data-cell]');
    return () => (from?.querySelector<HTMLElement>('input, button') ?? opener)?.focus?.(); // 닫으면 열었던 칸으로 (입력칸이 '30→50%' 버튼으로 바뀌었어도)
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const ref = (projectId: string, year: number) => ({ personId: person.id, projectId, year, newId: () => newId('asg') });
  const setLines = (key: string, lines: YearLine[] | undefined) =>
    setOpen((m) => {
      const next = new Map(m);
      if (lines && lines.length > 0) next.set(key, lines);
      else next.delete(key);
      return next;
    });

  const changeRate = (p: Project, c: YearCell, rate: number | null) => {
    setMessage(undefined);
    let next = setYearRate(now, { ...ref(p.id, c.year), rate });
    if (!next) return;
    const attrs = pending.get(p.id);
    if (attrs) next = setPairAttrs({ assignments: next }, person.id, p.id, attrs);
    setDraft(next);
    const key = keyOf(p.id, c.year);
    const lines = open.get(key);
    if (lines) setLines(key, lines.map((l) => ({ ...l, rate }))); // 나누는 중이면 모든 줄에
  };
  const remove = (p: Project, year: number) => {
    setMessage(undefined);
    setDraft(removeYear(now, ref(p.id, year)));
    setLines(keyOf(p.id, year), undefined);
  };
  /** 줄을 고침: 모두 맞는 값일 때만 사본에 반영 */
  const changeLines = (p: Project, c: YearCell, edited: YearLine[]) => {
    setMessage(undefined);
    const key = keyOf(p.id, c.year);
    if (edited.some((l) => lineError(l, c.period))) return setLines(key, edited);
    const lines = [...edited].sort(byStart);
    const merged = mergeLines(lines);
    const assignments = setYearLines(now, { ...ref(p.id, c.year), lines: merged.lines });
    const saved = yearLines({ ...now, assignments }, person.id, p.id, c.year);
    setDraft(assignments);
    setLines(key, saved.length === merged.lines.length ? lines.map((l, i) => ({ ...l, id: saved[merged.groups[i]!]!.id })) : lines);
  };
  const setAttrs = (p: Project, attrs: Attrs) => {
    setMessage(undefined);
    if (draft.some((a) => a.personId === person.id && a.projectId === p.id)) setDraft(setPairAttrs(now, person.id, p.id, attrs));
    else setPending((m) => new Map(m).set(p.id, { ...m.get(p.id), ...attrs }));
  };

  const apply = () => {
    if (area.current?.querySelector('[data-cell-popup]')) return setMessage('비운 칸을 미정으로 둘지, 참여를 뺄지 먼저 고르세요');
    const bad = area.current?.querySelector<HTMLElement>('[aria-invalid=true]');
    const wrong = projects.some((p) => yearCells(now, person.id, p.id).some((c) => open.get(keyOf(p.id, c.year))?.some((l) => lineError(l, c.period))));
    if (bad || wrong) {
      bad?.focus();
      return setMessage('고칠 칸이 있음 · 빨간 칸을 고친 뒤 적용하세요');
    }
    if (draft !== d.assignments) update((x) => ({ ...x, assignments: draft }));
    close();
  };

  const move = (row: number, col: number, dx: number, dy: number) => focusCell(area.current, row + dy, col + dx);
  // 이 사람만으로 계산한 보고서라 과제 단위 판정(현금 비율·협약 인건비)은 쓰지 않음
  const issues = result.ok ? result.report.issues.filter((i) => i.level !== 'info' && (i.personId !== undefined || i.assignmentId !== undefined)) : [];
  const mineNow = draft.filter((a) => a.personId === person.id);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/20 py-8" onMouseDown={(e) => e.target === e.currentTarget && askClose()}>
      <div
        ref={area}
        role="dialog"
        aria-modal="true"
        aria-label={`${person.name} 배정`}
        className="w-[68rem] max-w-[96vw] rounded-2xl bg-white text-sm shadow-xl"
        onKeyDown={(e: KeyboardEvent) => {
          // 칸의 작은 선택지가 떠 있으면 그것만 닫힘. 뒤에 열린 상세 패널은 닫지 않음
          if (e.key !== 'Escape' || document.querySelector('[data-cell-popup]')) return;
          e.nativeEvent.stopPropagation();
          askClose();
        }}
      >
        <div className="flex items-baseline gap-3 px-5 pt-4 pb-2">
          <h2 className="text-lg font-bold">{person.name || '(이름 없음)'} 배정</h2>
          <p className="text-[13px] text-slate-600">빈칸(·) = 미참여 · 미정(? 입력) = 참여율 모름 · 0% = 불참</p>
          {ended.length > 0 && (
            <button type="button" className="ml-auto text-[13px] text-brand-700 hover:underline" aria-expanded={showEnded} onClick={() => setShowEnded(!showEnded)}>
              {showEnded ? '종료 과제 숨기기' : `종료 과제 보기 (${ended.length})`}
            </button>
          )}
        </div>

        <div className="max-h-[calc(100vh-20rem)] min-h-32 overflow-auto border-y border-sage-200 px-5">
          {projects.length === 0 && <p className="py-6 text-center text-[13px] text-slate-500">진행 중인 과제 없음 · 먼저 '+ 과제'로 추가하세요</p>}
          {projects.map((p, row) => (
            <ProjectRow
              key={p.id}
              row={row}
              d={now}
              person={person}
              project={p}
              pending={pending.get(p.id)}
              open={open}
              overRanges={req.overRanges ?? []}
              overOf={(c) => result.ok && c.kind !== 'none' && result.report.issues.some((i) => i.code === 'RATE_OVER' && i.month && overlapsRanges(c.period, [{ start: i.month, end: i.month }]) && c.assignments.some((a) => overlapsRanges(a, [{ start: i.month!, end: i.month! }])))}
              onRate={(c, rate) => changeRate(p, c, rate)}
              onRemove={(c) => remove(p, c.year)}
              onLines={(c, lines) => changeLines(p, c, lines)}
              onClose={(c) => setLines(keyOf(p.id, c.year), undefined)}
              onOpen={(c, lines) => setLines(keyOf(p.id, c.year), lines)}
              onAttrs={(a) => setAttrs(p, a)}
              onTrim={() => setDraft(trimOutside(now, person.id, p.id))}
              onMove={(col, dx, dy) => move(row, col, dx, dy)}
            />
          ))}
        </div>

        <div className="space-y-2 px-5 pt-3 pb-4">
          <Totals d={mine} person={person} projects={projects} result={result} />
          {issues.length > 0 && (
            <ul className="max-h-24 space-y-0.5 overflow-auto text-[13px]" data-testid="assign-issues">
              {issues.map((i, k) => (
                <li key={k} className={LEVEL_TEXT[i.level]}>
                  {i.message}
                </li>
              ))}
            </ul>
          )}
          <p className="text-[13px] text-slate-500">
            {NEW_HIRE_NOTICE}
            {mineNow.some((a) => a.fundSource === 'cashSpecialist') && ` · ${SPECIALIST_NOTICE}`}
          </p>
          <div className="flex items-center justify-end gap-2">
            {message && (
              <p role="alert" className="mr-auto text-[13px] text-red-700">
                {message}
              </p>
            )}
            <button type="button" className={cx(btn.base, btn.secondary)} onClick={close}>
              취소
            </button>
            <button type="button" className={cx(btn.base, btn.primary)} onClick={apply}>
              적용
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 연도별 합계 (모든 과제 + 외부 과제): 그 해 가장 높은 달. 인원·참여율 표의 '합계'와 같은 값 */
function Totals({ d, person, projects, result }: { d: Dataset; person: Person; projects: Project[]; result: ReturnType<typeof getReport> }) {
  const spans = [...projects.flatMap(validPeriods), ...d.externalParticipations, ...d.assignments].filter((x) => isYmOrDate(x.start) && isYmOrDate(x.end));
  if (!result.ok) return <p className="text-red-700">계산 오류: {result.message}</p>;
  if (spans.length === 0) return null;
  const from = Math.min(...spans.map((x) => ymYear(ymOf(x.start))));
  const to = Math.max(...spans.map((x) => ymYear(ymOf(x.end))));
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-1" data-testid="assign-totals" aria-live="polite">
      <span className="text-[13px] leading-5 text-slate-600">
        합계 (모든 과제 + 외부 과제, 가장 높은 달)
        <span className="block">잔여 (올해는 이번 달부터 남은 달)</span>
      </span>
      {Array.from({ length: to - from + 1 }, (_, i) => from + i).map((y) => {
        const t = yearTotals(result.report, y).get(person.id) ?? NO_TOTAL;
        const rest = remainingScope({ start: `${y}-01`, end: `${y}-12` }, thisMonth());
        const left = computeRemaining(d, rest).get(person.id);
        return (
          <div key={y} className="text-sm leading-5 whitespace-nowrap">
            <span data-testid={`assign-total-${y}`}>
              <span className="text-[13px] text-slate-600">{y}년</span>{' '}
              <span className={cx('num font-semibold', t.overMonths.length > 0 && 'text-red-700')} title={t.overMonths.length > 0 ? `상한 초과 ${t.overMonths.length}개월` : undefined}>
                {totalText(t)}
              </span>{' '}
              {left && <LimitTag value={left} />}
            </span>
            <div className="flex gap-1" data-testid={`assign-left-${y}`}>
              <span className="text-[13px] text-slate-600">잔여</span>
              <RemainingRate value={left} tagless />
            </div>
          </div>
        );
      })}
    </div>
  );
}

const MIXED = '';

function ProjectRow(props: {
  row: number;
  d: Dataset;
  person: Person;
  project: Project;
  pending: Attrs | undefined;
  open: OpenLines;
  overRanges: { start: string; end: string }[];
  overOf: (c: YearCell) => boolean;
  onRate: (c: YearCell, rate: number | null) => void;
  onRemove: (c: YearCell) => void;
  onLines: (c: YearCell, lines: YearLine[]) => void;
  onOpen: (c: YearCell, lines: YearLine[]) => void;
  onClose: (c: YearCell) => void;
  onAttrs: (a: Attrs) => void;
  onTrim: () => void;
  onMove: (col: number, dx: number, dy: number) => void;
}) {
  const { d, person, project: p, open } = props;
  const name = projectName(p);
  const cells = yearCells(d, person.id, p.id);
  const assigned = d.assignments.filter((a) => a.personId === person.id && a.projectId === p.id);
  const outside = outsideSpans(d, person.id, p.id);
  const suggestion = suggestFundSource(person, p, d.company);
  const common = <K extends 'role' | 'fundSource'>(key: K, fallback: Assignment[K]): Assignment[K] | typeof MIXED =>
    assigned.length === 0 ? ((props.pending?.[key] as Assignment[K] | undefined) ?? fallback) : assigned.every((a) => a[key] === assigned[0]![key]) ? assigned[0]![key] : MIXED;
  const fund = common('fundSource', suggestion.source);
  const role = common('role', 'member');
  const filled = cells.filter((c) => c.kind !== 'none');
  const allOpen = filled.length > 0 && filled.every((c) => open.has(keyOf(p.id, c.year)));
  const linesOf = (c: YearCell) => yearLines(d, person.id, p.id, c.year);

  return (
    <section aria-label={name} data-project={props.row} className="border-t border-sage-200 py-3 first:border-t-0">
      <div className="grid grid-cols-[minmax(10rem,14rem)_minmax(0,1fr)_11rem_8rem] items-start gap-x-4">
        <div className="min-w-0">
          <p className="truncate font-semibold" title={name}>
            {name}
          </p>
          <p className="truncate text-[13px] text-slate-500 tabular-nums">{cells.length > 0 ? fullRange({ start: cells[0]!.period.start, end: cells.at(-1)!.period.end }) : '과제 기간 없음'}</p>
          {filled.length > 0 && (
            <button
              type="button"
              aria-expanded={allOpen}
              className="text-[13px] text-brand-700 hover:underline"
              onClick={() => filled.forEach((c) => (allOpen ? props.onClose(c) : !open.has(keyOf(p.id, c.year)) && props.onOpen(c, linesOf(c))))}
            >
              {allOpen ? '기간 접기' : '기간 직접 정하기'}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-2">
          {cells.map((c, col) => (
            <div key={c.year} className="w-28">
              <p className="truncate text-[13px] text-slate-600" title={fullRange(c.period)}>
                {c.year}차 ({calendarYears(c.period)})
              </p>
              <div data-cell={`${props.row}-${col}`} className="rounded border border-sage-300">
                <RateCell
                  cell={yearCellValue(c)}
                  target="이 해 참여"
                  label={`${name} ${c.year}차 ${calendarYears(c.period)}년 참여율`}
                  over={props.overOf(c)}
                  onRate={(rate) => props.onRate(c, rate)}
                  onRemove={() => props.onRemove(c)}
                  onMixed={() => props.onOpen(c, open.get(keyOf(p.id, c.year)) ?? linesOf(c))}
                  onMove={(dx, dy) => props.onMove(col, dx, dy)}
                />
              </div>
              {c.kind !== 'none' && !open.has(keyOf(p.id, c.year)) && (
                <button
                  type="button"
                  className="text-[13px] text-slate-500 hover:text-brand-700 hover:underline"
                  aria-label={`${name} ${c.year}차 기간 나누기`}
                  onClick={() => {
                    const lines = linesOf(c);
                    props.onOpen(c, lines.length > 1 ? lines : (halve(lines[0]!) ?? lines));
                  }}
                >
                  기간 나누기
                </button>
              )}
            </div>
          ))}
        </div>
        <label className="block text-[13px] text-slate-600">
          재원
          <select
            aria-label={`${name} 재원`}
            title={fund === suggestion.source && suggestion.reason ? `제안 근거: ${suggestion.reason}` : undefined}
            className={cx(inputCls, 'block w-full')}
            value={fund}
            onChange={(e) => props.onAttrs({ fundSource: e.target.value as FundSource })}
          >
            {fund === MIXED && (
              <option value={MIXED} disabled>
                연차마다 다름
              </option>
            )}
            {selectableFundSources(d.company, fund === MIXED ? suggestion.source : fund).map((f) => (
              <option key={f} value={f}>
                {FUND_SOURCE_LABEL[f]}
                {f === suggestion.source ? ' (제안)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[13px] text-slate-600">
          역할
          <select aria-label={`${name} 역할`} className={cx(inputCls, 'block w-full')} value={role} onChange={(e) => props.onAttrs({ role: e.target.value as Role })}>
            {role === MIXED && (
              <option value={MIXED} disabled>
                연차마다 다름
              </option>
            )}
            {(['member', 'PI'] as const).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {cells.map((c) => {
        const lines = open.get(keyOf(p.id, c.year));
        return (
          lines && (
            <LineEditor
              key={c.year}
              label={`${name} ${c.year}차`}
              title={`${c.year}차 (${calendarYears(c.period)})`}
              period={c.period}
              auto={autoPeriod(p, person, c.year)}
              lines={lines}
              overRanges={props.overRanges}
              onChange={(next) => (next.length === 0 ? props.onRemove(c) : props.onLines(c, next))}
              onClose={() => props.onClose(c)}
            />
          )
        );
      })}
      {assigned.length > 0 && suggestion.notes.length > 0 && <p className="mt-1 text-[13px] text-slate-500">{suggestion.notes.join(' · ')}</p>}
      {outside.length > 0 && (
        <p className="mt-1 text-[13px] text-red-700">
          과제 기간 밖 {outside.map((x) => `${fullRange(x)} ${rateLabel(x.rate)}`).join(', ')} (계상 제외){' '}
          <button type="button" className="underline" onClick={props.onTrim}>
            과제 기간 밖 빼기
          </button>
        </p>
      )}
    </section>
  );
}

/** 한 연차의 '기간 – 참여율' 줄 */
function LineEditor(props: {
  label: string;
  title: string;
  period: ProjectPeriod;
  auto: { start: string; end: string } | null;
  lines: YearLine[];
  overRanges: { start: string; end: string }[];
  onChange: (lines: YearLine[]) => void;
  onClose: () => void;
}) {
  const { lines, label, period } = props;
  const whole = props.auto ?? period;
  const isWhole = lines.length === 1 && lines[0]!.start === whole.start && lines[0]!.end === whole.end;
  const replace = (i: number, ...next: YearLine[]) => props.onChange([...lines.slice(0, i), ...next, ...lines.slice(i + 1)]);
  const bad = lines.some((l) => lineError(l, period));
  return (
    <div role="group" aria-label={`${label} 기간`} className="mt-2 space-y-1 rounded-lg border border-sage-200 bg-sage-50/60 px-3 py-2 text-[13px]">
      <p className="flex items-baseline gap-3 text-slate-600">
        <span className="font-medium">
          {props.title} 기간 – 참여율 <span className="font-normal tabular-nums">({fullRange(period)})</span>
        </span>
        {!isWhole && (
          <button type="button" className="ml-auto text-brand-700 hover:underline" onClick={() => props.onChange([{ ...lines[0]!, ...whole }])}>
            {lines.length > 1 ? '나누기 취소' : '자동 기간으로'}
          </button>
        )}
        <button type="button" className={cx('text-slate-500 hover:underline disabled:opacity-40', isWhole && 'ml-auto')} disabled={bad} onClick={props.onClose}>
          접기
        </button>
      </p>
      {lines.map((l, i) => {
        const error = lineError(l, period);
        const over = props.overRanges.length > 0 && !error && overlapsRanges(l, props.overRanges);
        const halves = error ? null : halve(l);
        const nth = lines.length > 1 ? ` ${i + 1}번째` : '';
        return (
          <div key={i} className={cx('rounded px-1', over && 'bg-red-50')}>
            <span className="flex flex-wrap items-center gap-1.5">
              <LineInput label={`${label}${nth} 시작`} className="w-28" invalid={!!error} value={l.start} hint={DATE_HINT} read={readDay} onCommit={(start) => props.onChange(moveEdge(lines, i, { start }))} />~
              <LineInput label={`${label}${nth} 종료`} className="w-28" invalid={!!error} value={l.end} hint={DATE_HINT} read={readDay} onCommit={(end) => props.onChange(moveEdge(lines, i, { end }))} />
              <LineInput
                label={`${label}${nth} 참여율`}
                className="ml-2 w-20 text-right"
                value={rateLabel(l.rate)}
                hint={RATE_HINT}
                read={(t) => {
                  const v = readRateText(t);
                  return v === undefined || v === '' ? undefined : v;
                }}
                onCommit={(rate) => replace(i, { ...l, rate })}
              />
              {over && <span className="text-red-700">참여율 초과 기간</span>}
              {halves && (
                <button type="button" className="ml-2 text-brand-700 hover:underline" aria-label={`${label}${nth} 줄 나누기`} onClick={() => replace(i, ...halves)}>
                  나누기
                </button>
              )}
              {lines.length > 1 && (
                <button type="button" className="text-slate-500 hover:text-red-700 hover:underline" aria-label={`${label}${nth} 줄 삭제`} onClick={() => replace(i)}>
                  삭제
                </button>
              )}
            </span>
            {error && <span className="block text-red-700">{error}</span>}
          </div>
        );
      })}
      {!bad && linesOverlap(lines) && <p className="text-orange-700">기간이 겹치는 달은 참여율을 더해서 계산</p>}
    </div>
  );
}

const readDay = (t: string) => {
  const r = readDate(t);
  return r.ok && r.value ? r.value : undefined;
};

/** 칸을 벗어나거나 Enter를 누르면 반영하는 입력칸. 읽을 수 없으면 반영하지 않고 이유 표시 */
function LineInput<T>(props: { label: string; value: string; hint: string; className?: string; invalid?: boolean; read: (text: string) => T | undefined; onCommit: (v: T) => void }): ReactNode {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const commit = () => {
    if (text === null) return;
    const v = props.read(text);
    if (v === undefined) return setError(true);
    setText(null);
    props.onCommit(v);
  };
  const reset = () => {
    setText(null);
    setError(false);
  };
  return (
    <span>
      <input
        aria-label={props.label}
        aria-invalid={error || props.invalid || undefined}
        data-editing={text !== null || undefined}
        autoComplete="off"
        className={cx(inputCls, 'tabular-nums', props.className, (error || props.invalid) && 'border-red-500')}
        value={text ?? props.value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setText(e.target.value);
          setError(false);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && text !== null) {
            e.stopPropagation();
            reset();
          } else moveByKey(e, commit, true);
        }}
      />
      {error && (
        <span role="alert" className="block text-red-700">
          {props.hint}
        </span>
      )}
    </span>
  );
}
