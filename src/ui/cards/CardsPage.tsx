/**
 * 계산기(카드형): 왼쪽 = 과제 필터·검색 + 사람별 카드, 오른쪽 = 고정 요약 패널.
 * 금액은 모두 전체 기간 엔진 값. 카드 막대·배지는 월 최대 참여율 기준.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../store';
import { AssignmentPopover } from '../calculator/AssignmentPopover';
import { buildGrid, createQuickPerson, projectSpan } from '../calculator/model';
import { navStore, scrollToElement, useNav } from '../nav';
import { NEW_PROJECT } from '../panels/ProjectPanel';
import { cx, getReport, inputCls, newId } from '../util';
import { isIdle, projectColor } from './model';
import { PersonCard, type PopoverRequest } from './PersonCard';
import { SummaryPanel } from './SummaryPanel';

export function CardsPage() {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);
  const highlight = useNav((s) => s.highlight);
  const [filter, setFilter] = useState<string | undefined>();
  const [query, setQuery] = useState('');
  const [overrides, setOverrides] = useState<Map<string, boolean>>(new Map());
  const [allMode, setAllMode] = useState<boolean | undefined>();
  const [showSalary, setShowSalary] = useState(false);
  const [hideIdle, setHideIdle] = useState(true);
  // 방금 추가했거나 이동해 온 인원은 비참여여도 계속 표시 (연구원 추가 직후 사라지지 않게)
  const [pinned, setPinned] = useState<Set<string>>(new Set());
  const [popover, setPopover] = useState<PopoverRequest | null>(null);

  // 검증 목록·연구원 추가에서 이동해 오면 그 카드를 펼치고 스크롤, 잠시 뒤 강조 해제
  useEffect(() => {
    if (!highlight) return;
    if (highlight.kind === 'project') scrollToElement(`chip-${highlight.projectId}`);
    else {
      const personId = highlight.personId;
      setOverrides((m) => new Map(m).set(personId, true));
      setPinned((x) => new Set(x).add(personId));
      if (highlight.kind === 'cell') {
        setFilter(undefined);
        scrollToElement(`block-${personId}-${highlight.projectId}`);
      } else scrollToElement(`card-${personId}`);
    }
    const t = setTimeout(() => navStore.setState({ highlight: undefined }), 4000);
    return () => clearTimeout(t);
  }, [highlight]);

  const grid = useMemo(() => (result.ok ? buildGrid(dataset, result.report) : undefined), [dataset, result]);
  if (!result.ok || !grid) return <p className="text-red-700">계산 오류: {result.ok ? '' : result.message}</p>;
  const r = result.report;

  const q = query.trim();
  const matched = grid.rows.filter(
    (row) =>
      (!q || row.person.name.includes(q)) &&
      (!filter || row.cells.find((c) => c.projectId === filter)!.assignments.length > 0),
  );
  const idle = (id: string) => isIdle(dataset, id) && !pinned.has(id);
  const hiddenCount = hideIdle ? matched.filter((row) => idle(row.person.id)).length : 0;
  // 숨기기를 끄면 비참여 인원은 맨 아래
  const rows = hideIdle
    ? matched.filter((row) => !idle(row.person.id))
    : [...matched.filter((row) => !idle(row.person.id)), ...matched.filter((row) => idle(row.person.id))];
  const isExpanded = (personId: string, level: string | undefined) =>
    overrides.get(personId) ?? allMode ?? (level === 'error' || level === 'warning');
  const setAll = (open: boolean) => {
    setAllMode(open);
    setOverrides(new Map());
  };

  const popPerson = popover && dataset.persons.find((p) => p.id === popover.personId);
  const popProject = popover && dataset.projects.find((p) => p.id === popover.projectId);
  const popCell = popover && grid.rows.find((x) => x.person.id === popover.personId)?.cells.find((c) => c.projectId === popover.projectId);

  return (
    <div className="grid items-start gap-4 min-[1400px]:grid-cols-[minmax(0,1fr)_23rem]">
      <div className="min-w-0 space-y-0.5">
        <div className="mb-1.5 space-y-1.5 rounded-2xl border border-sage-200 bg-white px-4 py-2 shadow-sm">
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 text-xs text-slate-500">진행 과제 필터</span>
            {/* 칩이 많으면 가로 스크롤, '+ 과제'는 줄 끝에 고정 */}
            <div data-chips className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:thin]" aria-label="진행 과제 필터">
              <Chip active={!filter} onClick={() => setFilter(undefined)}>
                전체 과제 ({dataset.projects.length})
              </Chip>
              {dataset.projects.map((p) => {
                const span = projectSpan(p);
                return (
                  <Chip
                    key={p.id}
                    id={`chip-${p.id}`}
                    active={filter === p.id}
                    highlight={highlight?.kind === 'project' && highlight.projectId === p.id}
                    onClick={() => setFilter(filter === p.id ? undefined : p.id)}
                    title={`${p.name || '(과제명 없음)'}\n기간 ${span ? `${span.start}~${span.end}` : '없음'}\n한 번 더 누르면 필터 해제`}
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: projectColor(dataset, p.id) }} />
                    <span className="truncate">{p.name || '(과제명 없음)'}</span>
                  </Chip>
                );
              })}
            </div>
            <button
              type="button"
              className="shrink-0 rounded-full border border-dashed border-sage-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-sage-50"
              onClick={() => navStore.getState().openPanel({ kind: 'project', id: NEW_PROJECT })}
            >
              + 과제
            </button>
            {filter && (
              <button type="button" className="shrink-0 text-xs text-brand-700 hover:underline" onClick={() => navStore.getState().openPanel({ kind: 'project', id: filter })}>
                과제 정보 ›
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="search"
              aria-label="이름 검색"
              placeholder="이름 검색"
              className={cx(inputCls, 'w-44 rounded-full px-3')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="button" className="rounded-full bg-sage-100 px-3 py-1 hover:bg-sage-200" onClick={() => setAll(true)}>
              모두 펼치기
            </button>
            <button type="button" className="rounded-full bg-sage-100 px-3 py-1 hover:bg-sage-200" onClick={() => setAll(false)}>
              모두 접기
            </button>
            <label className="flex items-center gap-1.5 text-slate-600">
              <input type="checkbox" checked={showSalary} onChange={(e) => setShowSalary(e.target.checked)} />
              급여 표시
            </label>
            <label className="flex items-center gap-1.5 text-slate-600" title="내부 배정도 외부 참여 과제도 없는 인원">
              <input type="checkbox" checked={hideIdle} onChange={(e) => setHideIdle(e.target.checked)} />
              참여 없는 인원 숨기기
            </label>
            <span className="num ml-auto text-slate-500" data-testid="shown-count">
              표시 {rows.length}명 / 전체 {grid.rows.length}명{hiddenCount > 0 ? ` · 비참여 ${hiddenCount}명 숨김` : ''}
            </span>
          </div>
        </div>

        {grid.rows.length === 0 && (
          <p className="rounded-2xl border border-dashed border-sage-300 bg-white p-6 text-center text-sm text-slate-600">
            시작: '+ 과제'로 과제 추가 → 오른쪽 위 '연구원 추가' → 카드에서 참여율 입력 · 설정 탭에서 예시 데이터 불러오기 가능
          </p>
        )}

        {rows.map((row) => (
          <PersonCard
            key={row.person.id}
            dataset={dataset}
            report={r}
            row={row}
            expanded={isExpanded(row.person.id, row.level)}
            onToggle={() => setOverrides((m) => new Map(m).set(row.person.id, !isExpanded(row.person.id, row.level)))}
            highlight={highlight !== undefined && highlight.kind !== 'project' && highlight.personId === row.person.id}
            projectFilter={filter}
            showSalary={showSalary}
            onPopover={setPopover}
          />
        ))}
      </div>

      <div className="min-[1400px]:sticky min-[1400px]:top-[76px] min-[1400px]:max-h-[calc(100vh-88px)] min-[1400px]:overflow-y-auto min-[1400px]:rounded-2xl">
        <SummaryPanel dataset={dataset} report={r} />
      </div>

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
      <AddPersonDialog />
    </div>
  );
}

function Chip(props: { children: React.ReactNode; active: boolean; onClick: () => void; id?: string; title?: string; highlight?: boolean }) {
  return (
    <button
      type="button"
      id={props.id}
      title={props.title}
      aria-pressed={props.active}
      onClick={props.onClick}
      className={cx(
        'flex max-w-[220px] shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs whitespace-nowrap',
        props.active ? 'bg-brand-700 font-medium text-white' : 'bg-sage-100 text-slate-700 hover:bg-sage-200',
        props.highlight && 'ring-2 ring-brand-500',
      )}
    >
      {props.children}
    </button>
  );
}

/** 상단 '연구원 추가': 이름 + 기본급(연)만으로 추가 (입사일 기본값·4대보험·퇴직급여충당금 추정) */
function AddPersonDialog() {
  const open = useNav((s) => s.addPersonOpen);
  const dataset = useApp((s) => s.dataset);
  const upsertPerson = useApp((s) => s.upsertPerson);
  const [name, setName] = useState('');
  const [position, setPosition] = useState('');
  const [base, setBase] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const baseValue = Number(base || 0);
  const ok = name.trim() !== '' && baseValue > 0;

  useEffect(() => {
    if (open) nameRef.current?.focus();
  }, [open]);
  if (!open) return null;

  const close = () => {
    setName('');
    setPosition('');
    setBase('');
    navStore.getState().setAddPerson(false);
  };
  const add = () => {
    if (!ok) return;
    const p = createQuickPerson(newId('person'), { name, position, baseSalary: baseValue }, dataset);
    upsertPerson(p);
    close();
    navStore.getState().focus({ kind: 'row', personId: p.id });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 pt-24" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form
        role="dialog"
        aria-label="연구원 추가"
        className="w-[26rem] space-y-3 rounded-2xl bg-white p-5 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
        onKeyDown={(e) => e.key === 'Escape' && close()}
      >
        <h2 className="text-lg font-bold">연구원 추가</h2>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-0.5 text-xs text-slate-600">
            이름
            <input ref={nameRef} aria-label="새 연구원 이름" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="flex flex-col gap-0.5 text-xs text-slate-600">
            직급 (선택)
            <input aria-label="새 연구원 직급" className={inputCls} value={position} onChange={(e) => setPosition(e.target.value)} />
          </label>
          <label className="col-span-2 flex flex-col gap-0.5 text-xs text-slate-600">
            기본급(연, 원)
            <input
              aria-label="새 연구원 기본급(연)"
              inputMode="numeric"
              className={cx(inputCls, 'num text-right')}
              value={base === '' ? '' : baseValue.toLocaleString('ko-KR')}
              onChange={(e) => setBase(e.target.value.replace(/[^\d]/g, ''))}
            />
          </label>
        </div>
        <ul className="list-disc pl-4 text-xs text-slate-500">
          <li>입사일: 가장 이른 과제 시작월 1일 (확인 필요 표시)</li>
          <li>4대보험 기관부담분·퇴직급여충당금: 추정값 (카드의 '인력 상세'에서 확인)</li>
        </ul>
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded-full px-4 py-1.5 text-sm text-slate-600 hover:bg-sage-100" onClick={close}>
            취소
          </button>
          <button type="submit" disabled={!ok} className="rounded-full bg-brand-700 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
            추가
          </button>
        </div>
      </form>
    </div>
  );
}
