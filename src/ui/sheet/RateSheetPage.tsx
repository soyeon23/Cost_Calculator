/**
 * 참여율 현황 (첫 화면, 개편 4차 G2 · D66): 사람 × 과제 = 총 사업기간 참여율 하나. 기준 시점에 진행 중인 과제를 더해 잔여와 추가 가능 인건비를 본다.
 * 합계·잔여·3책5공·금액은 engine/rateStatus.ts, 월 단위 100% 초과는 보고서(RATE_OVER) 값을 그대로 쓴다.
 */
import { useMemo, useRef, useState, type ClipboardEvent, type MouseEvent, type ReactNode } from 'react';
import { readDate } from '../../domain/dateInput';
import type { Assignment, Dataset, Person } from '../../domain/types';
import { startDateOf, ymOf } from '../../domain/yearMonth';
import { computeAmendGain, type AmendGain } from '../../engine/amendGain';
import { assumedScenarios, withAssumptions } from '../../engine/assumptions';
import { unifyFund } from '../../engine/fundKind';
import { leadIds, setLeads } from '../../engine/lead';
import { mainFundSource, pairRate, pairRateAt, removePair, setPairRate, type PairRate } from '../../engine/pairRate';
import { computeRateStatus, summarizeRates, type RateStatus, type RateSummary } from '../../engine/rateStatus';
import { FUND_SOURCE_LABEL, selectableFundSources, suggestFundSource } from '../../engine/suggest';
import { refitAuto, setPairAttrs, type Attrs } from '../../engine/yearRates';
import { useApp, useSettlement } from '../../store';
import { createQuickPerson } from '../calculator/model';
import { fullRange } from '../calculator/tags';
import { assumedText, headcount, limitText } from '../capacity/review';
import { employmentOf, employmentReason, UNDECIDED_RATE_TAG, type StatusScope } from '../cards/employment';
import { bpToPct, fmtRanges, monthRanges } from '../cards/model';
import { StartGuide } from '../cards/StartGuide';
import { ExportButton } from '../components/ExportDialog';
import { DateTextInput } from '../components/inputs';
import { FundChip } from '../components/Fund';
import { HintTag, HintText, InfoTip } from '../components/HintTag';
import { LimitCount, LimitTip } from '../components/LimitCount';
import { SampleBanner } from '../components/SampleBanner';
import { HIDE_NOTE, PERSON_AMOUNT_NOTE, RevealAllButton } from '../components/Secret';
import { confirmLead } from '../confirmLead';
import { navStore, useNav } from '../nav';
import { duplicateNames } from '../people/model';
import { RemovePeopleDialog, ResignDialog } from '../people/PeopleDialogs';
import { btn, cx, fmtNum, getReport, inputCls, newId, RATE_TONE_TEXT, rateTone, todayDate } from '../util';
import { CellMenu, type MenuGroup } from './CellMenu';
import { assumedColumns, fundKindText, OPTIONAL_COLUMNS, OPTIONAL_LABEL, pairText, projectName, rateColumn, rateLabel, ROLE_LABEL, visibleColumns, type RateColumn, type SheetCol } from './model';
import { DEFAULT_SORT, isLow, matches, nextSort, orderIds, STATUS_KEYS, statusValue } from './order';
import { fundAttrs, hiddenColumnsIn, looksLikeRatio } from './paste';
import { FILTER_LABEL, GAIN_NOTE, SheetCards } from './SummaryCards';
import { PasteDialog } from './PasteDialog';
import { AddPersonInput, NameCell, PersonCell } from './PersonCells';
import { CellMarks, focusCell, RateCell } from './RateCell';
import { useUndo } from './useUndo';

/** 고정 열·머리줄은 뒤 칸이 비치지 않게 바탕색이 있어야 한다 */
const TH = 'sticky top-0 z-10 border-b border-sage-200 bg-sage-50 px-2 py-2 text-[13px] font-normal text-slate-600';
const TD = 'border-b border-sage-100 px-2 py-1';
const FIRST = 'sticky left-0 border-r border-sage-200';

/** 잔여 열의 제목·합계를 숫자에 맞춤 (숫자 오른쪽 막대 폭만큼 띄움) */
const LEFT_PAD = 'pr-24!';

/** 여러 명 고르기. 칸 이동(방향키)에서는 건너뜀 */
const PickBox = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) => (
  <input type="checkbox" data-skip-cell aria-label={label} title={label} className="mr-2 h-4 w-4 shrink-0 align-middle accent-brand-700" checked={checked} onChange={(e) => onChange(e.target.checked)} />
);

const YEAR_CHECK_TAG= '연차별 확인 권장';
const YEAR_CHECK_HINT = '연차별 참여율 확인 권장 (참고)\n규정상 100% 제한은 월 기준이라, 연차별로 참여율이 다르면 특정 해에 넘을 수 있음';

/** 기준 시점: 입력을 읽을 수 없으면 오늘. 월만 넣으면 그 달 1일 */
export function basisDate(text: string | undefined): string {
  const r = text ? readDate(text) : undefined;
  return r?.ok && r.value ? startDateOf(r.value) : todayDate();
}

export function RateSheetPage() {
  const d = useApp((s) => s.dataset);
  const settlement = useSettlement();
  const view = useNav((s) => s.sheet);
  const { shown } = view;
  const setSheet = navStore.getState().setSheet;

  const date = basisDate(view.date);
  const project = d.projects.find((p) => p.id === view.projectId);
  // 연봉을 가린 동안에는 연봉·사람별 금액 열이 없음 (D82). '연봉 미입력'만 볼 때는 넣을 칸이 필요해 연봉 열을 보임(가릴 값이 없음)
  const showPay = useNav((s) => s.showSecrets);
  const { filter } = view;
  const hideAnnual = !showPay && filter !== 'noSalary';
  const allColumns = useMemo(() => visibleColumns(d, { date, projectId: project?.id, shown, showEnded: view.showEnded }), [d, date, project?.id, shown, view.showEnded]);
  const columns = useMemo(() => (hideAnnual ? allColumns.filter((c) => c.kind !== 'annual') : allColumns), [allColumns, hideAnnual]);
  const ended = useMemo(() => d.projects.filter((p) => rateColumn(p, date).state === 'ended').length, [d.projects, date]);
  // '가정 포함 보기' (D80): 합계·잔여·3책5공·월 상한만 임시 과제를 더한 데이터로. 고치는 칸과 저장은 늘 실제 데이터
  const assumed = useMemo(() => assumedScenarios(d), [d]);
  const showAssumed = view.assumed === true && assumed.length > 0;
  const whole = useMemo(() => (showAssumed ? withAssumptions(d) : d), [d, showAssumed]);
  const extra = useMemo(() => (showAssumed ? assumedColumns(whole, date) : []), [whole, showAssumed, date]);
  const status = useMemo(() => computeRateStatus(whole, date), [whole, date]);
  const result = getReport(whole);
  const statusList = useMemo(() => [...status.values()], [status]);
  const summary = useMemo(() => summarizeRates(statusList), [statusList]);
  // 연봉 인상 시 협약변경으로 확보 가능한 참여율 (참고값, D93). 아직 협약이 없는 가정 과제는 넣지 않음
  const gains = useMemo(() => computeAmendGain(d, date), [d, date]);
  const gainBp = [...gains.values()].reduce((n, x) => n + x.bp, 0);
  const month = ymOf(date);
  const scope: StatusScope = { start: month, end: month, label: month, thisMonth: true };
  const area = useRef<HTMLDivElement>(null);
  const { edit, undo, label: undoLabel } = useUndo(area);
  const [paste, setPaste] = useState<{ text?: string; at?: { col: number; personId?: string } }>();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [removing, setRemoving] = useState<string[]>();
  const [resigning, setResigning] = useState<string>();
  const [menu, setMenu] = useState<{ label: string; anchor: HTMLElement; groups: MenuGroup[] }>();

  // 줄 순서와 필터 (D82). 숨은 열로 정렬돼 있으면 그 순서로 연봉을 짐작할 수 있어 기본 순서로 돌아간다
  const sortable = new Set<string>([...columns, ...extra].map((c) => c.key).concat(STATUS_KEYS.filter((k) => showPay || k !== 'amount'), 'state'));
  const sort = view.sort && sortable.has(view.sort.key) ? view.sort : DEFAULT_SORT;
  const fresh = useMemo(() => {
    const value = (p: Person): string | number | undefined => {
      const s = status.get(p.id)!;
      const { key } = sort;
      if ((STATUS_KEYS as readonly string[]).includes(key)) return statusValue(key, s);
      if (key === 'name') return p.name;
      if (key === 'annual') return s.annual;
      if (key === 'position' || key === 'hireDate' || key === 'resignDate') return p[key] || undefined;
      const mine = whole.assignments.filter((a) => a.personId === p.id);
      if (key === 'fund') return fundKindText(mine.filter((a) => a.rate !== 0)) || undefined;
      if (key === 'state') {
        const { status: state } = employmentOf(d, p, { start: month, end: month });
        return state === '참여 중' ? undefined : state;
      }
      const pair = pairRate(whole, { personId: p.id, projectId: key });
      return pair.kind === 'none' ? undefined : (pairRateAt(pair, date) ?? (pair.kind === 'single' ? (pair.rate ?? 0) : 0));
    };
    return orderIds(d.persons, sort, value).filter((id) => !filter || matches(filter, status.get(id)!));
  }, [d, whole, status, sort, filter, date, month]);
  // 칸을 고칠 때마다 줄이 옮겨 다니지 않게, 정렬·필터·기준 시점·인원이 바뀔 때만 순서를 다시 정한다
  const orderKey = JSON.stringify([sort, filter, date, showAssumed, d.persons.map((p) => p.id)]);
  const [kept, setKept] = useState({ key: orderKey, ids: fresh });
  if (kept.key !== orderKey) setKept({ key: orderKey, ids: fresh });
  const keptIds = kept.key === orderKey ? kept.ids : fresh;
  // '연봉 미입력'은 넣는 즉시 목록에서 빠짐 (가린 상태에서 방금 넣은 연봉이 남지 않게)
  const rowIds = useMemo(() => (filter === 'noSalary' ? keptIds.filter((id) => status.get(id)?.amount === undefined) : keptIds), [filter, keptIds, status]);
  const moved = keptIds.join() !== fresh.join() && filter !== 'noSalary';
  const byId = new Map(d.persons.map((p) => [p.id, p]));
  const rows = rowIds.flatMap((id) => byId.get(id) ?? []);
  // 고른 사람은 화면에 보이는 줄만 (필터로 숨은 사람이 모르게 삭제되지 않게)
  const picked = rows.filter((p) => selected.has(p.id)).map((p) => p.id);
  const pick = (ids: string[], on: boolean) => setSelected(new Set(on ? [...picked, ...ids] : picked.filter((id) => !ids.includes(id))));
  const resigningPerson = resigning === undefined ? undefined : byId.get(resigning);
  const sortBy = (key: string) => setSheet({ sort: nextSort(sort, key) });
  const head = (key: string) => ({ sorted: sort.key === key ? sort.desc ? ('descending' as const) : ('ascending' as const) : undefined, onSort: () => sortBy(key) });

  if (!result.ok) return <p className="text-red-700">계산 오류: {result.message}</p>;
  const overMonths = (personId: string) => result.report.issues.flatMap((i) => (i.code === 'RATE_OVER' && i.personId === personId && i.month ? [i.month] : []));

  const mixedFunds = (personId: string) => result.report.issues.flatMap((i) => (i.code === 'FUND_MIXED_IN_PROJECT' && i.personId === personId ? [i.message] : []));

  type Ref = { personId: string; projectId: string; newId: () => string };
  /** 참여율 칸 하나 바꾸기 */
  const change = (p: Person, c: RateColumn, what: string, fn: (d: Dataset, ref: Ref) => Assignment[] | null) =>
    edit(`${p.name} ${c.label} ${what}`, (x) => {
      const assignments = fn(x, { personId: p.id, projectId: c.projectId, newId: () => newId('asg') });
      return assignments === null || assignments === x.assignments ? x : { ...x, assignments };
    });

  /** 사람 정보 바꾸기. 입사일·퇴사일이 바뀌면 자동 기간 배정도 다시 맞춤 */
  const savePerson = (next: Person, what: string) => edit(what, (x) => refitted({ ...x, persons: x.persons.map((p) => (p.id === next.id ? next : p)) }));

  const openAssign = (p: Person, c?: RateColumn) => navStore.getState().openAssign({ personId: p.id, ...(c ? { projectId: c.projectId } : {}) });
  /** 줄 끝 '⋯' 메뉴 (D83). 이름 칸의 오른쪽 클릭 메뉴에는 '모든 과제 배정'도 */
  const rowMenu = (p: Person): MenuGroup[] => [
    {
      items: [
        { label: '정보 수정', onSelect: () => navStore.getState().openPanel({ kind: 'person', id: p.id }) },
        { label: '퇴사 처리', onSelect: () => setResigning(p.id) },
      ],
    },
    { items: [{ label: '삭제', danger: true, onSelect: () => setRemoving([p.id]) }] },
  ];
  const personMenu = (p: Person): MenuGroup[] => [{ items: [{ label: '모든 과제 배정', onSelect: () => openAssign(p) }] }, ...rowMenu(p)];
  const rateMenu = (p: Person, c: RateColumn, pair: PairRate): MenuGroup[] => {
    const undecide = { label: pair.kind === 'none' ? '미정으로 참여' : '미정으로 두기', onSelect: () => change(p, c, '미정', (x, ref) => setPairRate(x, { ...ref, rate: null })) };
    if (pair.kind === 'none') return [{ items: [undecide] }];
    const all = <K extends 'role' | 'fundSource'>(key: K, v: Assignment[K]) => pair.assignments.every((a) => a[key] === v);
    const attrs = (what: string, a: (x: Dataset) => Attrs) => () => change(p, c, what, (x) => setPairAttrs(x, p.id, c.projectId, a(x)));
    const suggested = suggestFundSource(p, d.projects.find((x) => x.id === c.projectId)!, d.company).source;
    const mixed = pair.assignments.some((a) => a.fundSource !== pair.assignments[0]!.fundSource);
    const main = FUND_SOURCE_LABEL[mainFundSource(pair.assignments)];
    return [
      ...(mixed
        ? [{ title: '지급구분이 섞여 있음', items: [{ label: `하나로 맞추기 (${settlement ? main : main.slice(0, 2)}, 가장 긴 기간 기준)`, onSelect: () => change(p, c, '지급구분 하나로 맞추기', (x) => unifyFund(x, p.id, c.projectId)) }] }]
        : []),
      settlement
        ? {
            title: '이 과제 전체 재원',
            items: selectableFundSources(d.company, pair.assignments[0]!.fundSource).map((f) => ({
              label: `${FUND_SOURCE_LABEL[f]}${f === suggested ? ' (제안)' : ''}`,
              checked: all('fundSource', f),
              onSelect: attrs(FUND_SOURCE_LABEL[f], () => ({ fundSource: f })),
            })),
          }
        : {
            title: '이 과제 전체 지급구분',
            items: (['inKind', 'cash'] as const).map((f) => ({
              label: f === 'cash' ? '현금' : '현물',
              checked: fundKindText(pair.assignments) === (f === 'cash' ? '현금' : '현물'),
              onSelect: attrs(f === 'cash' ? '현금' : '현물', (x) => fundAttrs(x, p.id, c.projectId, f)),
            })),
          },
      {
        title: '역할',
        items: [
          { label: ROLE_LABEL.member, checked: all('role', 'member'), onSelect: attrs(ROLE_LABEL.member, () => ({ role: 'member' })) },
          {
            label: ROLE_LABEL.PI,
            checked: all('role', 'PI'),
            // 과제당 1명 (D91)
            onSelect: () => {
              const others = leadIds(d, c.projectId).filter((id) => id !== p.id);
              if (confirmLead(c.label, others.map((id) => byId.get(id)?.name ?? ''), p.name)) change(p, c, ROLE_LABEL.PI, (x) => setLeads(x, c.projectId, [p.id]));
            },
          },
        ],
      },
      {
        items: [
          ...(pair.kind === 'single' && pair.rate !== null ? [undecide] : []),
          { label: '참여 기간 · 연차별로 다르게', onSelect: () => openAssign(p, c) },
          { label: '이 과제 참여 빼기', danger: true, onSelect: () => change(p, c, '참여 빼기', removePair) },
        ],
      },
    ];
  };
  const openMenu = (e: MouseEvent<HTMLElement>, label: string, groups: MenuGroup[]) => {
    e.preventDefault();
    setMenu({ label: `${label} 메뉴`, anchor: e.currentTarget, groups });
  };
  const closeMenu = () => {
    menu?.anchor.focus();
    setMenu(undefined);
  };

  const duplicates = duplicateNames(d.persons);

  /** 여러 칸이면 그 칸부터 미리보기. 한 칸은 보통 붙여넣기, 단 참여율의 1 이하 숫자(0.51)는 % 서식일 수 있어 미리보기로 */
  const pasteAt = (e: ClipboardEvent<HTMLInputElement>, row: number, col: number) => {
    const text = e.clipboardData.getData('text/plain');
    if (!/[\t\n\r]/.test(text.trim()) && !(columns[col]?.kind === 'rate' && looksLikeRatio([text]))) return;
    e.preventDefault();
    setPaste({ text, at: { col, personId: rows[row]?.id } });
  };

  /** 옆 칸으로 (사람 행의 아래 끝은 '+ 사람 추가'). 지급구분은 표시만 하는 열이라 건너뜀 */
  const move = (row: number, col: number, dx: number, dy: number) => {
    const next = columns[col + dx]?.kind === 'fund' ? col + dx * 2 : col + dx;
    focusCell(area.current, row + dy, row + dy === rows.length ? 0 : next);
  };

  /** 이름 뒤의 열 수: 합계 · 잔여 · (추가 가능 인건비) · 3책5공 · 상태 · 메뉴 */
  const tailSpan = columns.length - 1 + extra.length + (showPay ? 6 : 5);

  return (
    <div ref={area} className="mx-auto max-w-[1600px] space-y-2">
      <SampleBanner d={d} />
      {(d.projects.length === 0 || d.persons.length === 0 || d.assignments.length === 0) && <StartGuide d={d} />}
      <div className="flex flex-wrap items-center gap-3 text-[13px] text-slate-600">
        <h2 className="text-base font-bold text-slate-900">참여율 현황</h2>
        <span className="flex items-center gap-1">
          <span aria-hidden>기준 시점</span>
          <DateTextInput ariaLabel="기준 시점" value={view.date ?? todayDate()} onChange={(v) => setSheet({ date: v })} />
          {(view.date ?? todayDate()) !== todayDate() && (
            <button type="button" className={btn.link} onClick={() => setSheet({ date: undefined })}>
              오늘로
            </button>
          )}
        </span>
        {d.projects.length > 0 && (
          <label className="flex items-center gap-1">
            과제
            <select aria-label="과제로 거르기" className={cx(inputCls, 'h-8 max-w-56')} value={project?.id ?? ''} onChange={(e) => setSheet({ projectId: e.target.value || undefined })}>
              <option value="">전체</option>
              {d.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {projectName(p)}
                </option>
              ))}
            </select>
          </label>
        )}
        {ended > 0 && !project && (
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={view.showEnded ?? false} onChange={(e) => setSheet({ showEnded: e.target.checked })} />
            끝난 과제 {ended}개 보기
          </label>
        )}
        {assumed.length > 0 && (
          <label className="flex items-center gap-1" title={assumedText(assumed)}>
            <input type="checkbox" checked={showAssumed} onChange={(e) => setSheet({ assumed: e.target.checked })} />
            가정 포함 보기 ({assumed.length}건)
          </label>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <RevealAllButton column />
          <button type="button" className={cx(btn.base, btn.secondary)} onClick={() => setPaste({})}>
            엑셀에서 붙여넣기
          </button>
          <ExportButton />
          <ColumnSettings />
          <button type="button" className={cx(btn.base, btn.secondary)} disabled={!undoLabel} title={undoLabel ? `${undoLabel} (Ctrl+Z)` : '되돌릴 입력 없음'} onClick={undo}>
            되돌리기
          </button>
        </span>
      </div>
      {showAssumed && <AssumedNote text={assumedText(assumed)} columns={extra} date={date} />}
      <SheetCards summary={summary} status={statusList} gainBp={gainBp} />
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600">
        <span className="inline-flex items-center gap-1" data-testid="sheet-note">
          {date} 기준 · 외부 과제 포함
          <InfoTip
            label="합계·잔여·추가 가능 인건비 계산 방법"
            hint={`합계 = ${date}에 진행 중인 과제의 참여율 합(외부 과제 포함)\n잔여 = 상한 − 합계\n추가 가능 인건비 = 연봉 × 잔여, 12개월 기준\n${PERSON_AMOUNT_NOTE}`}
          />
        </span>
        {filter && (
          <span data-testid="sheet-filter">
            <span className="font-semibold text-slate-900">{FILTER_LABEL[filter]}</span> {rows.length}명만 표시{' '}
            <button type="button" className={btn.link} onClick={() => setSheet({ filter: undefined })}>
              전체 보기
            </button>
          </span>
        )}
        {moved && (
          <span>
            고친 값은 아직 정렬에 반영 안 됨{' '}
            <button type="button" className={btn.link} onClick={() => setKept({ key: orderKey, ids: fresh })}>
              다시 정렬
            </button>
          </span>
        )}
        {picked.length > 0 && (
          <span data-testid="sheet-picked" className="ml-auto inline-flex items-center gap-2">
            <span className="font-semibold text-slate-900">{picked.length}명 선택</span>
            <button type="button" className={cx(btn.base, btn.danger)} onClick={() => setRemoving(picked)}>
              선택한 사람 삭제
            </button>
            <button type="button" className={btn.link} onClick={() => setSelected(new Set())}>
              선택 해제
            </button>
          </span>
        )}
      </p>

      <div className="max-h-[calc(100vh-18rem)] min-h-60 overflow-auto rounded-2xl border border-sage-200 bg-white" data-testid="sheet-scroll">
        <table className="w-full border-separate border-spacing-0 text-sm" data-testid="rate-sheet">
          <thead>
            <tr>
              {columns.map((c) => (
                <HeadCell
                  key={c.key}
                  col={c}
                  code={c.kind === 'rate' ? d.projects.find((x) => x.id === c.projectId)?.code : undefined}
                  lead={c.kind === 'name' && rows.length > 0 && <PickBox label="보이는 사람 모두 선택" checked={picked.length === rows.length} onChange={(on) => pick(rows.map((p) => p.id), on)} />}
                  {...head(c.key)}
                />
              ))}
              {extra.map((c) => (
                <HeadCell key={c.key} col={c} assumed {...head(c.key)} />
              ))}
              <SortHead {...head('total')} right>
                합계
              </SortHead>
              <SortHead {...head('left')} right className={LEFT_PAD}>
                잔여
              </SortHead>
              {showPay && (
                <SortHead {...head('amount')} right>
                  추가 가능 인건비
                </SortHead>
              )}
              <SortHead {...head('limit')} tip={<LimitTip presets={d.presets} />}>
                3책5공
              </SortHead>
              <SortHead {...head('state')}>상태</SortHead>
              <th scope="col" className={cx(TH, 'right-0 z-20 w-10')}>
                <span className="sr-only">메뉴</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => {
              const s = status.get(p.id)!;
              const e = employmentOf(d, p, scope);
              const over = monthRanges(overMonths(p.id));
              const low = isLow(s);
              return (
                <tr key={p.id} id={`sheet-${p.id}`} data-testid={`sheet-row-${p.id}`} className={low ? 'bg-orange-50' : undefined}>
                  {columns.map((c, k) => (
                    <td key={c.key} data-cell={`${i}-${k}`} className={cx(TD, k === 0 && cx(FIRST, 'z-[5]', low ? 'bg-orange-50' : 'bg-white'), (c.kind === 'annual' || c.kind === 'rate') && 'text-right tabular-nums')}>
                      {c.kind === 'name' ? (
                        <span className="flex items-center">
                          <PickBox label={`${p.name || '(이름 없음)'} 선택`} checked={selected.has(p.id)} onChange={(on) => pick([p.id], on)} />
                          <span>
                            <NameCell person={p} duplicate={duplicates.has(p.name.trim())} onMove={(dx, dy) => move(i, k, dx, dy)} onContextMenu={(ev) => openMenu(ev, p.name, personMenu(p))} />
                          </span>
                        </span>
                      ) : c.kind === 'rate' ? (
                        <PairCell
                          d={d}
                          person={p}
                          col={c}
                          date={date}
                          detail={settlement}
                          over={s.remainingBp < 0}
                          onRate={(rate) => change(p, c, rateLabel(rate), (x, ref) => setPairRate(x, { ...ref, rate }))}
                          onRemove={() => change(p, c, '참여 빼기', removePair)}
                          onOpen={() => openAssign(p, c)}
                          onContextMenu={(ev, pair) => openMenu(ev, `${p.name} ${c.label}`, rateMenu(p, c, pair))}
                          onMove={(dx, dy) => move(i, k, dx, dy)}
                          onPaste={(ev) => pasteAt(ev, i, k)}
                        />
                      ) : c.kind === 'fund' ? (
                        <FundChips text={fundKindText(d.assignments.filter((a) => a.personId === p.id && a.rate !== 0))} />
                      ) : (
                        <PersonCell person={p} col={c.kind} hideAnnual={!showPay} onSave={savePerson} onMove={(dx, dy) => move(i, k, dx, dy)} onPaste={(ev) => pasteAt(ev, i, k)} />
                      )}
                    </td>
                  ))}
                  {extra.map((c) => (
                    <AssumedCell key={c.key} assignments={whole.assignments.filter((a) => a.personId === p.id && a.projectId === c.projectId)} col={c} person={p} detail={settlement} />
                  ))}
                  <StatusCells s={s} person={p} showPay={showPay} gain={gains.get(p.id)} />
                  <td className={cx(TD, 'whitespace-nowrap')} data-testid={`state-${p.id}`}>
                    <span className="inline-flex items-center gap-1">
                      {e.status !== '참여 중' && <HintTag text={e.status} hint={employmentReason(d, p, scope)} />}
                      {e.undecided && <HintTag text={UNDECIDED_RATE_TAG} hint={employmentReason(d, p, scope)} />}
                      {over.length > 0 ? (
                        <HintTag tone="error" text="월 상한 초과" hint={`월 참여율 합계가 상한을 넘는 달: ${fmtRanges(over, 5)}`} />
                      ) : (
                        s.checkYears && <HintTag text={YEAR_CHECK_TAG} hint={YEAR_CHECK_HINT} />
                      )}
                      {mixedFunds(p.id).length > 0 && <HintTag tone="warning" text="지급구분 섞임" hint={`${mixedFunds(p.id).join('\n')}\n과제 칸에서 오른쪽 클릭(메뉴 키) → 하나로 맞추기`} />}
                    </span>
                  </td>
                  <td className={cx(TD, 'sticky right-0 z-[5] px-1 text-center', low ? 'bg-orange-50' : 'bg-white')}>
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-label={`${p.name || '(이름 없음)'} 정보 수정·퇴사·삭제`}
                      title="정보 수정 · 퇴사 처리 · 삭제"
                      className="rounded px-1.5 text-lg leading-6 font-bold text-slate-500 hover:bg-sage-100 hover:text-slate-900"
                      onClick={(ev) => openMenu(ev, p.name, rowMenu(p))}
                    >
                      ⋯
                    </button>
                  </td>
                </tr>
              );
            })}
            {filter && rows.length === 0 && (
              <tr>
                <td colSpan={tailSpan + 1} className={cx(TD, 'py-3 text-slate-500')}>
                  해당하는 사람 없음
                </td>
              </tr>
            )}
            <tr>
              <td data-cell={`${rows.length}-0`} className={cx(TD, FIRST, 'z-[5] bg-white')}>
                <AddPersonInput
                  exists={(name) => d.persons.some((p) => p.name.trim() === name)}
                  onAdd={(name) => edit(`${name} 추가`, (x) => ({ ...x, persons: [...x.persons, createQuickPerson(newId('person'), { name })] }))}
                  onMove={(_, dy) => move(rows.length, 0, 0, dy)}
                  onPaste={(ev) => pasteAt(ev, rows.length, 0)}
                />
              </td>
              <td colSpan={tailSpan} className={cx(TD, 'text-[13px] text-slate-500')}>
                이름을 넣고 Enter · 엑셀에서 복사한 여러 행은 여기에 Ctrl+V
              </td>
            </tr>
          </tbody>
          {d.persons.length > 0 && <SummaryRow summary={summary} columns={[...columns, ...extra]} showPay={showPay} all={filter !== undefined} />}
        </table>
      </div>
      <details className="text-[13px] text-slate-500">
        <summary className="cursor-pointer">빈칸(·) = 미참여 · 미정(? 입력) = 참여율 모름 · 0% = 불참 · 입력 방법 자세히</summary>
      <ul className="mt-1 list-disc pl-5">
        <li>칸 = 과제마다 총 사업기간 참여율 하나</li>
        <li>참여 기간을 따로 정하거나 연차마다 다르게 넣으려면 칸에서 오른쪽 클릭(메뉴 키) → '참여 기간 · 연차별로 다르게'</li>
        <li>방향키·Tab·Enter로 이동, Delete로 비우기, Esc로 입력 취소</li>
        <li>연봉은 [연봉 보기]를 누르거나 '연봉 미입력 인원' 카드를 눌러 입력</li>
        <li>{HIDE_NOTE}</li>
      </ul>
      </details>
      {menu && <CellMenu label={menu.label} anchor={menu.anchor} groups={menu.groups} onClose={closeMenu} />}
      {paste && (
        <PasteDialog
          dataset={d}
          cols={columns}
          colsWithAnnual={hideAnnual ? allColumns : undefined}
          {...paste}
          onClose={() => setPaste(undefined)}
          onApply={(plan) => {
            edit(plan.salaryOnly ? `연봉 일괄 수정 ${plan.changes.length}명` : `붙여넣기 ${plan.changes.length}칸`, plan.apply);
            setSheet({ shown: OPTIONAL_COLUMNS.filter((c) => shown.includes(c) || hiddenColumnsIn(plan).includes(c)) });
            setPaste(undefined);
          }}
        />
      )}
      {removing && (
        <RemovePeopleDialog
          personIds={removing}
          onClose={() => setRemoving(undefined)}
          onRemoved={() => setSelected(new Set())}
          onResign={
            removing.length === 1
              ? () => {
                  setResigning(removing[0]);
                  setRemoving(undefined);
                }
              : undefined
          }
        />
      )}
      {resigningPerson && <ResignDialog key={resigningPerson.id} person={resigningPerson} onClose={() => setResigning(undefined)} />}
    </div>
  );
}

/** 사람 × 과제 칸: 총기간 참여율. '연차별' 칸은 기간 가중평균과 기준일 값을 함께 보이고 누르면 배정 창 */
function PairCell(props: {
  d: Dataset;
  person: Person;
  col: RateColumn;
  date: string;
  detail: boolean;
  over: boolean;
  onRate: (rate: number | null) => void;
  onRemove: () => void;
  onOpen: () => void;
  onContextMenu: (e: MouseEvent<HTMLElement>, pair: PairRate) => void;
  onMove: (dx: number, dy: number) => void;
  onPaste: (e: ClipboardEvent<HTMLInputElement>) => void;
}) {
  const { d, person: p, col, date } = props;
  const pair = pairRate(d, { personId: p.id, projectId: col.projectId });
  const now = pairRateAt(pair, date);
  const note: ReactNode =
    pair.kind === 'byYear' ? `연차별 · ${now === undefined ? '기준일 참여 없음' : `기준일 ${rateLabel(now)}`}` : pair.kind === 'single' && !pair.auto ? fullRange(pair.span) : undefined;
  const counted = pair.kind === 'none' || now !== undefined;
  return (
    <span className={cx('block', !counted && 'opacity-55')}>
      <RateCell
        cell={pair.kind === 'byYear' ? { kind: 'mixed', text: pairText(pair) } : pair}
        label={`${p.name || '(이름 없음)'} ${col.label} 참여율`}
        target="이 과제 참여"
        note={note}
        title={counted ? undefined : '기준 시점에 참여 기간이 아니라 합계에 넣지 않음'}
        marks={<CellMarks assignments={pair.assignments} detail={props.detail} />}
        fit
        over={props.over && counted}
        onRate={props.onRate}
        onRemove={props.onRemove}
        onMixed={props.onOpen}
        onContextMenu={(e) => props.onContextMenu(e, pair)}
        onMove={props.onMove}
        onPaste={props.onPaste}
      />
    </span>
  );
}

/** 가정으로 포함한 검토안의 칸: 보기만 (D80) */
function AssumedCell({ assignments, col, person: p, detail }: { assignments: Assignment[]; col: RateColumn; person: Person; detail: boolean }) {
  const a = assignments[0];
  return (
    <td className={cx(TD, 'border-l border-dashed border-l-brand-600 bg-sage-50 text-right text-slate-700 tabular-nums', col.state !== 'active' && 'opacity-55')} data-testid={`assumed-${col.projectId.replace(/^assumed:/, '')}-${p.id}`}>
      {a ? (
        <span className="inline-flex items-center justify-end gap-1">
          <CellMarks assignments={assignments} detail={detail} />
          {rateLabel(a.rate)}
        </span>
      ) : (
        <span className="text-slate-400">·</span>
      )}
    </td>
  );
}

/** 포함한 가정과, 기준 시점에 진행 중이 아니라 합계에 안 들어간 가정 안내 */
function AssumedNote({ text, columns, date }: { text: string; columns: RateColumn[]; date: string }) {
  const starts = columns.filter((c) => c.state === 'before' && c.span).map((c) => startDateOf(c.span!.start));
  const first = [...starts].sort()[0];
  return (
    <p data-testid="sheet-assumed" className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-1.5 text-[13px] text-brand-900">
      <span className="font-semibold">가정 포함:</span> {text} · 실제 배정은 그대로
      {first && (
        <span className="text-orange-800">
          {' '}
          · 기준 시점({date})에 시작 전인 가정 {starts.length}건은 합계에 없음{' '}
          <button type="button" className={btn.link} onClick={() => navStore.getState().setSheet({ date: first })}>
            {first} 기준으로 보기
          </button>
        </span>
      )}
    </p>
  );
}

const Dash = ({ why }: { why: string }) => (
  <span className="text-[13px] text-slate-400" title={why}>
    -
  </span>
);

const ABSENT = { beforeHire: '기준 시점에 입사 전', afterResign: '기준 시점에 퇴사', leave: '기준 시점에 휴직' } as const;

/** 지급구분 열: 칩, 배정이 없으면 '-' */
const FundChips = ({ text }: { text: string }) => (
  <span className="flex items-center gap-1 whitespace-nowrap">
    {text === '' && '-'}
    {text.includes('현금') && <FundChip kind="cash" />}
    {text.includes('현물') && <FundChip kind="inKind" />}
  </span>
);

/** 합계 · 잔여 · 추가 가능 인건비(연봉을 보일 때만) · 3책5공 */
function StatusCells({ s, person: p, showPay, gain }: { s: RateStatus; person: Person; showPay: boolean; gain: AmendGain | undefined }) {
  const absent = s.presence === 'active' ? undefined : ABSENT[s.presence];
  const blocked = s.limit?.concurrent !== undefined;
  const hint = [...(s.externalBp > 0 ? [`외부 과제 ${bpToPct(s.externalBp)} 포함`] : []), ...(s.undecided ? ['참여율 미정은 0%로 보고 합산'] : [])].join('\n');
  const tone = rateTone(s.totalBp, s.totalBp + s.remainingBp);
  const limitParts = <LimitCount s={s} />;
  return (
    <>
      <td className={cx(TD, 'text-right font-semibold tabular-nums')} data-testid={`total-${p.id}`} data-tone={tone} title={hint || undefined}>
        <span className={RATE_TONE_TEXT[tone]}>
          {bpToPct(s.totalBp)}
          {s.undecided && '+'}
        </span>
      </td>
      <td className={cx(TD, 'text-right tabular-nums')} data-testid={`left-${p.id}`}>
        {absent ? (
          <Dash why={absent} />
        ) : (
          // 막대는 잔여 숫자 바로 오른쪽 (합계의 막대로 보이지 않게)
          <span className="flex items-center justify-end gap-2">
            <span className={cx('font-semibold', s.remainingBp < 0 ? 'text-red-700' : blocked && 'text-slate-400')}>{bpToPct(s.remainingBp)}</span>
            <span className="h-2 w-20 shrink-0 overflow-hidden rounded-full bg-slate-200" aria-hidden>
              <span className={cx('block h-full rounded-full', blocked ? 'bg-slate-400' : isLow(s) ? 'bg-orange-500' : 'bg-brand-400')} style={{ width: `${Math.max(0, Math.min(100, s.remainingBp / 100))}%` }} data-fill />
            </span>
          </span>
        )}
        {gain && (
          <HintText
            testId={`gain-${p.id}`}
            hint={[...gain.projects.map((x) => `${x.name} ${bpToPct(x.fromBp)} → ${bpToPct(x.toBp)} (+${bpToPct(x.fromBp - x.toBp)})`), GAIN_NOTE, '참고값 · 잔여와 금액에는 넣지 않음'].join('\n')}
            className="ml-auto block text-xs whitespace-nowrap text-slate-500 underline decoration-dotted underline-offset-2"
          >
            협약변경 시 +{bpToPct(gain.bp)}
          </HintText>
        )}
      </td>
      {showPay && (
      <td className={cx(TD, 'text-right tabular-nums')} data-testid={`left-amount-${p.id}`}>
        {absent ? (
          <Dash why={absent} />
        ) : s.amount === undefined ? (
          <span className="text-[13px] text-slate-500" title="연봉을 넣으면 연봉 × 잔여로 계산">
            연봉 미입력
          </span>
        ) : (
          <span className={cx(blocked ? 'text-slate-400' : 'text-slate-700')}>{fmtNum(s.amount)}</span>
        )}
        {!absent && s.undecided && <span className="block text-xs text-slate-500">미정 포함</span>}
      </td>
      )}
      <td className={cx(TD, 'text-[13px] whitespace-nowrap text-slate-500 tabular-nums')} data-testid={`limit-${p.id}`}>
        {s.limit ? (
          <HintText
            hint={[...(blocked ? [`동시수행 ${s.concurrent}개 · 새 과제에 참여할 수 없음`] : []), ...(s.limit.pi !== undefined ? [`책임 과제 ${s.pi}개 · 새 과제의 연구책임자가 될 수 없음`] : [])].join('\n')}
            label={`${limitText(s)}, 상한`}
            className="underline decoration-dotted underline-offset-4"
          >
            {limitParts}
          </HintText>
        ) : (
          limitParts
        )}
      </td>
    </>
  );
}

/**
 * 합계 줄: 잔여 참여율 합(인원 환산), 연봉을 보일 때는 연봉 있는 인원 수와 추가 가능 인건비 합. 제외·상한 설명은 요약 카드에 있다.
 * 거르는 중에도 늘 전체 합계 (한 명만 남았을 때 합계로 그 사람의 금액이 드러나지 않게)
 */
function SummaryRow({ summary: s, columns, showPay, all }: { summary: RateSummary; columns: SheetCol[]; showPay: boolean; all: boolean }) {
  const cell = 'sticky bottom-0 z-10 border-t border-sage-300 bg-sage-50 px-2 py-2 align-top';
  const annualAt = columns.findIndex((c) => c.kind === 'annual');
  return (
    <tfoot data-testid="sheet-summary">
      <tr>
        <th scope="row" className={cx(cell, FIRST, 'z-20 text-left font-semibold')}>
          {all && '전체 '}합계 {s.people}명
          {s.left > 0 && <span className="block text-xs font-normal text-slate-500">입사 전·퇴사·휴직 {s.left}명 제외</span>}
        </th>
        {annualAt > 1 && <td colSpan={annualAt - 1} className={cell} />}
        {annualAt > 0 && (
          <td className={cx(cell, 'text-right text-[13px] whitespace-nowrap')} data-testid="sum-salary">
            연봉 있음 {s.withSalary}명
          </td>
        )}
        <td colSpan={columns.length - Math.max(annualAt, 0)} className={cell} />
        <td className={cx(cell, 'text-right tabular-nums', LEFT_PAD)} data-testid="sum-left">
          <span className="font-semibold">{bpToPct(s.remainingBp)}</span>
          <span className="block text-xs whitespace-nowrap text-slate-600">{headcount(s.remainingBp)}</span>
        </td>
        {showPay && (
          <td className={cx(cell, 'text-right tabular-nums')} data-testid="sum-amount">
            <span className="font-semibold">{fmtNum(s.amount)}</span>
          </td>
        )}
        <td colSpan={3} className={cell} />
      </tr>
    </tfoot>
  );
}

const STATE_TEXT = { active: '', before: '시작 전', ended: '종료', none: '사업기간 없음' } as const;

interface SortProps {
  sorted?: 'ascending' | 'descending';
  onSort: () => void;
}
/** 정렬 중인 열의 화살표 (방향은 aria-sort로 낭독) */
const SortMark = ({ sorted }: { sorted?: SortProps['sorted'] }) =>
  sorted ? (
    <svg viewBox="0 0 10 10" className="ml-1 inline h-2.5 w-2.5 text-slate-800" fill="currentColor" aria-hidden>
      <path d={sorted === 'descending' ? 'M1 3h8L5 8z' : 'M1 7h8L5 2z'} />
    </svg>
  ) : null;

/** 누르면 그 열로 정렬, 다시 누르면 반대로 (D82) */
function SortHead({ sorted, onSort, right, tip, className, lead, children }: SortProps & { right?: boolean; /** 제목 뒤의 (?) */ tip?: ReactNode; className?: string; /** 제목 앞에 둘 것 */ lead?: ReactNode; children: ReactNode }) {
  return (
    <th scope="col" aria-sort={sorted} className={cx(TH, 'whitespace-nowrap', right ? 'text-right' : 'text-left', className)}>
      {lead}
      <button type="button" title="누르면 정렬" className={cx('hover:text-slate-900 hover:underline', sorted && 'font-semibold text-slate-900')} onClick={onSort}>
        {children}
        <SortMark sorted={sorted} />
      </button>
      {tip && <> {tip}</>}
    </th>
  );
}

/** 과제 열 제목: 과제명 최대 두 줄, 그 아래 사업기간. 전체 이름은 마우스·포커스로 (D64) */
function HeadCell({ col, code, assumed, lead, ...sort }: { col: SheetCol; code?: string; assumed?: boolean; lead?: ReactNode } & SortProps) {
  if (col.kind !== 'rate')
    return (
      <SortHead {...sort} lead={lead} right={col.kind === 'annual'} className={cx(col.kind === 'name' && cx(FIRST, 'z-20'))}>
        {col.label}
      </SortHead>
    );
  const state = STATE_TEXT[col.state];
  const hint = [col.label, ...(assumed ? ["신규 과제 검토에서 '가정으로 포함'한 검토안 · 읽기 전용"] : []), ...(code ? [`과제번호 ${code}`] : []), ...(col.span ? [`사업기간 ${fullRange(col.span)}`] : ["사업기간을 넣어야 참여율을 넣을 수 있음"]), ...(state && col.span ? [`기준 시점에 ${state} · 합계에 넣지 않음`] : [])].join('\n');
  return (
    <th scope="col" aria-sort={sort.sorted} className={cx(TH, 'min-w-24 text-right align-bottom', assumed && 'border-l border-dashed border-l-brand-600')}>
      <HintText hint={hint} className="ml-auto block max-w-38 text-right" onClick={sort.onSort}>
        <span className="line-clamp-2 font-semibold wrap-anywhere break-keep text-slate-800">
          {col.label}
          <SortMark sorted={sort.sorted} />
        </span>
        {col.span && <span className="block text-xs whitespace-nowrap">{fullRange(col.span)}</span>}
        {state && <span className="block text-xs">{state}</span>}
      </HintText>
      {!assumed && (
        // 급여 정산을 끄면 과제 정보를 열 곳이 없어 여기에 둠 (D91)
        <button
          type="button"
          title="과제 정보 · 연구책임자"
          aria-label={`${col.label} 과제 정보 수정`}
          className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-sage-100 hover:text-slate-700"
          onClick={() => navStore.getState().openPanel({ kind: 'project', id: col.projectId })}
        >
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z" />
          </svg>
        </button>
      )}
    </th>
  );
}

const refitted = (d: Dataset): Dataset => ({ ...d, assignments: refitAuto(d) });

function ColumnSettings() {
  const shown = useNav((s) => s.sheet.shown);
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none rounded-full border border-sage-300 bg-white px-3 py-1 text-sm font-medium text-slate-700 hover:bg-sage-100">열 설정</summary>
      <div className="absolute right-0 z-30 mt-1 w-36 space-y-1 rounded-lg border border-sage-300 bg-white p-2 shadow-md">
        {OPTIONAL_COLUMNS.map((c) => (
          <label key={c} className="flex items-center gap-1.5">
            <input type="checkbox" checked={shown.includes(c)} onChange={(e) => navStore.getState().setSheet({ shown: e.target.checked ? [...shown, c] : shown.filter((x) => x !== c) })} />
            {OPTIONAL_LABEL[c]}
          </label>
        ))}
      </div>
    </details>
  );
}
