/**
 * 계산기: 두 질문에만 답한다 — 전체 기간 총 인건비는 얼마인가 / 확인이 필요한 사람은 누구인가.
 * 금액은 모두 전체 기간 엔진 값(computeReport). 목록은 오류 → 경고 → 정상 순, 정상은 처음 1명만.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CostReport } from '../../engine/report';
import { useApp } from '../../store';
import { AssignmentPopover } from '../calculator/AssignmentPopover';
import { buildGrid, thisMonth, type GridRow } from '../calculator/model';
import { navStore, scrollToElement, useNav } from '../nav';
import { NEW_PROJECT } from '../panels/ProjectPanel';
import { loadSample } from '../pages/SettingsPage';
import { cx, fmtNum, getReport, inputCls } from '../util';
import { AddPersonDialog } from './AddPersonDialog';
import { EMPLOYMENT_ORDER, employmentCounts, inProject, matchesQuery, SORT_LABEL, sortItems, type SortableItem, type SortKey } from './listTools';
import { employmentStatus, isIdle, personStatus, rateSummary, reasonRank, summarize, type EmploymentStatus } from './model';
import { COLS, PersonRow, type PopoverRequest } from './PersonRow';

type Mode = 'all' | 'check';
interface Item extends SortableItem {
  row: GridRow;
  employment: EmploymentStatus;
}

export function CalcPage() {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);
  const highlight = useNav((s) => s.highlight);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<EmploymentStatus | undefined>();
  const [projectFilter, setProjectFilter] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('problem');
  const [mode, setMode] = useState<Mode>('all');
  const [showIdle, setShowIdle] = useState(false);
  const [showAllNormal, setShowAllNormal] = useState(false);
  const [overrides, setOverrides] = useState<Map<string, boolean>>(new Map());
  // 방금 추가했거나 이동해 온 인원은 정상·배정 없음이어도 계속 표시
  const [pinned, setPinned] = useState<Set<string>>(new Set());
  const [popover, setPopover] = useState<PopoverRequest | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!highlight || highlight.kind === 'project') return;
    const personId = highlight.personId;
    setOverrides((m) => new Map(m).set(personId, true));
    setPinned((x) => new Set(x).add(personId));
    setMode('all');
    scrollToElement(highlight.kind === 'cell' ? `block-${personId}-${highlight.projectId}` : `row-${personId}`);
    const t = setTimeout(() => navStore.setState({ highlight: undefined }), 4000);
    return () => clearTimeout(t);
  }, [highlight]);

  const grid = useMemo(() => (result.ok ? buildGrid(dataset, result.report) : undefined), [dataset, result]);
  const items = useMemo<Item[]>(() => {
    if (!result.ok || !grid) return [];
    const ym = thisMonth();
    return grid.rows.map((row, index) => {
      const rate = rateSummary(dataset, result.report, row.person.id);
      const status = personStatus(dataset, result.report, row.person, rate);
      return {
        row,
        person: row.person,
        rate,
        status,
        idle: isIdle(dataset, row.person.id),
        employment: employmentStatus(dataset, row.person, ym),
        reasonRank: status.reasons[0] ? reasonRank(status.reasons[0].code) : 0,
        index,
      };
    });
  }, [dataset, result, grid]);
  if (!result.ok || !grid) return <p className="text-red-700">계산 오류: {result.ok ? '' : result.message}</p>;
  const r = result.report;
  const sum = summarize(dataset, r);

  const participants = items.filter((x) => !x.idle);
  const problems = participants.filter((x) => x.status.level);
  const idleCount = items.length - participants.length;
  const q = query.trim();
  // 검색·상태·과제로 거르는 중에는 배정 없음·정상도 모두 보여준다
  const filtering = q !== '' || statusFilter !== undefined || projectFilter !== '';
  const pool = items
    .filter((x) => matchesQuery(dataset, x.person, x.status, x.employment, q))
    .filter((x) => !statusFilter || x.employment === statusFilter)
    .filter((x) => !projectFilter || inProject(dataset, x.person.id, projectFilter))
    .filter((x) => filtering || showIdle || !x.idle || pinned.has(x.row.person.id) || participants.length === 0)
    .filter((x) => mode === 'all' || x.status.level);
  // 배정 없음(내부·외부 모두 없음)은 맨 아래. 문제 우선: 오류 → 경고 → 정상, 같은 수준은 가장 심각한 사유 순 → 등록 순
  const sorted = sortItems(pool, sortKey, result.report);
  const normals = sorted.filter((x) => !x.status.level && !x.idle);
  const collapseNormals = !filtering && sortKey === 'problem' && !showAllNormal && normals.length > 1;
  const counts = employmentCounts(items.map((x) => x.employment));
  const visibleNormal = new Set(normals.filter((x, i) => i === 0 || pinned.has(x.row.person.id)).map((x) => x.row.person.id));
  const shown = sorted.filter((x) => x.status.level || x.idle || !collapseNormals || visibleNormal.has(x.row.person.id));
  const hiddenNormals = normals.length - normals.filter((x) => visibleNormal.has(x.row.person.id)).length;
  const firstProblem = sorted.find((x) => x.status.level)?.row.person.id;
  const isExpanded = (id: string) => overrides.get(id) ?? id === firstProblem;
  const toggle = (id: string) => setOverrides((m) => new Map(m).set(id, !isExpanded(id)));

  const popPerson = popover && dataset.persons.find((p) => p.id === popover.personId);
  const popProject = popover && dataset.projects.find((p) => p.id === popover.projectId);
  const popCell = popover && grid.rows.find((x) => x.person.id === popover.personId)?.cells.find((c) => c.projectId === popover.projectId);

  const showCheck = () => {
    setMode('check');
    listRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  };

  return (
    <div className="mx-auto max-w-[1200px] space-y-4">
      <SummaryCards r={r} sum={sum} hasAssignments={dataset.assignments.length > 0} onCheck={showCheck} />
      {sum.rateOnlyPersons > 0 && (
        <p role="note" data-testid="rate-only-note" className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-[13px] text-orange-900">
          <span className="font-semibold">급여 미입력: 참여율 점검 전용</span> · {sum.rateOnlyPersons}명은 급여가 없어 인건비 0원 · 참여율·과제 수 규정 점검은 그대로 · 이
          인원의 '급여 없음' 오류는 목록에서 제외 (상세 결과·엑셀에는 오류로 남음) · 급여는 인력 상세에서 입력
        </p>
      )}

      {dataset.projects.length === 0 ? (
        <Empty
          title="먼저 과제를 추가하세요"
          action={
            <button type="button" className={primaryBtn} onClick={() => navStore.getState().openPanel({ kind: 'project', id: NEW_PROJECT })}>
              + 과제
            </button>
          }
          extra={
            <button type="button" className="text-[13px] text-slate-500 underline underline-offset-2 hover:text-brand-700" onClick={loadSample}>
              예시 데이터로 둘러보기
            </button>
          }
        />
      ) : dataset.persons.length === 0 ? (
        <Empty
          title="연구원을 추가하고 과제별 참여율을 입력하세요"
          action={
            <button type="button" className={primaryBtn} onClick={() => navStore.getState().setAddPerson(true)}>
              + 연구원
            </button>
          }
        />
      ) : (
        <>
          <div ref={listRef} className="flex scroll-mt-20 flex-wrap items-center gap-3">
            <label className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" aria-hidden>
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="11" cy="11" r="6" />
                  <path d="m20 20-4.5-4.5" strokeLinecap="round" />
                </svg>
              </span>
              <input
                type="search"
                aria-label="이름·직급·과제로 찾기"
                placeholder="이름·직급·과제로 찾기"
                title="이름 · 직급 · 과제명 · 과제번호 · 역할 · 재원 · 상태. 띄어 쓰면 모두 맞는 사람"
                className={cx(inputCls, 'h-9 w-64 rounded-full pl-9')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="flex rounded-full border border-sage-200 bg-white p-1 text-[13px]" role="group" aria-label="목록 범위">
              {(
                [
                  ['check', `확인 필요 ${problems.length}`],
                  ['all', `전체 ${participants.length}`],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  className={cx('rounded-full px-3.5 py-1', mode === m ? 'bg-brand-100 font-semibold text-brand-800' : 'text-slate-600 hover:bg-sage-100')}
                  onClick={() => setMode(m)}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1 text-[13px] text-slate-600">
              과제
              <select aria-label="과제로 거르기" className={cx(inputCls, 'h-9 max-w-56')} value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
                <option value="">전체</option>
                {dataset.projects.map((pj) => (
                  <option key={pj.id} value={pj.id}>
                    {pj.name || pj.code || '(과제명 없음)'}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1 text-[13px] text-slate-600">
              정렬
              <select aria-label="정렬" className={cx(inputCls, 'h-9')} value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)}>
                {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
                  <option key={k} value={k}>
                    {SORT_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <span className="ml-auto text-[13px] text-slate-500" data-testid="list-note">
              {idleCount > 0 && (
                <>
                  <button type="button" className="hover:text-brand-700 hover:underline" onClick={() => setShowIdle((x) => !x)}>
                    {showIdle ? `배정 없음 ${idleCount}명 표시 중 (숨기기)` : `배정 없음 ${idleCount}명은 숨김`}
                  </button>
                  {' · '}
                </>
              )}
              {sortKey === 'problem' ? '문제가 있는 사람이 맨 위' : `${SORT_LABEL[sortKey]} · 배정 없음은 맨 아래`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-1 text-[13px] text-slate-600" role="group" aria-label="상태별 인원 (이번 달 기준)" data-testid="status-counts">
            <button
              type="button"
              aria-pressed={statusFilter === undefined}
              className={cx('rounded px-1.5 py-0.5', statusFilter === undefined ? 'font-semibold text-brand-800' : 'hover:bg-sage-100')}
              onClick={() => setStatusFilter(undefined)}
            >
              전체 {counts.total}명
            </button>
            {EMPLOYMENT_ORDER.map((s) => (
              <span key={s} className="flex items-center">
                <span aria-hidden className="text-slate-300">
                  ·
                </span>
                <button
                  type="button"
                  aria-pressed={statusFilter === s}
                  disabled={counts[s] === 0}
                  className={cx('rounded px-1.5 py-0.5 disabled:text-slate-400', statusFilter === s ? 'bg-brand-100 font-semibold text-brand-800' : 'hover:bg-sage-100')}
                  onClick={() => setStatusFilter(statusFilter === s ? undefined : s)}
                >
                  {s} {counts[s]}
                </button>
              </span>
            ))}
            <span className="ml-2 text-slate-500">이번 달 기준 · 누르면 그 상태만</span>
          </div>

          <div className="overflow-hidden rounded-2xl border border-sage-200 bg-white">
            <div className={cx(COLS, 'border-b border-sage-200 bg-sage-50 px-5 py-2.5 text-[13px] text-slate-600')} role="row">
              <span>이름</span>
              <span>월 최대 참여율 (세로선 = 상한 {participants[0] ? participants[0].rate.limitBp / 100 : 100}%, 넘으면 빨강)</span>
              <span className="text-right">%</span>
              <span className="text-right">인건비</span>
              <span>상태</span>
            </div>
            {shown.map((x) => (
              <PersonRow
                key={x.row.person.id}
                dataset={dataset}
                report={r}
                row={x.row}
                rate={x.rate}
                status={x.status}
                expanded={isExpanded(x.row.person.id)}
                onToggle={() => toggle(x.row.person.id)}
                highlight={highlight !== undefined && highlight.kind !== 'project' && highlight.personId === x.row.person.id}
                onPopover={setPopover}
              />
            ))}
            {collapseNormals && hiddenNormals > 0 && mode === 'all' && (
              <button
                type="button"
                className="block w-full border-t border-sage-200 py-2.5 text-center text-[13px] font-medium text-brand-700 hover:bg-sage-50"
                onClick={() => setShowAllNormal(true)}
              >
                정상 {hiddenNormals}명 더 보기
              </button>
            )}
            {showAllNormal && normals.length > 1 && !q && mode === 'all' && (
              <button
                type="button"
                className="block w-full border-t border-sage-200 py-2 text-center text-[13px] text-slate-500 hover:bg-sage-50"
                onClick={() => setShowAllNormal(false)}
              >
                정상 인원 접기
              </button>
            )}
            {shown.length === 0 && (
              <p className="px-5 py-6 text-center text-[13px] text-slate-500">
                {mode === 'check' ? '확인이 필요한 사람이 없음' : q ? `'${q}' 검색 결과 없음` : '표시할 인원 없음'}
              </p>
            )}
          </div>
        </>
      )}

      {popover && popPerson && popProject && popCell && (
        <AssignmentPopover
          key={`${popover.personId}-${popover.projectId}-${popover.initialRate ?? ''}-${popover.overRanges ? 'over' : ''}`}
          person={popPerson}
          project={popProject}
          company={dataset.company}
          initialRate={popover.initialRate}
          overRanges={popover.overRanges}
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

const primaryBtn = 'rounded-full bg-brand-700 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-800';
const card = 'rounded-2xl border bg-white p-5 text-left';

function SummaryCards(props: { r: CostReport; sum: ReturnType<typeof summarize>; hasAssignments: boolean; onCheck: () => void }) {
  const { r, sum } = props;
  const check = sum.errorPersons + sum.warningPersons;
  const top = sum.projects.slice(0, 2);
  const rest = sum.projects.slice(2);
  const toTable = () => navStore.getState().showDetail('table');
  const errorPeople = sum.errorPersons;

  return (
    <div className="grid gap-4 md:grid-cols-3">
      <section className={cx(card, 'border-sage-200')} aria-label="전체 기간 총 인건비">
        <p className="text-[13px] text-slate-600">전체 기간 총 인건비</p>
        <p className="num mt-2 text-[2rem] leading-tight font-bold text-brand-800" data-testid="total">
          {fmtNum(r.total.total)}원
        </p>
        <p className="num mt-1 text-[13px] text-slate-600">
          <span data-testid="cash-inkind">
            현금 {fmtNum(r.total.cash)} · 현물 {fmtNum(r.total.inKind)}
          </span>
          {' · '}
          {!r.isComplete && errorPeople === 0 && sum.rateOnlyPersons > 0 && sum.projectErrors === 0 ? (
            // 엔진 오류가 모두 급여 미입력 인원의 '급여 없음'뿐: 확정이 아니라 참여율 점검 전용
            <span className="font-medium text-orange-700" data-testid="completeness">
              참여율 점검 전용
            </span>
          ) : !r.isComplete ? (
            <span className="font-medium text-red-700" data-testid="completeness">
              미완성 · 오류 {errorPeople > 0 ? `${errorPeople}명` : `${r.errorCount}건`}
            </span>
          ) : props.hasAssignments ? (
            <span className="font-medium text-brand-700" data-testid="completeness">
              확정
            </span>
          ) : (
            <span className="text-slate-500" data-testid="completeness">
              입력 전
            </span>
          )}
        </p>
      </section>

      <section
        role="button"
        tabIndex={0}
        aria-label={`확인 필요 ${check}명`}
        onClick={props.onCheck}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), props.onCheck())}
        className={cx(card, 'cursor-pointer', check > 0 ? 'border-red-300 hover:bg-red-50/40' : 'border-sage-200 hover:bg-sage-50')}
      >
        <p className={cx('text-[13px]', check > 0 ? 'text-red-700' : 'text-slate-600')}>확인 필요</p>
        <p className={cx('num mt-2 text-[2rem] leading-tight font-bold', check > 0 ? 'text-red-700' : 'text-slate-700')} data-testid="check-count">
          {check}명
        </p>
        <p className="mt-1 text-[13px] text-slate-600" data-testid="check-detail">
          오류 {sum.errorPersons}명 · 경고 {sum.warningPersons}명
          {sum.projectWarnings > 0 && (
            <>
              {' · '}
              <button
                type="button"
                className="text-orange-700 underline-offset-2 hover:underline"
                onClick={(e) => {
                  e.stopPropagation();
                  navStore.getState().showDetail('issues', { issueLevel: 'warning' });
                }}
              >
                과제 경고 {sum.projectWarnings}건
              </button>
            </>
          )}
        </p>
      </section>

      <section
        role="button"
        tabIndex={0}
        aria-label="과제별 인건비 (상세 결과 › 계상표)"
        onClick={toTable}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && (e.preventDefault(), toTable())}
        className={cx(card, 'cursor-pointer border-sage-200 hover:bg-sage-50')}
      >
        <p className="text-[13px] text-slate-600">과제별 인건비</p>
        {sum.projects.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500" data-testid="project-summary">
            과제 없음
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5 text-sm" data-testid="project-summary">
            {top.map((p) => (
              <li key={p.projectId} className="flex items-baseline justify-between gap-3">
                <button
                  type="button"
                  className="min-w-0 truncate text-left hover:text-brand-700 hover:underline"
                  title={`${p.name} · 눌러서 과제 정보`}
                  onClick={(e) => {
                    e.stopPropagation();
                    navStore.getState().openPanel({ kind: 'project', id: p.projectId });
                  }}
                >
                  {p.name}
                </button>
                <span className="num shrink-0" data-testid={`project-total-${p.projectId}`}>
                  {fmtNum(p.total)}
                </span>
              </li>
            ))}
            {rest.length > 0 && (
              <li className="flex items-baseline justify-between gap-3 text-slate-600">
                <span>그 외 {rest.length}개 과제</span>
                <span className="num shrink-0" data-testid="project-rest">
                  {fmtNum(rest.reduce((s, p) => s + p.total, 0))}
                </span>
              </li>
            )}
          </ul>
        )}
      </section>
    </div>
  );
}

function Empty(props: { title: string; action: ReactNode; extra?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-sage-300 bg-white px-6 py-14 text-center" data-testid="empty">
      <p className="text-base font-semibold text-slate-800">{props.title}</p>
      {props.action}
      {props.extra}
    </div>
  );
}
