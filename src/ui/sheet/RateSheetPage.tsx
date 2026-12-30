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
import { underMinPairs } from '../../engine/minRate';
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
import { duplicateNames, isResearcher, setResearcher } from '../people/model';
import { RemovePeopleDialog, ResignDialog } from '../people/PeopleDialogs';
import { btn, cx, fmtNum, getReport, inputCls, newId, RATE_TONE_TEXT, rateTone, todayDate } from '../util';
import { CellMenu, type MenuGroup } from './CellMenu';
import { assumedColumns, fundKindText, OPTIONAL_COLUMNS, OPTIONAL_LABEL, pairText, projectName, rateColumn, rateLabel, ROLE_LABEL, visibleColumns, type RateColumn, type SheetCol } from './model';
import { isLow, matches, nextSort } from './order';
import { fundAttrs, hiddenColumnsIn, looksLikeRatio } from './paste';
import { dropParts, MIXED_FUND_TAG, OVER_TAG, screenSort, sheetOrder, stepLines, underMinTag, YEAR_CHECK_TAG } from './screen';
import { FILTER_LABEL, GAIN_NOTE, SheetCards } from './SummaryCards';
import { PasteDialog } from './PasteDialog';
import { AddPersonInput, NameCell, PersonCell } from './PersonCells';
import { CellMarks, focusCell, RateCell } from './RateCell';
import { useUndo } from './useUndo';

/** 고정 열·머리줄은 뒤 칸이 비치지 않게 바탕색이 있어야 한다 */
const TH = 'sticky top-0 z-10 border-b border-sage-200 bg-sage-50 px-2 py-1.5 text-[13px] font-normal text-slate-600';
const TD = 'border-b border-sage-100 px-2 py-0.5';
const FIRST = 'sticky left-0 border-r border-sage-200';

/** 잔여 숫자의 폭: 제목·칸·합계의 숫자가 한 줄로 맞게 (그 오른쪽에 막대와 '→ 3월부터 20%') */
const LEFT_NUM = 'inline-block w-14 shrink-0 text-right';

/** 여러 명 고르기. 칸 이동(방향키)에서는 건너뜀 */
const PickBox = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) => (
  <input type="checkbox" data-skip-cell aria-label={label} title={label} className="mr-2 h-4 w-4 shrink-0 align-middle accent-brand-700" checked={checked} onChange={(e) => onChange(e.target.checked)} />
);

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
  // '연구 인력만 보기' (D102): '연구 인력' 체크를 끈 사람을 표·요약 카드·합계 줄에서 함께 뺌
  const others = useMemo(() => new Map(d.persons.filter((p) => !isResearcher(p)).map((p) => [p.id, p])), [d]);
  const researchOnly = view.researchOnly === true && others.size > 0;
  const statusList = useMemo(() => [...status].filter(([id]) => !researchOnly || !others.has(id)).map(([, s]) => s), [status, researchOnly, others]);
  const summary = useMemo(() => summarizeRates(statusList), [statusList]);
  // 연봉 인상 시 협약변경으로 확보 가능한 참여율 (참고값, D93). 아직 협약이 없는 가정 과제는 넣지 않음
  const gains = useMemo(() => computeAmendGain(d, date), [d, date]);
  const gainBp = [...gains.values()].reduce((n, x) => n + x.bp, 0);
  // 과제의 최소 참여율보다 낮은 배정 (D99). 아직 과제가 아닌 가정은 넣지 않음
  const underMin = useMemo(() => underMinPairs(d, date), [d, date]);
  const month = ymOf(date);
  const scope: StatusScope = { start: month, end: month, label: month, thisMonth: true };
  const area = useRef<HTMLDivElement>(null);
  const { edit, undo, label: undoLabel } = useUndo(area);
  const [paste, setPaste] = useState<{ text?: string; at?: { col: number; personId?: string } }>();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [removing, setRemoving] = useState<string[]>();
  const [resigning, setResigning] = useState<string>();
  const [menu, setMenu] = useState<{ label: string; anchor: HTMLElement; groups: MenuGroup[] }>();

  // 줄 순서와 필터 (D82). 엑셀 내보내기도 같은 순서 (D94)
  const sort = useMemo(() => screenSort(d, view, { date, showPay }), [d, view, date, showPay]);
  const fresh = useMemo(
    () => sheetOrder(d, whole, status, sort, date).filter((id) => (!filter || matches(filter, status.get(id)!)) && !(researchOnly && others.has(id))),
    [d, whole, status, sort, filter, date, researchOnly, others],
  );
  // 칸을 고칠 때마다 줄이 옮겨 다니지 않게, 정렬·필터·기준 시점·인원이 바뀔 때만 순서를 다시 정한다
  const orderKey = JSON.stringify([sort, filter, date, showAssumed, researchOnly && [...others.keys()], d.persons.map((p) => p.id)]);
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

  /** '연구 인력' 체크를 여러 명 한꺼번에 (D102) */
  const markResearch = (ids: readonly string[], on: boolean) =>
    edit(`${ids.length === 1 ? byId.get(ids[0]!)?.name : `${ids.length}명`} 연구 인력 ${on ? '켜기' : '끄기'}`, (x) => ({ ...x, persons: x.persons.map((p) => (ids.includes(p.id) ? setResearcher(p, on) : p)) }));

  const openAssign = (p: Person, c?: RateColumn) => navStore.getState().openAssign({ personId: p.id, ...(c ? { projectId: c.projectId } : {}) });
  /** 줄 끝 '⋯' 메뉴 (D83). 이름 칸의 오른쪽 클릭 메뉴에는 '모든 과제 배정'도 */
  const rowMenu = (p: Person): MenuGroup[] => [
    {
      items: [
        { label: '정보 수정', onSelect: () => navStore.getState().openPanel({ kind: 'person', id: p.id }) },
        { label: '퇴사 처리', onSelect: () => setResigning(p.id) },
        { label: isResearcher(p) ? '연구 인력 끄기' : '연구 인력 켜기', onSelect: () => markResearch([p.id], !isResearcher(p)) },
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

  /** 이름 뒤의 열 수: 합계 · 잔여 · 3책5공 · 메뉴 + 상태(연봉을 가렸을 때) 또는 추가 가능 인건비(보일 때) */
  const tailSpan = columns.length - 1 + extra.length + 5;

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
      <div className="flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-slate-600">
        <span className="inline-flex items-center gap-1" data-testid="sheet-note">
          {date} 기준 · 외부 과제 포함
          <InfoTip
            label="합계·잔여·추가 가능 인건비 계산 방법"
            hint={`합계 = ${date}에 진행 중인 과제의 참여율 합(외부 과제 포함)\n잔여 = 상한 − 합계\n'→ 3월부터 20%' = 이미 넣은 과제 때문에 그때부터 줄어드는 잔여\n추가 가능 인건비 = 연봉 × 잔여, 12개월 기준\n${PERSON_AMOUNT_NOTE}`}
          />
        </span>
        {d.persons.length > 0 && (
          <span className="inline-flex items-center gap-1" data-testid="sheet-research">
            <label className={cx('flex items-center gap-1', others.size === 0 && 'text-slate-400')}>
              <input type="checkbox" disabled={others.size === 0} checked={researchOnly} onChange={(e) => setSheet({ researchOnly: e.target.checked })} />
              연구 인력만 보기{researchOnly && ` · ${others.size}명 숨김`}
            </label>
            <InfoTip
              label="연구 인력만 보기 설명"
              hint={`'연구 인력' 체크를 끈 사람을 표와 요약에서 뺌 (처음에는 모두 켬)\n${others.size > 0 ? `끈 사람 ${others.size}명: ${[...others.values()].map((p) => p.name || '(이름 없음)').join(', ')}` : '지금은 끈 사람 없음'}\n끄고 켜기: 줄 끝 '⋯', 여러 명 선택, 인력 정보 · 엑셀에는 늘 전체 인원`}
            />
          </span>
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
            {([true, false] as const).map((on) => (
              <button key={String(on)} type="button" className={cx(btn.base, btn.secondary)} disabled={picked.every((id) => isResearcher(byId.get(id)!) === on)} onClick={() => markResearch(picked, on)}>
                연구 인력 {on ? '켜기' : '끄기'}
              </button>
            ))}
            <button type="button" className={cx(btn.base, btn.danger)} onClick={() => setRemoving(picked)}>
              선택한 사람 삭제
            </button>
            <button type="button" className={btn.link} onClick={() => setSelected(new Set())}>
              선택 해제
            </button>
          </span>
        )}
      </div>

      <div className="max-h-[calc(100vh-14.5rem)] min-h-60 overflow-auto rounded-2xl border border-sage-200 bg-white" data-testid="sheet-scroll">
        <table className="w-full border-separate border-spacing-0 text-sm" data-testid="rate-sheet">
          <thead>
            <tr>
              {columns.map((c) => (
                <HeadCell
                  key={c.key}
                  col={c}
                  code={c.kind === 'rate' ? d.projects.find((x) => x.id === c.projectId)?.code : undefined}
                  lead={c.kind === 'name' && rows.length > 0 && <PickBox label="보이는 사람 모두 선택" checked={picked.length === rows.length} onChange={(on) => pick(rows.map((p) => p.id), on)} />}
                  tip={c.kind === 'name' && showPay && <SortButton {...head('state')}>상태</SortButton>}
                  {...head(c.key)}
                />
              ))}
              {extra.map((c) => (
                <HeadCell key={c.key} col={c} assumed {...head(c.key)} />
              ))}
              <SortHead {...head('total')} right>
                합계
              </SortHead>
              <SortHead {...head('left')} className="pl-9!">
                잔여
              </SortHead>
              {showPay && (
                <SortHead {...head('amount')} right className="w-20 leading-4 whitespace-normal!">
                  추가 가능 인건비
                </SortHead>
              )}
              <SortHead {...head('limit')} className={cx(showPay && 'w-12 leading-5 whitespace-normal!')} tip={<LimitTip presets={d.presets} />}>
                3책5공
              </SortHead>
              {!showPay && <SortHead {...head('state')}>상태</SortHead>}
              <th scope="col" className={cx(TH, 'right-0 z-20 w-8 px-0!')}>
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
              const under = underMin.filter((x) => x.personId === p.id);
              const tags = (
                <>
                  {e.status !== '참여 중' && <HintTag text={e.status} hint={employmentReason(d, p, scope)} />}
                  {e.undecided && <HintTag text={UNDECIDED_RATE_TAG} hint={employmentReason(d, p, scope)} />}
                  {over.length > 0 ? (
                    <HintTag tone="error" text={OVER_TAG} hint={`월 참여율 합계가 상한을 넘는 달: ${fmtRanges(over, 5)}`} />
                  ) : (
                    s.checkYears && <HintTag text={YEAR_CHECK_TAG} hint={YEAR_CHECK_HINT} />
                  )}
                  {mixedFunds(p.id).length > 0 && <HintTag tone="warning" text={MIXED_FUND_TAG} hint={`${mixedFunds(p.id).join('\n')}\n과제 칸에서 오른쪽 클릭(메뉴 키) → 하나로 맞추기`} />}
                  {under.length > 0 && (
                    <HintTag
                      tone="warning"
                      text={underMinTag(under)}
                      hint={`${under.map((x) => `${projectName(d.projects.find((y) => y.id === x.projectId)!)}: ${x.rate}% · 이 과제의 최소 참여율 ${x.min}% (공고 기준, 과제 정보에서 변경)`).join('\n')}\n참여율은 0%(불참) 또는 최소 참여율 이상이어야 함 · 데이터는 바꾸지 않음`}
                    />
                  )}
                </>
              );
              return (
                <tr key={p.id} id={`sheet-${p.id}`} data-testid={`sheet-row-${p.id}`} className={low ? 'bg-orange-50' : undefined}>
                  {columns.map((c, k) => (
                    <td key={c.key} data-cell={`${i}-${k}`} className={cx(TD, k === 0 && cx(FIRST, 'z-[5]', low ? 'bg-orange-50' : 'bg-white'), (c.kind === 'annual' || c.kind === 'rate') && 'text-right tabular-nums', c.kind === 'rate' && 'px-1!')}>
                      {c.kind === 'name' ? (
                        <span className="flex items-center">
                          <PickBox label={`${p.name || '(이름 없음)'} 선택`} checked={selected.has(p.id)} onChange={(on) => pick([p.id], on)} />
                          {/* 연봉을 보이면 '상태' 열 대신 이름 옆에, 좁으면 이름 아래 줄에 (D102) */}
                          <span className="flex flex-wrap items-center gap-x-1.5">
                            <span>
                              <NameCell person={p} duplicate={duplicates.has(p.name.trim())} onMove={(dx, dy) => move(i, k, dx, dy)} onContextMenu={(ev) => openMenu(ev, p.name, personMenu(p))} />
                            </span>
                            {showPay && (
                              <span className="inline-flex flex-wrap items-center gap-1 leading-4" data-testid={`state-${p.id}`}>
                                {tags}
                              </span>
                            )}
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
                  <StatusCells s={s} person={p} date={date} showPay={showPay} stacked={showPay || shown.length > 0} gain={gains.get(p.id)} />
                  {!showPay && (
                    <td className={cx(TD, 'whitespace-nowrap')} data-testid={`state-${p.id}`}>
                      <span className="inline-flex items-center gap-1">{tags}</span>
                    </td>
                  )}
                  <td className={cx(TD, 'sticky right-0 z-[5] px-0! text-center', low ? 'bg-orange-50' : 'bg-white')}>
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
          {d.persons.length > 0 && <SummaryRow summary={summary} columns={[...columns, ...extra]} showPay={showPay} label={researchOnly ? '연구 인력' : filter ? '전체 합계' : '합계'} />}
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

const barWidth = (bp: number) => `${Math.max(0, Math.min(100, bp / 100))}%`;

/** 합계 · 잔여('→ 3월부터 20%', D101) · 추가 가능 인건비(연봉을 보일 때만) · 3책5공 */
function StatusCells({ s, person: p, date, showPay, stacked, gain }: { s: RateStatus; person: Person; date: string; showPay: boolean; /** 열이 많을 때 3책5공을 두 줄로 */ stacked: boolean; gain: AmendGain | undefined }) {
  const later = dropParts(s, date);
  const laterHint = ['앞으로의 잔여 (이미 넣은 과제 기준)', ...stepLines(s)].join('\n');
  const absent = s.presence === 'active' ? undefined : ABSENT[s.presence];
  const blocked = s.limit?.concurrent !== undefined;
  const hint = [...(s.externalBp > 0 ? [`외부 과제 ${bpToPct(s.externalBp)} 포함`] : []), ...(s.undecided ? ['참여율 미정은 0%로 보고 합산'] : [])].join('\n');
  const tone = rateTone(s.totalBp, s.totalBp + s.remainingBp);
  const limitParts = <LimitCount s={s} stacked={stacked || 'narrow'} />;
  return (
    <>
      <td className={cx(TD, 'text-right font-semibold tabular-nums')} data-testid={`total-${p.id}`} data-tone={tone} title={hint || undefined}>
        <span className={RATE_TONE_TEXT[tone]}>
          {bpToPct(s.totalBp)}
          {s.undecided && '+'}
        </span>
      </td>
      <td className={cx(TD, 'tabular-nums')} data-testid={`left-${p.id}`}>
        {absent ? (
          <span className={LEFT_NUM}>
            <Dash why={absent} />
          </span>
        ) : (
          // 막대는 잔여 숫자 바로 오른쪽 (합계의 막대로 보이지 않게). 앞으로 줄어들 몫은 연하게
          <span className="flex items-center gap-2">
            <span className={cx(LEFT_NUM, 'font-semibold', s.remainingBp < 0 ? 'text-red-700' : blocked && 'text-slate-400')}>{bpToPct(s.remainingBp)}</span>
            <span className={cx('relative h-2 w-14 shrink-0 overflow-hidden rounded-full bg-slate-200 max-[1400px]:hidden', stacked && 'hidden')} aria-hidden>
              <span className={cx('block h-full rounded-full', blocked ? 'bg-slate-400' : isLow(s) ? 'bg-orange-500' : s.lowest ? 'bg-brand-200' : 'bg-brand-400')} style={{ width: barWidth(s.remainingBp) }} data-fill />
              {s.lowest && !blocked && !isLow(s) && <span className="absolute inset-y-0 left-0 rounded-full bg-brand-400" style={{ width: barWidth(s.lowest.remainingBp) }} data-fill-later />}
            </span>
            {later && (
              <HintText testId={`later-${p.id}`} hint={laterHint} className={cx('text-[13px] font-semibold whitespace-nowrap underline decoration-dotted underline-offset-4', s.lowest!.remainingBp < 0 ? 'text-red-700' : 'text-orange-700')}>
                → {later[0]}
                {later[1] && (
                  <>
                    {' '}
                    <span className={cx(stacked ? 'block text-left text-xs leading-3.5' : 'max-[1500px]:block max-[1500px]:text-left max-[1500px]:text-xs')}>· {later[1]}</span>
                  </>
                )}
              </HintText>
            )}
          </span>
        )}
        {gain && (
          <HintText
            testId={`gain-${p.id}`}
            hint={[...gain.projects.map((x) => `${x.name} ${bpToPct(x.fromBp)} → ${bpToPct(x.toBp)} (+${bpToPct(x.fromBp - x.toBp)})`), GAIN_NOTE, '참고값 · 잔여와 금액에는 넣지 않음'].join('\n')}
            className="block text-xs whitespace-nowrap text-slate-500 underline decoration-dotted underline-offset-2"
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
        {!absent && s.drop && s.lowest?.amount !== undefined && (
          <span className="block text-xs leading-4 text-orange-700" title={`${s.lowest.from}부터 잔여 ${bpToPct(s.lowest.remainingBp)}일 때의 연간 금액`} data-testid={`later-amount-${p.id}`}>
            → {fmtNum(s.lowest.amount)}
          </span>
        )}
        {!absent && s.undecided && <span className="block text-xs text-slate-500">미정 포함</span>}
      </td>
      )}
      <td className={cx(TD, 'relative whitespace-nowrap text-slate-500 tabular-nums', stacked ? 'text-xs leading-3.5' : 'text-[13px] max-[1500px]:text-xs max-[1500px]:leading-3.5')} data-testid={`limit-${p.id}`}>
        {s.limit ? (
          <HintText
            hint={[...(blocked ? [`동시수행 ${s.concurrent}개 · 새 과제에 참여할 수 없음`] : []), ...(s.limit.pi !== undefined ? [`책임 과제 ${s.pi}개 · 새 과제의 연구책임자가 될 수 없음`] : [])].join('\n')}
            label={`${limitText(s)}, 상한`}
            className={cx('underline decoration-dotted', 'text-left', stacked ? 'underline-offset-2' : 'underline-offset-4')}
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
function SummaryRow({ summary: s, columns, showPay, label }: { summary: RateSummary; columns: SheetCol[]; showPay: boolean; label: string }) {
  const cell = 'sticky bottom-0 z-10 border-t border-sage-300 bg-sage-50 px-2 py-1.5 whitespace-nowrap';
  const annualAt = columns.findIndex((c) => c.kind === 'annual');
  return (
    <tfoot data-testid="sheet-summary">
      <tr>
        <th scope="row" className={cx(cell, FIRST, 'z-20 text-left font-semibold')}>
          {label} {s.people}명
          {s.left > 0 && (
            <span className="text-xs font-normal text-slate-500" title={`입사 전·퇴사·휴직 ${s.left}명 제외`}>
              {' '}
              · {s.left}명 제외
            </span>
          )}
        </th>
        {annualAt > 1 && <td colSpan={annualAt - 1} className={cell} />}
        {annualAt > 0 && (
          <td className={cx(cell, 'text-right text-[13px] whitespace-nowrap')} data-testid="sum-salary">
            연봉 있음 {s.withSalary}명
          </td>
        )}
        <td colSpan={columns.length - Math.max(annualAt, 0)} className={cell} />
        <td className={cx(cell, 'tabular-nums')} data-testid="sum-left">
          <span className={cx(LEFT_NUM, 'font-semibold')}>{bpToPct(s.remainingBp)}</span>
          <span className="ml-2 text-xs text-slate-600">{headcount(s.remainingBp)}</span>
        </td>
        {showPay && (
          <td className={cx(cell, 'text-right tabular-nums')} data-testid="sum-amount">
            <span className="font-semibold">{fmtNum(s.amount)}</span>
          </td>
        )}
        <td colSpan={showPay ? 2 : 3} className={cell} />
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

const SortButton = ({ sorted, onSort, children }: SortProps & { children: ReactNode }) => (
  <button type="button" title="누르면 정렬" className={cx('hover:text-slate-900 hover:underline', sorted && 'font-semibold text-slate-900')} onClick={onSort}>
    {children}
    <SortMark sorted={sorted} />
  </button>
);

/** 누르면 그 열로 정렬, 다시 누르면 반대로 (D82) */
function SortHead({ sorted, onSort, right, tip, className, lead, children }: SortProps & { right?: boolean; /** 제목 뒤의 (?) */ tip?: ReactNode; className?: string; /** 제목 앞에 둘 것 */ lead?: ReactNode; children: ReactNode }) {
  return (
    <th scope="col" aria-sort={sorted} className={cx(TH, 'whitespace-nowrap', right ? 'text-right' : 'text-left', className)}>
      {lead}
      <SortButton sorted={sorted} onSort={onSort}>
        {children}
      </SortButton>
      {tip && <> {tip}</>}
    </th>
  );
}

/** 과제 열 제목: 과제명 최대 두 줄, 그 아래 사업기간. 전체 이름은 마우스·포커스로 (D64) */
function HeadCell({ col, code, assumed, lead, tip, ...sort }: { col: SheetCol; code?: string; assumed?: boolean; lead?: ReactNode; tip?: ReactNode } & SortProps) {
  if (col.kind !== 'rate')
    return (
      <SortHead {...sort} lead={lead} tip={tip && <>· {tip}</>} right={col.kind === 'annual'} className={cx(col.kind === 'name' && cx(FIRST, 'z-20'))}>
        {col.label}
      </SortHead>
    );
  const state = STATE_TEXT[col.state];
  const hint = [col.label, ...(assumed ? ["신규 과제 검토에서 '가정으로 포함'한 검토안 · 읽기 전용"] : []), ...(code ? [`과제번호 ${code}`] : []), ...(col.span ? [`사업기간 ${fullRange(col.span)}`] : ["사업기간을 넣어야 참여율을 넣을 수 있음"]), ...(state && col.span ? [`기준 시점에 ${state} · 합계에 넣지 않음`] : [])].join('\n');
  return (
    <th scope="col" aria-sort={sort.sorted} className={cx(TH, 'min-w-24 px-1! text-right align-bottom', assumed && 'border-l border-dashed border-l-brand-600')}>
      <HintText hint={hint} className="ml-auto block max-w-30 text-right leading-4" onClick={sort.onSort}>
        <span className="line-clamp-2 font-semibold wrap-anywhere break-keep text-slate-800">
          {col.label}
          <SortMark sorted={sort.sorted} />
        </span>
        {state && <span className="block text-xs">{state}</span>}
        <span className={cx('block h-4 text-xs whitespace-nowrap', !assumed && 'pr-4')}>{col.span && fullRange(col.span)}</span>
      </HintText>
      {!assumed && (
        // 급여 정산을 끄면 과제 정보를 열 곳이 없어 여기에 둠 (D91)
        <button
          type="button"
          title="과제 정보 · 연구책임자"
          aria-label={`${col.label} 과제 정보 수정`}
          className="absolute right-0.5 bottom-1 inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-sage-100 hover:text-slate-700"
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
