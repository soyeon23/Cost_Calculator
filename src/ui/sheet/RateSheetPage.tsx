/**
 * 인원·참여율 (수정 묶음 3, D61): 사람 × 과제 표 한 화면에서 연봉과 연차별 참여율을 본다.
 * 합계·잔여·상태는 엔진 값과 계산기 목록의 함수를 그대로 쓴다.
 */
import { useMemo, useRef, useState, type ClipboardEvent, type MouseEvent } from 'react';
import type { Assignment, Dataset, Person } from '../../domain/types';
import { NO_TOTAL, totalText, yearTotals } from '../../engine/rateSheet';
import { FUND_SOURCE_LABEL, selectableFundSources, suggestFundSource } from '../../engine/suggest';
import { refitAuto, removeYear, setYearAttrs, setYearRate, yearCells, type Attrs, type YearCell } from '../../engine/yearRates';
import { computeRemaining, remainingScope, scopeOptions, type Scope } from '../../engine/yearView';
import { useApp } from '../../store';
import { createQuickPerson, thisMonth } from '../calculator/model';
import { fullRange } from '../calculator/tags';
import { employmentOf, employmentReason, statusScope, UNDECIDED_RATE_TAG } from '../cards/employment';
import { fmtRange } from '../cards/model';
import { isUnassigned } from '../cards/model';
import { RemainingAmount, RemainingRate } from '../cards/PersonRow';
import { StartGuide } from '../cards/StartGuide';
import { HintTag, HintText } from '../components/HintTag';
import { SampleBanner } from '../components/SampleBanner';
import { GUESS_NOTE, HIDE_NOTE, RevealAllButton } from '../components/Secret';
import { navStore, useNav } from '../nav';
import { COLUMN_LABEL, duplicateNames } from '../people/model';
import { btn, cx, getReport, inputCls, newId, todayDate } from '../util';
import { CellMenu, type MenuGroup } from './CellMenu';
import { OPTIONAL_COLUMNS, rateLabel, ROLE_LABEL, visibleColumns, type RateColumn, type SheetCol } from './model';
import { hiddenColumnsIn, looksLikeRatio } from './paste';
import { PasteDialog } from './PasteDialog';
import { AddPersonInput, NameCell, PersonCell } from './PersonCells';
import { CellMarks, focusCell, RateCell } from './RateCell';
import { useUndo } from './useUndo';

const BASIS = { rest: '이번 달부터 남은 달 기준', past: '지난 기간 전체 · 참고용', full: '그 해 전체 기준' } as const;
/** 고정 열·머리줄은 뒤 칸이 비치지 않게 바탕색이 있어야 한다 */
const TH = 'sticky top-0 z-10 border-b border-sage-200 bg-sage-50 px-2 py-2 text-[13px] font-normal text-slate-600';
const TD = 'border-b border-sage-100 px-2 py-1';
const FIRST = 'sticky left-0 border-r border-sage-200';

export function RateSheetPage() {
  const d = useApp((s) => s.dataset);
  const { projectId, year, shown } = useNav((s) => s.sheet);
  const setSheet = navStore.getState().setSheet;
  const result = getReport(d);

  const project = d.projects.find((p) => p.id === projectId);
  const scopes = useMemo(() => scopeOptions(d, undefined, todayDate()), [d]);
  const years = scopes.options.filter((o): o is Scope & { year: number } => o.year !== undefined);
  const scope = years.find((o) => o.year === year) ?? years.find((o) => o.key === scopes.defaultKey);
  const columns = useMemo(() => visibleColumns(d, scope?.year, project?.id, new Set(shown)), [d, scope?.year, project?.id, shown]);
  const totals = useMemo(() => (result.ok && scope ? yearTotals(result.report, scope.year) : undefined), [result, scope]);
  const rest = scope && remainingScope(scope, thisMonth());
  const remaining = useMemo(() => (rest ? computeRemaining(d, rest) : undefined), [d, rest?.start, rest?.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const status = statusScope(scope, thisMonth());
  const area = useRef<HTMLDivElement>(null);
  const { edit, undo, label: undoLabel } = useUndo(area);
  const [paste, setPaste] = useState<{ text?: string; at?: { row: number; col: number } }>();
  const [menu, setMenu] = useState<{ label: string; anchor: HTMLElement; groups: MenuGroup[] }>();
  if (!result.ok) return <p className="text-red-700">계산 오류: {result.message}</p>;

  /** 참여율 칸 하나 바꾸기 */
  const change = (p: Person, c: RateColumn, what: string, fn: (d: Dataset, ref: { personId: string; projectId: string; year: number; newId: () => string }) => Assignment[] | null) =>
    edit(`${p.name} ${c.label} ${what}`, (x) => {
      const assignments = fn(x, { personId: p.id, projectId: c.projectId, year: c.projectYear, newId: () => newId('asg') });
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
  /** 사람별 배정 창에서 그 칸의 기간 나누기 */
  const openSplit = (p: Person, c: RateColumn) => navStore.getState().openAssign({ personId: p.id, projectId: c.projectId, year: c.projectYear, split: true });
  const personMenu = (p: Person): MenuGroup[] => [
    { items: [{ label: '모든 과제 배정', onSelect: () => navStore.getState().openAssign({ personId: p.id }) }, { label: '인력 상세', onSelect: () => navStore.getState().openPanel({ kind: 'person', id: p.id }) }] },
    { items: [{ label: '사람 삭제', danger: true, onSelect: () => removePerson(p) }] },
  ];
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

  /** 옆 칸으로 (사람 행의 아래 끝은 '+ 사람 추가') */
  const move = (row: number, col: number, dx: number, dy: number) => focusCell(area.current, row + dy, row + dy === d.persons.length ? 0 : col + dx);

  return (
    <div ref={area} className="mx-auto max-w-[1600px] space-y-2">
      <SampleBanner d={d} />
      {(d.projects.length === 0 || d.persons.length === 0 || d.assignments.length === 0) && <StartGuide d={d} />}
      <div className="flex flex-wrap items-center gap-3 text-[13px] text-slate-600">
        <h2 className="text-base font-bold text-slate-900">인원·참여율</h2>
        {scope && (
          <label className="flex items-center gap-1">
            기준 연도
            <select aria-label="기준 연도" className={cx(inputCls, 'h-8')} value={scope.year} onChange={(e) => setSheet({ year: Number(e.target.value) })}>
              {years.map((o) => (
                <option key={o.key} value={o.year}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {d.projects.length > 0 && (
          <label className="flex items-center gap-1">
            과제
            <select aria-label="과제로 거르기" className={cx(inputCls, 'h-8 max-w-56')} value={project?.id ?? ''} onChange={(e) => setSheet({ projectId: e.target.value || undefined })}>
              <option value="">전체</option>
              {d.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name || p.code || '(과제명 없음)'}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <RevealAllButton />
          <button type="button" className={cx(btn.base, btn.secondary)} onClick={() => setPaste({})}>
            엑셀에서 붙여넣기
          </button>
          <ColumnSettings />
          <button type="button" className={cx(btn.base, btn.secondary)} disabled={!undoLabel} title={undoLabel ? `${undoLabel} (Ctrl+Z)` : '되돌릴 입력 없음'} onClick={undo}>
            되돌리기
          </button>
        </span>
      </div>
      {scope && (
        <p className="text-[13px] text-slate-600" data-testid="sheet-note">
          합계 = {scope.label} 중 가장 높은 달(외부 과제 포함) · 잔여 = {BASIS[rest!.basis]} ({fmtRange(rest!)}){rest!.basis === 'rest' && ' · 기간이 달라 합계와 더해 100%가 아닐 수 있음'}
        </p>
      )}

      <div className="max-h-[calc(100vh-13rem)] min-h-60 overflow-auto rounded-2xl border border-sage-200 bg-white" data-testid="sheet-scroll">
        <table className="w-full border-separate border-spacing-0 text-sm" data-testid="rate-sheet">
          <thead>
            <tr>
              {columns.map((c) => (
                <HeadCell
                  key={c.key}
                  col={c}
                  {...(c.kind === 'rate' && {
                    code: d.projects.find((x) => x.id === c.projectId)?.code,
                    period: c.crosses || columns.filter((x) => x.kind === 'rate' && x.projectId === c.projectId).length > 1,
                  })}
                />
              ))}
              {scope && (
                <>
                  <th scope="col" className={cx(TH, 'text-right')}>
                    합계
                  </th>
                  <th scope="col" className={cx(TH, 'text-right')}>
                    잔여
                  </th>
                  <th scope="col" className={cx(TH, 'text-right whitespace-nowrap')}>
                    잔여 금액
                  </th>
                </>
              )}
              <th scope="col" className={cx(TH, 'text-left')}>
                상태
              </th>
            </tr>
          </thead>
          <tbody>
            {d.persons.map((p, i) => {
              const total = totals?.get(p.id) ?? NO_TOTAL;
              const left = remaining?.get(p.id);
              const e = employmentOf(d, p, status);
              /** 칸 메뉴: 재원·역할은 그 연차만 (배정 창은 과제의 모든 연차) */
              const rateMenu = (c: RateColumn, cell: YearCell): MenuGroup[] => {
                const undecide = { label: cell.kind === 'none' ? '미정으로 참여' : '미정으로 두기', onSelect: () => change(p, c, '미정', (x, ref) => setYearRate(x, { ...ref, rate: null })) };
                if (cell.kind === 'none') return [{ items: [undecide] }];
                const all = <K extends 'role' | 'fundSource'>(key: K, v: Assignment[K]) => cell.assignments.every((a) => a[key] === v);
                const attrs = (what: string, a: Attrs) => () => change(p, c, what, (x, ref) => setYearAttrs(x, { ...ref, attrs: a }));
                const suggested = suggestFundSource(p, d.projects.find((x) => x.id === c.projectId)!, d.company).source;
                return [
                  {
                    title: `재원 (${c.projectYear}차만)`,
                    items: selectableFundSources(d.company, cell.assignments[0]!.fundSource).map((f) => ({
                      label: `${FUND_SOURCE_LABEL[f]}${f === suggested ? ' (제안)' : ''}`,
                      checked: all('fundSource', f),
                      onSelect: attrs(FUND_SOURCE_LABEL[f], { fundSource: f }),
                    })),
                  },
                  {
                    title: `역할 (${c.projectYear}차만)`,
                    items: (['member', 'PI'] as const).map((r) => ({ label: ROLE_LABEL[r], checked: all('role', r), onSelect: attrs(ROLE_LABEL[r], { role: r }) })),
                  },
                  { items: [...(cell.kind === 'single' && cell.rate !== null ? [undecide] : []), { label: '기간 나누기', onSelect: () => openSplit(p, c) }, { label: '이 해 참여 빼기', danger: true, onSelect: () => change(p, c, '참여 빼기', removeYear) }] },
                ];
              };
              const cells = new Map(d.projects.map((pj) => [pj.id, yearCells(d, p.id, pj.id)]));
              return (
                <tr key={p.id} id={`sheet-${p.id}`} data-testid={`sheet-row-${p.id}`}>
                  {columns.map((c, k) => {
                    const cell = c.kind === 'rate' ? cells.get(c.projectId)!.find((x) => x.year === c.projectYear)! : undefined;
                    return (
                    <td key={c.key} data-cell={`${i}-${k}`} className={cx(TD, k === 0 && cx(FIRST, 'z-[5] bg-white'), (c.kind === 'annual' || c.kind === 'rate') && 'text-right tabular-nums')}>
                      {c.kind === 'name' ? (
                        <NameCell person={p} duplicate={duplicates.has(p.name.trim())} onMove={(dx, dy) => move(i, k, dx, dy)} onContextMenu={(ev) => openMenu(ev, p.name, personMenu(p))} />
                      ) : c.kind === 'rate' ? (
                        <RateCell
                          cell={cell!}
                          label={`${p.name || '(이름 없음)'} ${c.label} ${scope!.year}년 참여율`}
                          marks={<CellMarks assignments={cell!.assignments} />}
                          onContextMenu={(ev) => openMenu(ev, `${p.name} ${c.label}`, rateMenu(c, cell!))}
                          over={total.overProjects.has(c.projectId)}
                          onRate={(rate) => change(p, c, rateLabel(rate), (x, ref) => setYearRate(x, { ...ref, rate }))}
                          onRemove={() => change(p, c, '참여 빼기', removeYear)}
                          onMixed={() => openSplit(p, c)}
                          onMove={(dx, dy) => move(i, k, dx, dy)}
                          onPaste={(ev) => pasteAt(ev, i, k)}
                        />
                      ) : (
                        <PersonCell person={p} col={c.kind} onSave={savePerson} onMove={(dx, dy) => move(i, k, dx, dy)} onPaste={(ev) => pasteAt(ev, i, k)} />
                      )}
                    </td>
                    );
                  })}
                  {scope && (
                    <>
                      <td
                        className={cx(TD, 'text-right font-semibold tabular-nums', total.overMonths.length > 0 && 'text-red-700')}
                        data-testid={`total-${p.id}`}
                        title={[total.month && `가장 높은 달 ${total.month}`, total.undecided && '참여율 미정은 0%로 보고 합계', total.overMonths.length > 0 && `상한 초과 ${total.overMonths.length}개월`].filter(Boolean).join('\n') || undefined}
                      >
                        {totalText(total)}
                      </td>
                      <td className={cx(TD, 'text-right')} data-testid={`left-${p.id}`}>
                        <RemainingRate value={left} />
                      </td>
                      <td className={cx(TD, 'text-right')} data-testid={`left-amount-${p.id}`}>
                        <RemainingAmount name={p.name} value={left} muted={isUnassigned(d, p.id)} />
                      </td>
                    </>
                  )}
                  <td className={cx(TD, 'whitespace-nowrap')} data-testid={`state-${p.id}`}>
                    <HintTag text={e.status} hint={employmentReason(d, p, status)} /> {e.undecided && <HintTag text={UNDECIDED_RATE_TAG} hint={employmentReason(d, p, status)} />}
                  </td>
                </tr>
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
              <td colSpan={columns.length + 3} className={cx(TD, 'text-[13px] text-slate-500')}>
                이름을 넣고 Enter · 엑셀에서 복사한 여러 행은 여기에 Ctrl+V
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <ul className="list-disc pl-5 text-[13px] text-slate-500">
        <li>빈칸(·) = 그 연차 미참여 · 미정(? 입력) = 참여하지만 참여율 모름 · 0% = 불참</li>
        <li>방향키·Tab·Enter로 이동, Delete로 비우기, Esc로 입력 취소, 오른쪽 클릭(메뉴 키)으로 칸 메뉴</li>
        <li>연봉은 사람에 붙는 값이라 모든 과제에 반영 · '상세 ›'는 급여 이력이 여러 건이거나 항목별 입력이라 인력 상세에서 수정</li>
        <li>
          {HIDE_NOTE} · {GUESS_NOTE}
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

/** 과제 열 제목: 과제명 최대 두 줄, 그 아래 연차(해를 걸치거나 같은 과제의 연차 열이 여럿이면 기간까지 한 줄). 전체 이름은 마우스·포커스로 (D64) */
function HeadCell({ col, code, period }: { col: SheetCol; code?: string; period?: boolean }) {
  if (col.kind !== 'rate')
    return (
      <th scope="col" className={cx(TH, col.kind === 'annual' ? 'text-right' : 'text-left', col.kind === 'name' && cx(FIRST, 'z-20'))}>
        {col.label}
      </th>
    );
  const i = col.label.lastIndexOf(' ');
  const name = col.label.slice(0, i);
  const year = col.label.slice(i + 1);
  const hint = [name, ...(code ? [`과제번호 ${code}`] : []), `${year} ${fullRange(col)}`, ...(col.crosses ? ['연차가 해를 걸쳐 다른 해에도 같은 칸이 보임 · 고치면 함께 바뀜'] : [])].join('\n');
  return (
    <th scope="col" className={cx(TH, 'min-w-24 text-right align-bottom')}>
      <HintText hint={hint} className="ml-auto block max-w-38 text-right">
        <span className="line-clamp-2 wrap-anywhere break-keep">{name}</span>
        <span className="block whitespace-nowrap">
          <span className="font-semibold text-slate-800">{year}</span>
          {period && <span className="text-xs"> {fullRange(col)}</span>}
        </span>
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
            {COLUMN_LABEL[c]}
          </label>
        ))}
      </div>
    </details>
  );
}
