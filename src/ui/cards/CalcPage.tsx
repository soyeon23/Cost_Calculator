/**
 * 계산기: 두 질문에만 답한다 — 전체 기간 총 인건비는 얼마인가 / 확인이 필요한 사람은 누구인가.
 * 금액은 모두 엔진 값. 요약은 전체 기간, 목록의 인건비·잔여는 고른 연도·연차 기준(engine/yearView.ts, D55). 목록은 오류 → 경고 → 정상 순, 정상은 처음 1명만.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CostReport } from '../../engine/report';
import { appStore, emptyDataset, useApp } from '../../store';
import { isSampleView, isUnmodifiedSample } from '../sampleState';
import { AssignmentPopover } from '../calculator/AssignmentPopover';
import { buildGrid, thisMonth, type GridRow } from '../calculator/model';
import { navStore, scrollToElement, useNav } from '../nav';
import { cx, fmtNum, getReport, inputCls, todayDate } from '../util';
import { StartGuide } from './StartGuide';
import { SummaryCards } from './SummaryCards';
import { RevealAllButton } from '../components/Secret';
import { AddPersonDialog } from './AddPersonDialog';
import { EMPLOYMENT_ORDER, employmentCounts, inProject, matchesQuery, SORT_LABEL, sortItems, type SortableItem, type SortKey } from './listTools';
import { computeRemaining, remainingScope, scopeAmounts, scopeOptions } from '../../engine/yearView';
import { employmentOf, employmentReason, employmentText, statusScope, type Employment, type EmploymentStatus } from './employment';
import { fmtRange, hasNoSalary, isIdle, personStatus, rateSummary, reasonRank, summarize } from './model';
import { COLS, PersonRow, type PopoverRequest } from './PersonRow';

type Mode = 'all' | 'check';
/** 상태 거르기에 더하는 '연봉 미입력' (재직·참여 상태와 겹칠 수 있음, A4) */
const NO_SALARY_FILTER = '연봉 미입력';
const BASIS_TEXT = { rest: '이번 달부터 남은 달 기준', past: '지난 기간 전체 · 참고용', full: '기간 전체 기준' } as const;
interface Item extends SortableItem {
  row: GridRow;
  employment: Employment;
}

export function CalcPage() {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);
  const highlight = useNav((s) => s.highlight);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<EmploymentStatus | typeof NO_SALARY_FILTER | undefined>();
  const [projectFilter, setProjectFilterOnly] = useState('');
  /** 고른 연도·연차. 없으면 기본값(올해 · 현재 연차) */
  const [scopeKey, setScopeKey] = useState<string>();
  const setProjectFilter = (id: string) => {
    setProjectFilterOnly(id);
    setScopeKey(undefined);
  };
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
  // 기준 기간 (A5·A6, D55): 과제를 고르면 그 과제의 연차, 아니면 연도. 인건비·잔여·재직 상태가 모두 이 기준
  const scopes = useMemo(() => scopeOptions(dataset, projectFilter || undefined, todayDate()), [dataset, projectFilter]);
  const scope = scopes.options.find((o) => o.key === scopeKey) ?? scopes.options.find((o) => o.key === scopes.defaultKey);
  const stScope = useMemo(() => statusScope(scope, thisMonth()), [scope]);
  const items = useMemo<Item[]>(() => {
    if (!result.ok || !grid) return [];
    return grid.rows.map((row, index) => {
      const rate = rateSummary(dataset, result.report, row.person.id);
      const status = personStatus(dataset, result.report, row.person, rate);
      return {
        row,
        person: row.person,
        rate,
        status,
        idle: isIdle(dataset, row.person.id),
        employment: employmentOf(dataset, row.person, stScope),
        reasonRank: status.reasons[0] ? reasonRank(status.reasons[0].code) : 0,
        index,
      };
    });
  }, [dataset, result, grid, stScope]);
  const view = useMemo(() => {
    if (!result.ok || !scope) return undefined;
    const rest = remainingScope(scope, thisMonth());
    return { scope, rest, amounts: scopeAmounts(dataset, result.report, scope), remaining: computeRemaining(dataset, rest) };
  }, [dataset, result, scope]);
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
    .filter((x) => matchesQuery(dataset, x.person, x.status, employmentText(x.employment), q))
    .filter((x) => !statusFilter || (statusFilter === NO_SALARY_FILTER ? hasNoSalary(x.person) : x.employment.status === statusFilter))
    .filter((x) => !projectFilter || inProject(dataset, x.person.id, projectFilter))
    .filter((x) => filtering || showIdle || !x.idle || pinned.has(x.row.person.id) || participants.length === 0)
    .filter((x) => mode === 'all' || x.status.level);
  // 배정 없음(내부·외부 모두 없음)은 맨 아래. 문제 우선: 오류 → 경고 → 정상, 같은 수준은 가장 심각한 사유 순 → 등록 순
  const sorted = sortItems(pool, sortKey, (id) => view?.amounts.byPerson.get(id)?.total ?? 0);
  const normals = sorted.filter((x) => !x.status.level && !x.idle);
  const collapseNormals = !filtering && sortKey === 'problem' && !showAllNormal && normals.length > 1;
  const counts = employmentCounts(items.map((x) => x.employment.status));
  const noSalaryCount = items.filter((x) => hasNoSalary(x.person)).length;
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
      {isSampleView(dataset) && (
        <p role="note" data-testid="sample-banner" className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2 text-[13px] text-brand-900">
          <span aria-hidden>ⓘ</span>
          <span>예시 데이터를 보고 있습니다 (가상 인력·과제)</span>
          <button
            type="button"
            className="ml-auto rounded-full border border-brand-600 bg-white px-3 py-0.5 font-semibold text-brand-800 hover:bg-brand-100"
            onClick={() => {
              if (!isUnmodifiedSample(dataset) && !window.confirm('예시 데이터에서 고친 내용이 있습니다.\n모두 지우고 처음 화면으로 돌아갈까요? (되돌릴 수 없음)')) return;
              appStore.getState().replaceDataset(emptyDataset());
            }}
          >
            예시 지우고 시작하기
          </button>
        </p>
      )}
      <SummaryCards
        d={dataset}
        r={r}
        sum={sum}
        today={todayDate()}
        hasAssignments={dataset.assignments.length > 0}
        projectFilter={projectFilter}
        onCheck={showCheck}
        onProject={(id) => {
          setProjectFilter(projectFilter === id ? '' : id);
          listRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
        }}
      />

      {(dataset.projects.length === 0 || dataset.persons.length === 0 || dataset.assignments.length === 0) && <StartGuide d={dataset} />}
      {dataset.projects.length > 0 && dataset.persons.length > 0 && (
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
            {scope && (
              <label className="flex items-center gap-1 text-[13px] text-slate-600">
                {projectFilter ? '연차' : '연도'}
                <select
                  aria-label="인건비 기준 기간"
                  title={projectFilter ? '이 과제의 연차 기준으로 인건비와 잔여를 표시' : '과제마다 1차년도가 다른 해라서 전체는 연도 기준 · 과제를 고르면 그 과제의 연차 기준'}
                  className={cx(inputCls, 'h-9 max-w-60')}
                  value={scope.key}
                  onChange={(e) => setScopeKey(e.target.value)}
                >
                  {scopes.options.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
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
          <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-1 text-[13px] text-slate-600" role="group" aria-label={`상태별 인원 (${stScope.label} 기준)`} data-testid="status-counts">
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
            {noSalaryCount > 0 && (
              <span className="flex items-center">
                <span aria-hidden className="text-slate-300">
                  |
                </span>
                <button
                  type="button"
                  aria-pressed={statusFilter === NO_SALARY_FILTER}
                  title="연봉이 비어 있어 금액을 계산하지 않는 인원 (다른 상태와 겹침)"
                  className={cx('rounded px-1.5 py-0.5', statusFilter === NO_SALARY_FILTER ? 'bg-brand-100 font-semibold text-brand-800' : 'text-orange-700 hover:bg-sage-100')}
                  onClick={() => setStatusFilter(statusFilter === NO_SALARY_FILTER ? undefined : NO_SALARY_FILTER)}
                >
                  연봉 미입력 {noSalaryCount}
                </button>
              </span>
            )}
            <span className="ml-2 text-slate-500" data-testid="status-basis">
              {stScope.label} 기준{!stScope.thisMonth && ` (${fmtRange(stScope)} 중 한 달이라도 해당)`} · 누르면 그 상태만
            </span>
          </div>
          <RevealAllButton className="shrink-0" />
          </div>

          <div className="overflow-hidden rounded-2xl border border-sage-200 bg-white">
            <div className={cx(COLS, 'border-b border-sage-200 bg-sage-50 px-5 py-2.5 text-[13px] text-slate-600')} role="row">
              <span>이름</span>
              <span title={`세로선 = 상한 ${participants[0] ? participants[0].rate.limitBp / 100 : 100}%, 넘으면 빨강`}>월 최대 참여율 (전체 기간)</span>
              <span className="text-right">%</span>
              <span className="text-right">인건비{scope && ` · ${scope.short}`}</span>
              <span className="text-right">잔여{scope && ` · ${scope.short}`}</span>
              <span>상태</span>
            </div>
            {view && (
              <p className="border-b border-sage-200 px-5 py-1.5 text-[13px] text-slate-600" data-testid="scope-note">
                잔여 = 상한 − 모든 과제 참여율(외부 포함), 금액 = 월 단가 × 잔여 · {BASIS_TEXT[view.rest.basis]} ({fmtRange(view.rest)})
                {view.amounts.partialProjects.length > 0 &&
                  ` · 참고: 연차가 해를 걸치는 과제는 ${view.scope.short} 달만 다시 계산 (${view.amounts.partialProjects.map((id) => dataset.projects.find((p) => p.id === id)?.name || '(과제명 없음)').join(', ')})`}
              </p>
            )}
            {shown.map((x) => (
              <PersonRow
                key={x.row.person.id}
                dataset={dataset}
                report={r}
                row={x.row}
                rate={x.rate}
                status={x.status}
                employment={x.employment}
                employmentHint={employmentReason(dataset, x.person, stScope)}
                view={view}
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
