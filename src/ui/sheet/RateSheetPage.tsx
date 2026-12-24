/**
 * 참여율 현황 (첫 화면, 개편 4차 G2 · D66): 사람 × 과제 = 총 사업기간 참여율 하나. 기준 시점에 진행 중인 과제를 더해 잔여와 추가 가능 인건비를 본다.
 * 합계·잔여·3책5공·금액은 engine/rateStatus.ts, 월 단위 100% 초과는 보고서(RATE_OVER) 값을 그대로 쓴다.
 */
import { useMemo, useRef, useState, type ClipboardEvent, type MouseEvent, type ReactNode } from 'react';
import { readDate } from '../../domain/dateInput';
import type { Assignment, Dataset, Person } from '../../domain/types';
import { startDateOf, ymOf } from '../../domain/yearMonth';
import { assumedScenarios, withAssumptions } from '../../engine/assumptions';
import { unifyFund } from '../../engine/fundKind';
import { mainFundSource, pairRate, pairRateAt, removePair, setPairRate, type PairRate } from '../../engine/pairRate';
import { computeRateStatus, summarizeRates, type RateStatus, type RateSummary } from '../../engine/rateStatus';
import { FUND_SOURCE_LABEL, selectableFundSources, suggestFundSource } from '../../engine/suggest';
import { refitAuto, setPairAttrs, type Attrs } from '../../engine/yearRates';
import { useApp, useSettlement } from '../../store';
import { createQuickPerson } from '../calculator/model';
import { fullRange } from '../calculator/tags';
import { assumedText, headcount } from '../capacity/review';
import { employmentOf, employmentReason, UNDECIDED_RATE_TAG, type StatusScope } from '../cards/employment';
import { bpToPct, fmtRanges, monthRanges } from '../cards/model';
import { StartGuide } from '../cards/StartGuide';
import { ExportButton } from '../components/ExportDialog';
import { DateTextInput } from '../components/inputs';
import { HintTag, HintText } from '../components/HintTag';
import { SampleBanner } from '../components/SampleBanner';
import { HIDE_NOTE, PERSON_AMOUNT_NOTE, RevealAllButton, Secret, SecretGroup } from '../components/Secret';
import { navStore, useNav } from '../nav';
import { duplicateNames } from '../people/model';
import { btn, cx, fmtNum, getReport, inputCls, newId, todayDate } from '../util';
import { CellMenu, type MenuGroup } from './CellMenu';
import { assumedColumns, fundKindText, OPTIONAL_COLUMNS, OPTIONAL_LABEL, pairText, projectName, rateColumn, rateLabel, ROLE_LABEL, visibleColumns, type RateColumn, type SheetCol } from './model';
import { fundAttrs, hiddenColumnsIn, looksLikeRatio } from './paste';
import { PasteDialog } from './PasteDialog';
import { AddPersonInput, NameCell, PersonCell } from './PersonCells';
import { CellMarks, focusCell, RateCell } from './RateCell';
import { useUndo } from './useUndo';

/** 고정 열·머리줄은 뒤 칸이 비치지 않게 바탕색이 있어야 한다 */
const TH = 'sticky top-0 z-10 border-b border-sage-200 bg-sage-50 px-2 py-2 text-[13px] font-normal text-slate-600';
const TD = 'border-b border-sage-100 px-2 py-1';
const FIRST = 'sticky left-0 border-r border-sage-200';

const YEAR_CHECK_TAG = '연차별 확인 권장';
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
  const columns = useMemo(() => visibleColumns(d, { date, projectId: project?.id, shown, showEnded: view.showEnded }), [d, date, project?.id, shown, view.showEnded]);
  const ended = useMemo(() => d.projects.filter((p) => rateColumn(p, date).state === 'ended').length, [d.projects, date]);
  // '가정 포함 보기' (D80): 합계·잔여·3책5공·월 상한만 임시 과제를 더한 데이터로. 고치는 칸과 저장은 늘 실제 데이터
  const assumed = useMemo(() => assumedScenarios(d), [d]);
  const showAssumed = view.assumed === true && assumed.length > 0;
  const whole = useMemo(() => (showAssumed ? withAssumptions(d) : d), [d, showAssumed]);
  const extra = useMemo(() => (showAssumed ? assumedColumns(whole, date) : []), [whole, showAssumed, date]);
  const status = useMemo(() => computeRateStatus(whole, date), [whole, date]);
  const result = getReport(whole);
  const summary = useMemo(() => summarizeRates(status.values()), [status]);
  const month = ymOf(date);
  const scope: StatusScope = { start: month, end: month, label: month, thisMonth: true };
  const area = useRef<HTMLDivElement>(null);
  const { edit, undo, label: undoLabel } = useUndo(area);
  const [paste, setPaste] = useState<{ text?: string; at?: { row: number; col: number } }>();
  const [menu, setMenu] = useState<{ label: string; anchor: HTMLElement; groups: MenuGroup[] }>();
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

  const removePerson = (p: Person) => {
    const n = d.assignments.filter((a) => a.personId === p.id).length;
    if (!window.confirm(`${p.name || '(이름 없음)'} 1명을 삭제할까요?${n > 0 ? `\n참여 배정 ${n}건도 함께 삭제됩니다.` : ''}`)) return;
    const others = (x: { personId: string }) => x.personId !== p.id;
    edit(`${p.name} 삭제`, (x) => ({
      ...x,
      persons: x.persons.filter((y) => y.id !== p.id),
      assignments: x.assignments.filter(others),
      externalParticipations: x.externalParticipations.filter(others),
    }));
  };
  const openAssign = (p: Person, c?: RateColumn) => navStore.getState().openAssign({ personId: p.id, ...(c ? { projectId: c.projectId } : {}) });
  const personMenu = (p: Person): MenuGroup[] => [
    { items: [{ label: '모든 과제 배정', onSelect: () => openAssign(p) }, { label: '인력 상세', onSelect: () => navStore.getState().openPanel({ kind: 'person', id: p.id }) }] },
    { items: [{ label: '사람 삭제', danger: true, onSelect: () => removePerson(p) }] },
  ];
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
      { title: '역할', items: (['member', 'PI'] as const).map((r) => ({ label: ROLE_LABEL[r], checked: all('role', r), onSelect: attrs(ROLE_LABEL[r], () => ({ role: r })) })) },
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
    setPaste({ text, at: { row, col } });
  };

  /** 옆 칸으로 (사람 행의 아래 끝은 '+ 사람 추가'). 지급구분은 표시만 하는 열이라 건너뜀 */
  const move = (row: number, col: number, dx: number, dy: number) => {
    const next = columns[col + dx]?.kind === 'fund' ? col + dx * 2 : col + dx;
    focusCell(area.current, row + dy, row + dy === d.persons.length ? 0 : next);
  };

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
          <RevealAllButton />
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
      <p className="text-[13px] text-slate-600" data-testid="sheet-note">
        합계 = {date}에 진행 중인 과제의 참여율 합(외부 과제 포함) · 잔여 = 상한 − 합계 · 추가 가능 인건비 = 연봉 × 잔여, 12개월 기준
      </p>
      {showAssumed && <AssumedNote text={assumedText(assumed)} columns={extra} date={date} />}

      <div className="max-h-[calc(100vh-13rem)] min-h-60 overflow-auto rounded-2xl border border-sage-200 bg-white" data-testid="sheet-scroll">
        <table className="w-full border-separate border-spacing-0 text-sm" data-testid="rate-sheet">
          <thead>
            <tr>
              {columns.map((c) => (
                <HeadCell key={c.key} col={c} code={c.kind === 'rate' ? d.projects.find((x) => x.id === c.projectId)?.code : undefined} />
              ))}
              {extra.map((c) => (
                <HeadCell key={c.key} col={c} assumed />
              ))}
              {['합계', '잔여'].map((t) => (
                <th key={t} scope="col" className={cx(TH, 'text-right')}>
                  {t}
                </th>
              ))}
              <th scope="col" className={cx(TH, 'text-right')}>
                <span className="block whitespace-nowrap">추가 가능 인건비</span>
                <span className="block text-xs">잔여 기준 · 연간</span>
              </th>
              <th scope="col" className={cx(TH, 'text-left')}>
                3책5공
              </th>
              <th scope="col" className={cx(TH, 'text-left')}>
                상태
              </th>
            </tr>
          </thead>
          <tbody>
            {d.persons.map((p, i) => {
              const s = status.get(p.id)!;
              const e = employmentOf(d, p, scope);
              const over = monthRanges(overMonths(p.id));
              return (
                <SecretGroup key={p.id}>
                <tr id={`sheet-${p.id}`} data-testid={`sheet-row-${p.id}`}>
                  {columns.map((c, k) => (
                    <td key={c.key} data-cell={`${i}-${k}`} className={cx(TD, k === 0 && cx(FIRST, 'z-[5] bg-white'), (c.kind === 'annual' || c.kind === 'rate') && 'text-right tabular-nums')}>
                      {c.kind === 'name' ? (
                        <NameCell person={p} duplicate={duplicates.has(p.name.trim())} onMove={(dx, dy) => move(i, k, dx, dy)} onContextMenu={(ev) => openMenu(ev, p.name, personMenu(p))} />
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
                        <span className="block min-w-20 whitespace-nowrap text-slate-600">{fundKindText(d.assignments.filter((a) => a.personId === p.id && a.rate !== 0)) || '-'}</span>
                      ) : (
                        <PersonCell person={p} col={c.kind} onSave={savePerson} onMove={(dx, dy) => move(i, k, dx, dy)} onPaste={(ev) => pasteAt(ev, i, k)} />
                      )}
                    </td>
                  ))}
                  {extra.map((c) => (
                    <AssumedCell key={c.key} assignments={whole.assignments.filter((a) => a.personId === p.id && a.projectId === c.projectId)} col={c} person={p} detail={settlement} />
                  ))}
                  <StatusCells s={s} person={p} />
                  <td className={cx(TD, 'whitespace-nowrap')} data-testid={`state-${p.id}`}>
                    <span className="inline-flex items-center gap-1">
                      <HintTag text={e.status} hint={employmentReason(d, p, scope)} />
                      {e.undecided && <HintTag text={UNDECIDED_RATE_TAG} hint={employmentReason(d, p, scope)} />}
                      {over.length > 0 ? (
                        <HintTag tone="error" text="월 상한 초과" hint={`월 참여율 합계가 상한을 넘는 달: ${fmtRanges(over, 5)}`} />
                      ) : (
                        s.checkYears && <HintTag text={YEAR_CHECK_TAG} hint={YEAR_CHECK_HINT} />
                      )}
                      {mixedFunds(p.id).length > 0 && <HintTag tone="warning" text="지급구분 섞임" hint={`${mixedFunds(p.id).join('\n')}\n과제 칸에서 오른쪽 클릭(메뉴 키) → 하나로 맞추기`} />}
                    </span>
                  </td>
                </tr>
                </SecretGroup>
              );
            })}
            <tr>
              <td data-cell={`${d.persons.length}-0`} className={cx(TD, FIRST, 'z-[5] bg-white')}>
                <AddPersonInput
                  exists={(name) => d.persons.some((p) => p.name.trim() === name)}
                  onAdd={(name) => edit(`${name} 추가`, (x) => ({ ...x, persons: [...x.persons, createQuickPerson(newId('person'), { name })] }))}
                  onMove={(_, dy) => move(d.persons.length, 0, 0, dy)}
                  onPaste={(ev) => pasteAt(ev, d.persons.length, 0)}
                />
              </td>
              <td colSpan={columns.length + extra.length + 4} className={cx(TD, 'text-[13px] text-slate-500')}>
                이름을 넣고 Enter · 엑셀에서 복사한 여러 행은 여기에 Ctrl+V
              </td>
            </tr>
          </tbody>
          {d.persons.length > 0 && <SummaryRow summary={summary} columns={[...columns, ...extra]} />}
        </table>
      </div>
      <ul className="list-disc pl-5 text-[13px] text-slate-500">
        <li>칸 = 과제마다 총 사업기간 참여율 하나 · 빈칸(·) = 미참여 · 미정(? 입력) = 참여하지만 참여율 모름 · 0% = 불참</li>
        <li>참여 기간을 따로 정하거나 연차마다 다르게 넣으려면 칸에서 오른쪽 클릭(메뉴 키) → '참여 기간 · 연차별로 다르게'</li>
        <li>방향키·Tab·Enter로 이동, Delete로 비우기, Esc로 입력 취소</li>
        <li>
          {HIDE_NOTE} · {PERSON_AMOUNT_NOTE}
        </li>
      </ul>
      {menu && <CellMenu label={menu.label} anchor={menu.anchor} groups={menu.groups} onClose={closeMenu} />}
      {paste && (
        <PasteDialog
          dataset={d}
          cols={columns}
          {...paste}
          onClose={() => setPaste(undefined)}
          onApply={(plan) => {
            edit(`붙여넣기 ${plan.changes.length}칸`, plan.apply);
            setSheet({ shown: OPTIONAL_COLUMNS.filter((c) => shown.includes(c) || hiddenColumnsIn(plan).includes(c)) });
            setPaste(undefined);
          }}
        />
      )}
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

/** 합계 · 잔여 · 추가 가능 인건비 · 3책5공 */
function StatusCells({ s, person: p }: { s: RateStatus; person: Person }) {
  const absent = s.presence === 'active' ? undefined : ABSENT[s.presence];
  const blocked = s.limit?.concurrent !== undefined;
  const hint = [...(s.externalBp > 0 ? [`외부 과제 ${bpToPct(s.externalBp)} 포함`] : []), ...(s.undecided ? ['참여율 미정은 0%로 보고 합산'] : [])].join('\n');
  return (
    <>
      <td className={cx(TD, 'text-right font-semibold tabular-nums', s.remainingBp < 0 && 'text-red-700')} data-testid={`total-${p.id}`} title={hint || undefined}>
        {bpToPct(s.totalBp)}
        {s.undecided && '+'}
      </td>
      <td className={cx(TD, 'text-right tabular-nums')} data-testid={`left-${p.id}`}>
        {absent ? <Dash why={absent} /> : <span className={cx('font-semibold', s.remainingBp < 0 ? 'text-red-700' : blocked && 'text-slate-400')}>{bpToPct(s.remainingBp)}</span>}
      </td>
      <td className={cx(TD, 'text-right tabular-nums')} data-testid={`left-amount-${p.id}`}>
        {absent ? (
          <Dash why={absent} />
        ) : s.amount === undefined ? (
          <span className="text-[13px] text-slate-500" title="연봉을 넣으면 연봉 × 잔여로 계산">
            연봉 미입력
          </span>
        ) : (
          <span className={cx(blocked ? 'text-slate-400' : 'text-slate-700')}>
            <Secret kind="personAmount" text={fmtNum(s.amount)} label={`${p.name} 추가 가능 인건비`} />
          </span>
        )}
        {!absent && s.undecided && <span className="block text-xs text-slate-500">미정 포함</span>}
      </td>
      <td className={cx(TD, 'text-[13px] whitespace-nowrap')} data-testid={`limit-${p.id}`}>
        <span className="tabular-nums">
          동시수행 {s.concurrent}/{s.maxConcurrent} · 책임 {s.pi}/{s.maxPI}
        </span>
        {s.limit && (
          <span className="block">
            <HintTag
              tone="warning"
              text={blocked ? '동시수행 상한' : '책임 상한'}
              hint={[...(blocked ? [`동시수행 ${s.concurrent}개 · 새 과제에 참여할 수 없음`] : []), ...(s.limit.pi !== undefined ? [`책임 과제 ${s.pi}개 · 새 과제의 연구책임자가 될 수 없음`] : [])].join('\n')}
            />
          </span>
        )}
      </td>
    </>
  );
}

/** 합계 줄: 잔여 참여율 합(인원 환산) · 연봉 있는 인원 수 · 추가 가능 인건비 합 · 연봉 없는 인원의 잔여 합 */
function SummaryRow({ summary: s, columns }: { summary: RateSummary; columns: SheetCol[] }) {
  const cell = 'sticky bottom-0 z-10 border-t border-sage-300 bg-sage-50 px-2 py-2 align-top';
  const annualAt = columns.findIndex((c) => c.kind === 'annual');
  return (
    <tfoot data-testid="sheet-summary">
      <tr>
        <th scope="row" className={cx(cell, FIRST, 'z-20 text-left font-semibold')}>
          합계 {s.people}명
          {s.left > 0 && <span className="block text-xs font-normal text-slate-500">입사 전·퇴사·휴직 {s.left}명 제외</span>}
        </th>
        {annualAt > 1 && <td colSpan={annualAt - 1} className={cell} />}
        <td className={cx(cell, 'text-right text-[13px] whitespace-nowrap')} data-testid="sum-salary">
          연봉 있음 {s.withSalary}명
        </td>
        <td colSpan={columns.length - annualAt} className={cell} />
        <td className={cx(cell, 'text-right tabular-nums')} data-testid="sum-left">
          <span className="font-semibold">{bpToPct(s.remainingBp)}</span>
          <span className="block text-xs whitespace-nowrap text-slate-600">{headcount(s.remainingBp)}</span>
        </td>
        <td className={cx(cell, 'text-right tabular-nums')} data-testid="sum-amount">
          <span className="font-semibold">{fmtNum(s.amount)}</span>
        </td>
        <td colSpan={2} className={cx(cell, 'text-[13px] text-slate-600')} data-testid="sum-notes">
          {s.noSalary > 0 && (
            <span className="block">
              연봉 없는 {s.noSalary}명의 잔여 {bpToPct(s.noSalaryBp)}는 금액에서 제외
            </span>
          )}
          {s.limited.people > 0 && (
            <span className="block text-orange-800">
              동시수행 상한 {s.limited.people}명의 잔여 {bpToPct(s.limited.remainingBp)}가 들어 있음 (새 과제 참여 불가)
            </span>
          )}
        </td>
      </tr>
    </tfoot>
  );
}

const STATE_TEXT = { active: '', before: '시작 전', ended: '종료', none: '사업기간 없음' } as const;

/** 과제 열 제목: 과제명 최대 두 줄, 그 아래 사업기간. 전체 이름은 마우스·포커스로 (D64) */
function HeadCell({ col, code, assumed }: { col: SheetCol; code?: string; assumed?: boolean }) {
  if (col.kind !== 'rate')
    return (
      <th scope="col" className={cx(TH, 'whitespace-nowrap', col.kind === 'annual' ? 'text-right' : 'text-left', col.kind === 'fund' && 'min-w-24',col.kind === 'name' && cx(FIRST, 'z-20'))}>
        {col.label}
      </th>
    );
  const state = STATE_TEXT[col.state];
  const hint = [col.label, ...(assumed ? ["신규 과제 검토에서 '가정으로 포함'한 검토안 · 읽기 전용"] : []), ...(code ? [`과제번호 ${code}`] : []), ...(col.span ? [`사업기간 ${fullRange(col.span)}`] : ["사업기간을 넣어야 참여율을 넣을 수 있음"]), ...(state && col.span ? [`기준 시점에 ${state} · 합계에 넣지 않음`] : [])].join('\n');
  return (
    <th scope="col" className={cx(TH, 'min-w-24 text-right align-bottom', assumed && 'border-l border-dashed border-l-brand-600')}>
      <HintText hint={hint} className="ml-auto block max-w-38 text-right">
        <span className="line-clamp-2 font-semibold wrap-anywhere break-keep text-slate-800">{col.label}</span>
        {col.span && <span className="block text-xs whitespace-nowrap">{fullRange(col.span)}</span>}
        {state && <span className="block text-xs">{state}</span>}
      </HintText>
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
