/**
 * 계산기: 행 = 인력, 열 = 과제, 칸 = 참여율.
 * 오른쪽 끝 = 최대 월 참여율(외부 포함)·인건비 합계, 맨 아래 = 과제별 합계·전체 총계.
 * 모든 금액·참여율 합계는 computeReport 값을 그대로 표시한다.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Person, Project } from '../../domain/types';
import type { CostSummary } from '../../engine/aggregate';
import { annualTotal } from '../../engine/cost';
import { useApp } from '../../store';
import { MASK } from '../components/inputs';
import { navStore, scrollToElement, useNav } from '../nav';
import { NEW_PROJECT, PROJECT_TYPE_LABEL } from '../panels/ProjectPanel';
import { cx, fmtNum, getReport, inputCls, newId } from '../util';
import { AssignmentPopover } from './AssignmentPopover';
import {
  buildGrid,
  createQuickPerson,
  defaultAssignment,
  insuranceRate,
  issueTitle,
  parseRate,
  projectSpan,
  setLatestBaseSalary,
  type GridCell,
  type GridRow,
} from './model';

const LEVEL_RING = { error: 'ring-2 ring-inset ring-red-500', warning: 'ring-2 ring-inset ring-orange-400' } as const;
const fmtRate = (bp: number) => `${bp / 100}%`;

export function CalculatorPage() {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);
  const highlight = useNav((s) => s.highlight);
  const [revealAll, setRevealAll] = useState(false);
  const [popover, setPopover] = useState<{ personId: string; projectId: string; anchor: DOMRect } | null>(null);

  // 검증 목록에서 이동해 오면 대상으로 스크롤, 잠시 뒤 강조 해제
  useEffect(() => {
    if (!highlight) return;
    const id =
      highlight.kind === 'cell'
        ? `cell-${highlight.personId}-${highlight.projectId}`
        : highlight.kind === 'row'
          ? `row-${highlight.personId}`
          : `chip-${highlight.projectId}`;
    scrollToElement(id);
    const t = setTimeout(() => navStore.setState({ highlight: undefined }), 4000);
    return () => clearTimeout(t);
  }, [highlight]);

  if (!result.ok) return <p className="text-red-700">계산 오류: {result.message}</p>;
  const grid = buildGrid(dataset, result.report);
  const openProject = (id: string) => navStore.getState().openPanel({ kind: 'project', id });
  const popPerson = popover && dataset.persons.find((p) => p.id === popover.personId);
  const popProject = popover && dataset.projects.find((p) => p.id === popover.projectId);
  const popCell = popover && grid.rows.find((r) => r.person.id === popover.personId)?.cells.find((c) => c.projectId === popover.projectId);
  const incomplete = !grid.isComplete && <span className="ml-1 text-xs font-medium text-red-700">미완성</span>;

  return (
    <div className="space-y-1.5">
      {/* 과제 칩 */}
      <div className="flex flex-wrap items-center gap-1.5" aria-label="과제">
        <span className="mr-1 text-xs text-slate-500">과제</span>
        {grid.columns.map((c) => {
          const span = projectSpan(c.project);
          const hl = highlight?.kind === 'project' && highlight.projectId === c.project.id;
          return (
            <button
              key={c.project.id}
              id={`chip-${c.project.id}`}
              type="button"
              onClick={() => openProject(c.project.id)}
              title={c.issues.length > 0 ? issueTitle(c.issues) : '눌러서 과제 정보 수정'}
              className={cx(
                'rounded-full border bg-white px-2.5 py-0.5 text-xs hover:bg-navy-50',
                c.level === 'warning' ? 'border-orange-400 text-orange-800' : c.level === 'error' ? 'border-red-500 text-red-800' : 'border-slate-300',
                hl && 'ring-2 ring-navy-500',
              )}
            >
              <span className="font-medium">{c.project.name || '(과제명 없음)'}</span>
              <span className="ml-1 text-slate-500 tabular-nums">{span ? `${span.start}~${span.end}` : '기간 없음'}</span>
              {c.project.projectType !== 'rnd' && <span className="ml-1 text-slate-500">· {PROJECT_TYPE_LABEL[c.project.projectType]}</span>}
              {!c.project.countsTowardLimit && <span className="ml-1 text-slate-500">· 미산입</span>}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => openProject(NEW_PROJECT)}
          className="rounded-full border border-dashed border-slate-400 px-2.5 py-0.5 text-xs text-slate-600 hover:bg-white"
        >
          + 과제
        </button>
      </div>

      {grid.columns.length === 0 && grid.rows.length === 0 && (
        <p className="rounded border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-600">
          시작: '+ 과제'로 과제 추가 → 표 맨 아래 줄에 이름·기본급 입력 → 칸에 참여율 입력 · 설정 탭에서 예시 데이터 불러오기 가능
        </p>
      )}

      <div className="overflow-x-auto rounded border border-slate-300 bg-white">
        <table className="w-full border-collapse text-sm" aria-label="참여율·인건비 계산표">
          <thead className="bg-slate-100 text-xs text-slate-600">
            <tr className="h-8">
              <th className="sticky left-0 z-10 w-28 min-w-28 bg-slate-100 px-2 text-left">이름</th>
              <th className="sticky left-28 z-10 w-16 min-w-16 bg-slate-100 px-1 text-left">직급</th>
              <th className="sticky left-44 z-10 w-28 min-w-28 border-r border-slate-300 bg-slate-100 px-2 text-right">
                <span className="flex items-center justify-end gap-1">
                  기본급(연)
                  <button
                    type="button"
                    className="rounded px-1 font-normal text-navy-600 hover:bg-white"
                    onClick={() => setRevealAll((v) => !v)}
                    title={revealAll ? '모든 기본급 숨기기' : '모든 기본급 표시'}
                  >
                    {revealAll ? '숨김' : '표시'}
                  </button>
                </span>
              </th>
              {grid.columns.map((c) => (
                <th key={c.project.id} className="max-w-32 min-w-24 border-r border-slate-200 px-1.5 text-center font-medium" title={c.project.name}>
                  <button type="button" className="block w-full truncate hover:underline" onClick={() => openProject(c.project.id)}>
                    {c.project.name || '(과제명 없음)'}
                  </button>
                </th>
              ))}
              <th className="sticky right-40 z-10 w-20 min-w-20 border-l border-slate-300 bg-slate-100 px-1.5 text-right" title="그 사람의 월 참여율 합계 중 최댓값 (외부 참여 과제 포함)">
                최대 월 참여율
              </th>
              <th className="sticky right-0 z-10 w-40 min-w-40 bg-slate-100 px-2 text-right">인건비 합계</th>
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((row) => (
              <PersonRow
                key={row.person.id}
                row={row}
                projects={grid.columns.map((c) => c.project)}
                revealAll={revealAll}
                highlightRow={highlight?.kind === 'row' && highlight.personId === row.person.id}
                highlightProject={highlight?.kind === 'cell' && highlight.personId === row.person.id ? highlight.projectId : undefined}
                onPopover={(projectId, anchor) => setPopover({ personId: row.person.id, projectId, anchor })}
              />
            ))}
            <QuickAddRow colSpan={grid.columns.length + 2} />
          </tbody>
          <tfoot className="border-t-2 border-slate-400 bg-slate-50">
            <tr>
              <th colSpan={3} className="sticky left-0 z-10 border-r border-slate-300 bg-slate-50 px-2 py-0.5 text-left align-top text-xs font-medium text-slate-600">
                과제 합계 (원)
                {incomplete}
                <div className="mt-0.5 font-normal text-slate-500">합계 / 현금 / 현물</div>
              </th>
              {grid.columns.map((c) => (
                <td
                  key={c.project.id}
                  className={cx('border-r border-slate-200 px-1.5 py-0.5 align-top', c.level && LEVEL_RING[c.level])}
                  title={c.issues.length > 0 ? issueTitle(c.issues) : undefined}
                  data-testid={`project-total-${c.project.id}`}
                >
                  <Summary s={c.total} />
                </td>
              ))}
              <td className="sticky right-40 z-10 border-l border-slate-300 bg-slate-50" />
              <td className="sticky right-0 z-10 bg-slate-50 px-2 py-0.5 align-top" data-testid="grand-total" title="전체 총계 (합계 / 현금 / 현물)">
                <Summary s={grid.total} strong label="총계" incomplete={!grid.isComplete} />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <ul className="flex flex-wrap gap-x-4 text-xs text-slate-500">
        <li>칸: 참여율(%) 입력 → 과제 전체 기간 · 참여 · 재원 자동으로 배정</li>
        <li>⋯: 기간·역할·재원 변경, 배정 여러 건 · • = 기본값이 아닌 칸</li>
        <li>빨강 = 오류(계상 제외 달 있음 등), 주황 = 경고 · 마우스를 올리면 사유</li>
        <li>금액: 셀(인원×연차×현금/현물)마다 1회 반올림한 값의 합</li>
      </ul>

      {popover && popPerson && popProject && popCell && (
        <AssignmentPopover
          key={`${popover.personId}-${popover.projectId}`}
          person={popPerson}
          project={popProject}
          assignments={popCell.assignments}
          issues={popCell.issues}
          anchor={popover.anchor}
          onClose={() => setPopover(null)}
        />
      )}
    </div>
  );
}

function Summary({ s, strong, label, incomplete }: { s: CostSummary; strong?: boolean; label?: string; incomplete?: boolean }) {
  return (
    <div className="text-right tabular-nums leading-tight">
      <div className="whitespace-nowrap">
        {label && <span className="mr-1 text-xs text-slate-600">{label}</span>}
        <span className={cx(strong ? 'font-bold' : 'font-semibold')} data-field="total">
          {fmtNum(s.total)}
        </span>
        {incomplete && <span className="ml-1 text-xs font-medium text-red-700">미완성</span>}
      </div>
      <div className="text-xs text-slate-600" data-field="cash">
        {fmtNum(s.cash)}
      </div>
      <div className="text-xs text-slate-600" data-field="inKind">
        {fmtNum(s.inKind)}
      </div>
    </div>
  );
}

function PersonRow(props: {
  row: GridRow;
  projects: Project[];
  revealAll: boolean;
  highlightRow: boolean;
  highlightProject?: string;
  onPopover: (projectId: string, anchor: DOMRect) => void;
}) {
  const { row } = props;
  const p = row.person;
  const rowIssues = row.issues;
  const estimatedWhat = [
    p.hireDateEstimated ? '입사일 확인 필요 (기본값)' : '',
    p.salaryHistory.some((s) => s.estimated?.length) ? '4대보험·퇴직급여충당금 추정값' : '',
  ].filter(Boolean);
  const bg = props.highlightRow ? 'bg-navy-50' : 'bg-white';

  return (
    <tr id={`row-${p.id}`} className={cx('h-[34px] border-t border-slate-200', props.highlightRow && 'bg-navy-50')} data-testid={`row-${p.id}`}>
      <td
        className={cx('sticky left-0 z-10 px-2', bg, row.level === 'error' ? 'border-l-4 border-l-red-500' : row.level === 'warning' ? 'border-l-4 border-l-orange-400' : 'border-l-4 border-l-transparent')}
        title={rowIssues.length > 0 ? issueTitle(rowIssues) : undefined}
      >
        <span className="flex items-center gap-1">
          <button
            type="button"
            className="truncate text-left font-medium text-navy-800 hover:underline"
            onClick={() => navStore.getState().openPanel({ kind: 'person', id: p.id })}
            title="눌러서 인력 상세 입력"
          >
            {p.name || '(이름 없음)'}
          </button>
          {row.estimated && (
            <span title={estimatedWhat.join('\n')} className="shrink-0 rounded border border-orange-300 px-0.5 text-[10px] leading-tight text-orange-700">
              추정
            </span>
          )}
          {p.resignDate && <span className="shrink-0 text-[10px] text-slate-500" title={`퇴사일 ${p.resignDate}`}>퇴사</span>}
        </span>
      </td>
      <td className={cx('sticky left-28 z-10 truncate px-1 text-xs text-slate-600', bg)}>{p.position}</td>
      <td className={cx('sticky left-44 z-10 border-r border-slate-300 px-1', bg)}>
        <SalaryCell person={p} row={row} revealAll={props.revealAll} />
      </td>
      {props.projects.map((project, k) => (
        <RateCell
          key={project.id}
          person={p}
          project={project}
          cell={row.cells[k]!}
          highlight={props.highlightProject === project.id}
          onPopover={(anchor) => props.onPopover(project.id, anchor)}
        />
      ))}
      <td
        className={cx(
          'sticky right-40 z-10 border-l border-slate-300 px-1.5 text-right tabular-nums',
          row.rateOver.length > 0 ? 'bg-red-50 font-semibold text-red-700' : bg,
        )}
        title={
          row.rateOver.length > 0
            ? issueTitle(row.rateOver)
            : row.maxRateMonth
              ? `최대: ${row.maxRateMonth} (외부 참여 과제 포함)`
              : undefined
        }
        data-testid={`max-rate-${p.id}`}
      >
        {row.maxRateBp === undefined ? <span className="text-slate-300">-</span> : fmtRate(row.maxRateBp)}
      </td>
      <td
        className={cx('sticky right-0 z-10 px-2 text-right tabular-nums', bg)}
        title={`현금 ${fmtNum(row.total.cash)} · 현물 ${fmtNum(row.total.inKind)}`}
        data-testid={`person-total-${p.id}`}
      >
        {fmtNum(row.total.total)}
      </td>
    </tr>
  );
}

/** 기본급(연): 기본 ●●●, 누르면 표시·수정. 표시 중일 때만 연간총액·적용 시작월 안내 */
function SalaryCell({ person, row, revealAll }: { person: Person; row: GridRow; revealAll: boolean }) {
  const presets = useApp((s) => s.dataset.presets);
  const upsertPerson = useApp((s) => s.upsertPerson);
  const [revealed, setRevealed] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const shown = revealed || revealAll;
  const latest = row.latest;
  const value = latest?.components.baseSalary;

  if (!shown) {
    return (
      <button
        type="button"
        className="w-full rounded px-1 text-right tracking-widest text-slate-500 hover:bg-slate-100"
        onClick={() => setRevealed(true)}
        title="눌러서 기본급 표시"
        aria-label={`${person.name} 기본급 표시`}
      >
        {latest ? MASK : <span className="tracking-normal text-red-700">미입력</span>}
      </button>
    );
  }

  const commit = () => {
    if (text === null) return;
    const digits = text.replace(/[^\d]/g, '');
    setText(null);
    if (digits === '') return;
    const v = Math.min(Number(digits), Number.MAX_SAFE_INTEGER);
    if (v !== value) upsertPerson(setLatestBaseSalary(person, v, insuranceRate({ presets })));
  };
  const title = latest
    ? `계상 기준 연간총액 ${fmtNum(annualTotal(latest.components))}원 (기본급 + 포함 항목)\n적용 시작월 ${latest.effectiveFrom}`
    : '급여 이력 없음 · 입력하면 입사월부터 적용';

  return (
    <input
      inputMode="numeric"
      aria-label={`${person.name} 기본급(연)`}
      title={title}
      className={cx(inputCls, 'w-full text-right tabular-nums')}
      value={text ?? (value === undefined ? '' : fmtNum(value))}
      placeholder="미입력"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        commit();
        if (!revealAll) setRevealed(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setText(null);
      }}
    />
  );
}

/** 참여율 칸: 숫자만 넣으면 기본값 배정. ⋯ = 상세(팝오버). • = 기본값이 아닌 칸 */
function RateCell(props: { person: Person; project: Project; cell: GridCell; highlight: boolean; onPopover: (anchor: DOMRect) => void }) {
  const { cell, person, project } = props;
  const upsertAssignment = useApp((s) => s.upsertAssignment);
  const deleteAssignment = useApp((s) => s.deleteAssignment);
  const [text, setText] = useState<string | null>(null);
  const single = cell.assignments.length === 1 ? cell.assignments[0] : undefined;
  const stored = single ? String(single.rate) : '';
  const shownText = text ?? stored;
  const parsed = parseRate(shownText);
  const span = projectSpan(project);
  const btnRef = useRef<HTMLButtonElement>(null);

  /** 입력 중 바로 반영 (유효한 숫자일 때만) */
  const live = (t: string) => {
    setText(t);
    const v = parseRate(t);
    if (typeof v !== 'number') return;
    if (single) {
      if (single.rate !== v) upsertAssignment({ ...single, rate: v });
    } else if (cell.assignments.length === 0) {
      const a = defaultAssignment(newId('asg'), person.id, project, v);
      if (a) upsertAssignment(a);
    }
  };

  /** 칸을 벗어날 때: 빈칸이면 삭제(기본값이 아니면 확인), 잘못된 값이면 원래 값으로 */
  const commit = () => {
    if (text === null) return;
    const v = parseRate(text);
    setText(null);
    if (v !== null || !single) return;
    if (
      !cell.isDefault &&
      !window.confirm(`${person.name} · ${project.name}: 기간·역할·재원을 따로 정한 배정입니다.\n(${single.start}~${single.end}, ${single.rate}%)\n삭제할까요?`)
    )
      return;
    deleteAssignment(single.id);
  };

  const title = [
    cell.issues.length > 0 ? issueTitle(cell.issues) : '',
    !cell.isDefault && cell.assignments.length > 0
      ? cell.assignments
          .map((a) => `${a.start}~${a.end} ${a.rate}% ${a.role === 'PI' ? '책임' : '참여'}${a.fundType ? ` ${a.fundType === 'cash' ? '현금' : '현물'}` : ''}`)
          .join('\n')
      : '',
    parsed === undefined ? '참여율: 0~100, 소수 둘째 자리까지' : '',
  ]
    .filter(Boolean)
    .join('\n');

  const openPopover = () => btnRef.current && props.onPopover(btnRef.current.closest('td')!.getBoundingClientRect());

  return (
    <td
      id={`cell-${person.id}-${project.id}`}
      className={cx(
        'border-r border-slate-200 px-1',
        cell.level && LEVEL_RING[cell.level],
        cell.level === 'error' && 'bg-red-50',
        cell.level === 'warning' && 'bg-orange-50',
        props.highlight && 'outline-2 -outline-offset-2 outline-navy-500',
      )}
      title={title || undefined}
    >
      <span className="flex items-center justify-center gap-0.5">
        {cell.assignments.length >= 2 ? (
          <button type="button" className="h-7 w-14 rounded border border-slate-300 text-xs text-navy-700 hover:bg-navy-50" onClick={openPopover}>
            {cell.assignments.length}건
          </button>
        ) : (
          <input
            inputMode="decimal"
            aria-label={`${person.name} ${project.name} 참여율`}
            disabled={!span}
            placeholder={span ? '' : '-'}
            className={cx(inputCls, 'w-14 text-right tabular-nums', parsed === undefined && 'border-red-500 text-red-700')}
            value={shownText}
            onChange={(e) => live(e.target.value)}
            onBlur={commit}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                setText(null);
                e.currentTarget.blur();
              }
            }}
          />
        )}
        <button
          ref={btnRef}
          type="button"
          disabled={!span}
          aria-label={`${person.name} ${project.name} 배정 상세`}
          title="기간·역할·재원 · 배정 여러 건"
          className="h-7 w-4 rounded text-xs leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
          onMouseDown={(e) => e.nativeEvent.stopPropagation()}
          onClick={openPopover}
        >
          ⋯
        </button>
        <span
          aria-label={cell.isDefault ? undefined : '기본값 아님'}
          className={cx('h-1.5 w-1.5 shrink-0 rounded-full', cell.isDefault ? 'bg-transparent' : 'bg-navy-600')}
        />
      </span>
    </td>
  );
}

function QuickAddRow({ colSpan }: { colSpan: number }) {
  const dataset = useApp((s) => s.dataset);
  const upsertPerson = useApp((s) => s.upsertPerson);
  const [name, setName] = useState('');
  const [position, setPosition] = useState('');
  const [base, setBase] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const baseValue = Number(base.replace(/[^\d]/g, '') || 0);
  const ok = name.trim() !== '' && baseValue > 0;

  const add = () => {
    if (!ok) return;
    upsertPerson(createQuickPerson(newId('person'), { name, position, baseSalary: baseValue }, dataset));
    setName('');
    setPosition('');
    setBase('');
    nameRef.current?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter') add();
  };

  return (
    <tr className="h-[34px] border-t border-dashed border-slate-300 bg-slate-50/60">
      <td className="sticky left-0 z-10 bg-slate-50 px-1">
        <input ref={nameRef} aria-label="새 인력 이름" placeholder="+ 이름" className={cx(inputCls, 'w-full')} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={onKey} />
      </td>
      <td className="sticky left-28 z-10 bg-slate-50 px-1">
        <input aria-label="새 인력 직급" placeholder="직급" className={cx(inputCls, 'w-full')} value={position} onChange={(e) => setPosition(e.target.value)} onKeyDown={onKey} />
      </td>
      <td className="sticky left-44 z-10 border-r border-slate-300 bg-slate-50 px-1">
        <input
          aria-label="새 인력 기본급(연)"
          inputMode="numeric"
          placeholder="기본급(연)"
          className={cx(inputCls, 'w-full text-right tabular-nums')}
          value={base === '' ? '' : fmtNum(baseValue)}
          onChange={(e) => setBase(e.target.value.replace(/[^\d]/g, ''))}
          onKeyDown={onKey}
        />
      </td>
      <td colSpan={colSpan} className="px-2 text-xs text-slate-500">
        <button type="button" disabled={!ok} onClick={add} className="mr-2 rounded bg-navy-700 px-2 py-0.5 text-white disabled:opacity-40">
          추가
        </button>
        이름·기본급만 넣으면 추가 · 입사일 기본값(가장 이른 과제 시작월), 4대보험·퇴직급여충당금은 추정 → 이름을 눌러 확인
      </td>
    </tr>
  );
}
