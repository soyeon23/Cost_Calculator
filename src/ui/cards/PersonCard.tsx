/** 사람별 카드: 접힌 한 줄(이름·직급·막대·합계%·인건비·상태) / 펼치면 과제 배정 행 */
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Assignment, Dataset, Issue, Person, Project } from '../../domain/types';
import type { ExcludedMonth } from '../../engine/cost';
import { annualTotal } from '../../engine/cost';
import type { CostReport } from '../../engine/report';
import { useApp } from '../../store';
import { MASK } from '../components/inputs';
import {
  defaultAssignment,
  insuranceRate,
  issueTitle,
  parseRate,
  projectSpan,
  setLatestBaseSalary,
  type GridRow,
} from '../calculator/model';
import { navStore } from '../nav';
import { cx, EXCLUDE_LABEL, fmtNum, newId } from '../util';
import { ExceedPopover } from './ExceedPopover';
import {
  bpToPct,
  excludedByAssignment,
  initials,
  personProjectTotal,
  projectColor,
  badgeInfo,
  countTitle,
  rateSummary,
  statusLabel,
  type RateSummary,
} from './model';

export interface PopoverRequest {
  personId: string;
  projectId: string;
  anchor: DOMRect;
}

export function PersonCard(props: {
  dataset: Dataset;
  report: CostReport;
  row: GridRow;
  expanded: boolean;
  onToggle: () => void;
  highlight: boolean;
  /** 과제 필터: 이 과제 행만 표시 */
  projectFilter?: string;
  showSalary: boolean;
  onPopover: (req: PopoverRequest) => void;
}) {
  const { dataset: d, report: r, row } = props;
  const p = row.person;
  const s = rateSummary(d, r, p.id);
  const over = statusLabel(s).over;
  // 배지와 카드 테두리는 같은 사유(오류 > 경고 > 참여율)를 가리킨다
  const badge = badgeInfo(d, r, p.id, s, row.issues);
  const level = badge.level;
  const exByAsg = excludedByAssignment(r);
  const onLeave = p.leaves.length > 0;
  const estimatedTitle = [
    p.hireDateEstimated ? '입사일 확인 필요 (기본값)' : '',
    p.salaryHistory.some((x) => x.estimated?.length) ? '4대보험·퇴직급여충당금 추정값' : '',
  ]
    .filter(Boolean)
    .join('\n');
  const countWarn = row.issues.some((i) => i.code === 'CONCURRENT_OVER' || i.code === 'PI_OVER');

  const header = (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={props.expanded}
      aria-label={`${p.name} 카드 ${props.expanded ? '접기' : '펼치기'}`}
      onClick={props.onToggle}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
          e.preventDefault();
          props.onToggle();
        }
      }}
      className={cx('flex cursor-pointer items-center gap-2.5 px-3', props.expanded ? 'h-12' : 'h-8')}
      title={row.issues.length > 0 ? issueTitle(row.issues) : undefined}
    >
      {/* 열 폭 고정: 이니셜 32 · 이름·직급 200 · 배지 104 → 막대 시작 위치가 모든 카드에서 같음 */}
      <span className="flex w-8 shrink-0 justify-center" aria-hidden>
        <span
          className={cx(
            'flex items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-800',
            props.expanded ? 'h-8 w-8 text-sm' : 'h-6 w-6 text-xs',
          )}
        >
          {initials(p.name)}
        </span>
      </span>
      <span className="flex w-[200px] min-w-0 shrink-0 items-baseline gap-1.5">
        <span className={cx('truncate font-semibold', props.expanded && 'text-base')}>{p.name || '(이름 없음)'}</span>
        <span className="truncate text-xs text-slate-500">{p.position}</span>
      </span>
      <span className="flex w-[104px] shrink-0 gap-1">
        {row.estimated && <Tag tone="orange" title={estimatedTitle}>추정</Tag>}
        {p.resignDate && <Tag title={`퇴사일 ${p.resignDate}`}>퇴사</Tag>}
        {onLeave && <Tag title={p.leaves.map((l) => `${l.type} ${l.start}~${l.end}`).join('\n')}>휴직</Tag>}
      </span>
      <RateBar d={d} s={s} over={over} thin={!props.expanded} />
      <span className="ml-auto flex shrink-0 items-center gap-2.5">
      <span className={cx('num w-14 shrink-0 text-right', over ? 'font-semibold text-red-700' : 'text-slate-700')} data-testid={`max-rate-${p.id}`}>
        {bpToPct(s.maxBp)}
      </span>
      <span className="num w-32 shrink-0 text-right font-semibold" data-testid={`person-total-${p.id}`}>
        {fmtNum(row.total.total)}원
      </span>
      <span
        className={cx('num w-[72px] shrink-0 rounded-full px-1.5 py-0.5 text-center text-[11px] whitespace-nowrap', countWarn ? 'bg-orange-100 text-orange-800' : 'bg-sage-100 text-slate-600')}
        title={countTitle(s)}
        data-testid={`count-${p.id}`}
      >
        산입 {s.maxProjects}/{s.projectLimit}
      </span>
      <span
        className={cx(
          'num w-52 shrink-0 truncate rounded-full px-2 py-0.5 text-center text-xs',
          level === 'error' ? 'bg-red-100 font-medium text-red-800' : level === 'warning' ? 'bg-orange-100 font-medium text-orange-800' : 'bg-sage-100 text-slate-700',
        )}
        title={badge.title}
        data-testid={`status-${p.id}`}
      >
        {badge.text}
      </span>
      <span className="w-3 shrink-0 text-xs text-slate-400" aria-hidden>
        {props.expanded ? '▴' : '▾'}
      </span>
      </span>
    </div>
  );

  return (
    <section
      id={`card-${p.id}`}
      data-testid={`card-${p.id}`}
      className={cx(
        'scroll-mt-24 rounded-xl border bg-white',
        level === 'error' ? 'border-red-400' : level === 'warning' ? 'border-orange-300' : 'border-sage-200',
        props.expanded && 'rounded-2xl shadow-sm',
        props.highlight && 'ring-2 ring-brand-500 ring-offset-1',
      )}
    >
      {header}
      {props.expanded && <CardBody {...props} s={s} over={over} exByAsg={exByAsg} />}
    </section>
  );
}

function Tag({ children, title, tone }: { children: ReactNode; title?: string; tone?: 'orange' }) {
  return (
    <span
      title={title}
      className={cx(
        'shrink-0 rounded px-1 text-[11px] leading-4',
        tone === 'orange' ? 'border border-orange-300 bg-orange-50 text-orange-800' : 'border border-slate-300 bg-sage-50 text-slate-600',
      )}
    >
      {children}
    </span>
  );
}

/** 참여율 막대: 최대 월의 구성을 과제 색으로, 외부 과제는 빗금. 전체 폭 = 상한, 초과면 전체 빨강 */
function RateBar({ d, s, over, thin }: { d: Dataset; s: RateSummary; over: boolean; thin: boolean }) {
  const scale = Math.max(s.limitBp, s.maxBp, 1);
  return (
    <span data-bar className={cx('flex min-w-16 max-w-[360px] flex-1 overflow-hidden rounded-full bg-sage-200', thin ? 'h-2' : 'h-2.5')} aria-hidden>
      {s.maxItems
        .filter((i) => i.rateBp > 0)
        .map((i, k) => (
          <span
            key={k}
            className={cx('h-full border-r border-white last:border-r-0', i.kind === 'external' && !over && 'hatch bg-slate-300')}
            style={{ width: `${(i.rateBp / scale) * 100}%`, ...(over ? { background: '#c62828' } : i.kind === 'project' ? { background: projectColor(d, i.id) } : {}) }}
          />
        ))}
    </span>
  );
}

function CardBody(props: Parameters<typeof PersonCard>[0] & { s: RateSummary; over: boolean; exByAsg: Map<string, ExcludedMonth[]> }) {
  const { dataset: d, report: r, row, s } = props;
  const p = row.person;
  const [pending, setPending] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [exceedAnchor, setExceedAnchor] = useState<DOMRect | null>(null);

  const projects = d.projects.filter((pj) => !props.projectFilter || pj.id === props.projectFilter);
  const assigned = projects.filter((pj) => row.cells.find((c) => c.projectId === pj.id)!.assignments.length > 0 || pending.includes(pj.id));
  const unassigned = d.projects.filter((pj) => row.cells.find((c) => c.projectId === pj.id)!.assignments.length === 0 && !pending.includes(pj.id) && projectSpan(pj));
  const externals = d.externalParticipations.filter((x) => x.personId === p.id);
  const latest = row.latest;
  const unit = latest ? Math.floor(annualTotal(latest.components) / 12) : undefined;
  const overMonths = s.overRanges.reduce((n, g) => n + g.months.length, 0);
  const limitPct = bpToPct(s.limitBp);

  return (
    <div className="space-y-2 px-4 pb-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          월 기준급여
          <button
            type="button"
            className="num rounded-full bg-sage-100 px-2.5 py-0.5 font-medium text-slate-800 hover:bg-sage-200"
            title="월 단가 = 계상 기준 연간총액 ÷ 12 (원 미만 절사 표시) · 눌러서 급여 상세"
            onClick={() => navStore.getState().openPanel({ kind: 'person', id: p.id, section: 'salary' })}
            data-testid={`unit-price-${p.id}`}
          >
            {unit === undefined ? '급여 미입력' : props.showSalary ? `${fmtNum(unit)}원` : MASK}
          </button>
          {latest && <span className="num text-slate-500">{latest.effectiveFrom}~ 적용</span>}
        </span>
        <span className="flex items-center gap-1.5">
          기본급(연)
          <BaseSalaryInput person={p} value={latest?.components.baseSalary} show={props.showSalary} />
        </span>
        <button type="button" className="text-brand-700 hover:underline" onClick={() => navStore.getState().openPanel({ kind: 'person', id: p.id })}>
          인력 상세 ›
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 text-xs">
        <span className={props.over ? 'font-medium text-red-700' : 'text-slate-600'}>
          {props.over
            ? `월 참여율 합계가 상한(${limitPct})을 넘은 달 ${overMonths}개월 · 최대 ${bpToPct(s.maxBp)}`
            : s.maxBp === 0
              ? '배정 없음'
              : `월 참여율 합계 최대 ${bpToPct(s.maxBp)}${s.varies ? ` (${s.maxRanges.map((x) => (x.start === x.end ? x.start : `${x.start}~${x.end}`)).slice(0, 2).join(', ')})` : ' (전 기간 같음)'} · 외부 과제 포함`}
          {props.over && (
            <button
              type="button"
              className="ml-2 rounded-full border border-red-300 bg-white px-2 py-0.5 text-red-700 hover:bg-red-50"
              onMouseDown={(e) => e.nativeEvent.stopPropagation()}
              onClick={(e) => setExceedAnchor(exceedAnchor ? null : e.currentTarget.getBoundingClientRect())}
            >
              초과 구간 보기
            </button>
          )}
        </span>
        <span className="num text-slate-600">
          소계 <span className="font-semibold text-slate-900" data-testid={`subtotal-${p.id}`}>{fmtNum(row.total.total)}원</span>
          <span className="ml-1 text-slate-500">(현금 {fmtNum(row.total.cash)} · 현물 {fmtNum(row.total.inKind)})</span>
        </span>
      </div>

      <div className="space-y-1.5">
        {assigned.map((pj) => {
          const cell = row.cells.find((c) => c.projectId === pj.id)!;
          return (
            <ProjectBlock
              key={pj.id}
              d={d}
              r={r}
              person={p}
              project={pj}
              assignments={cell.assignments}
              isDefault={cell.isDefault}
              issues={cell.issues}
              exByAsg={props.exByAsg}
              onPopover={(anchor) => props.onPopover({ personId: p.id, projectId: pj.id, anchor })}
              onCreated={() => setPending((x) => x.filter((id) => id !== pj.id))}
            />
          );
        })}
        {externals.length > 0 && !props.projectFilter && (
          <div className="rounded-xl bg-sage-50 px-3 py-1.5 text-xs text-slate-600">
            {externals.map((x) => (
              <div key={x.id} className="flex items-center gap-2">
                <span className="hatch inline-block h-2.5 w-2.5 rounded-full bg-slate-300" aria-hidden />
                <span className="font-medium">[외부] {x.title || '(과제명 없음)'}</span>
                <span>· {x.organization} · {x.role === 'PI' ? '책임' : '참여'}</span>
                <span className="num">{x.start}~{x.end}</span>
                <span className="num ml-auto font-medium">{x.rate}%</span>
                <span className="w-32 text-right text-slate-400">금액 계산 없음</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        {unassigned.length > 0 &&
          (adding ? (
            <span className="flex flex-wrap items-center gap-1.5 text-xs">
              {unassigned.map((pj) => (
                <button
                  key={pj.id}
                  type="button"
                  className="flex items-center gap-1 rounded-full border border-sage-300 bg-white px-2 py-0.5 hover:bg-brand-50"
                  onClick={() => {
                    setPending((x) => [...x, pj.id]);
                    setAdding(false);
                  }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: projectColor(d, pj.id) }} />
                  {pj.name}
                </button>
              ))}
              <button type="button" className="text-slate-500 hover:underline" onClick={() => setAdding(false)}>
                취소
              </button>
            </span>
          ) : (
            <button type="button" className="rounded-full bg-sage-100 px-3 py-1 text-xs text-slate-700 hover:bg-sage-200" onClick={() => setAdding(true)}>
              ⊕ 과제 배정 추가
            </button>
          ))}
      </div>

      {exceedAnchor && (
        <ExceedPopover
          dataset={d}
          report={r}
          person={p}
          anchor={exceedAnchor}
          onClose={() => setExceedAnchor(null)}
          onEditPeriod={(projectId, anchor) => {
            setExceedAnchor(null);
            props.onPopover({ personId: p.id, projectId, anchor });
          }}
        />
      )}
    </div>
  );
}

/** 과제 1개 블록: 배정이 여러 건이면 줄도 여러 개, 금액은 과제 단위(엔진 셀 합) */
function ProjectBlock(props: {
  d: Dataset;
  r: CostReport;
  person: Person;
  project: Project;
  assignments: Assignment[];
  isDefault: boolean;
  issues: Issue[];
  exByAsg: Map<string, ExcludedMonth[]>;
  onPopover: (anchor: DOMRect) => void;
  onCreated: () => void;
}) {
  const { person: p, project: pj } = props;
  const ref = useRef<HTMLDivElement>(null);
  const amount = personProjectTotal(props.r, p.id, pj.id);
  const level = props.issues.some((i) => i.level === 'error') ? 'error' : props.issues.some((i) => i.level === 'warning') ? 'warning' : undefined;
  const excluded = props.assignments.flatMap((a) => props.exByAsg.get(a.id) ?? []);
  const exCounts = new Map<string, number>();
  for (const e of excluded) exCounts.set(EXCLUDE_LABEL[e.reason], (exCounts.get(EXCLUDE_LABEL[e.reason]) ?? 0) + 1);
  const rows: (Assignment | undefined)[] = props.assignments.length > 0 ? props.assignments : [undefined];
  const openPopover = () => ref.current && props.onPopover(ref.current.getBoundingClientRect());

  return (
    <div
      ref={ref}
      id={`block-${p.id}-${pj.id}`}
      className={cx(
        'scroll-mt-24 rounded-xl px-3 py-1.5',
        level === 'error' ? 'bg-red-50 ring-1 ring-red-300' : level === 'warning' ? 'bg-orange-50 ring-1 ring-orange-300' : 'bg-sage-100',
      )}
      title={props.issues.length > 0 ? issueTitle(props.issues) : undefined}
    >
      {rows.map((a, k) => (
        <div key={a?.id ?? 'new'} className="flex h-9 items-center gap-3">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: projectColor(props.d, pj.id) }} aria-hidden />
          <span className="w-56 min-w-0 shrink-0">
            {k === 0 ? (
              <>
                <span className="block truncate font-semibold leading-tight">{pj.name || '(과제명 없음)'}</span>
                <span className="block truncate text-xs leading-tight text-slate-500">
                  {pj.code || '과제'} · {a ? (a.role === 'PI' ? '연구책임자' : '참여연구원') : '새 배정'}
                </span>
              </>
            ) : (
              <span className="block truncate pl-2 text-xs text-slate-500">
                {a!.role === 'PI' ? '연구책임자' : '참여연구원'} · {a!.start}~{a!.end}
              </span>
            )}
          </span>
          <span className="w-6 shrink-0">
            {(!props.isDefault || props.assignments.length > 1) && k === 0 && (
              <button
                type="button"
                aria-label={`${p.name} ${pj.name} 기간·역할·재원 (기본값 아님)`}
                title={props.assignments.map((x) => `${x.start}~${x.end} ${x.rate}% ${x.role === 'PI' ? '책임' : '참여'}${x.fundType ? ` ${x.fundType === 'cash' ? '현금' : '현물'}` : ''}`).join('\n') + '\n눌러서 수정'}
                className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white"
                onMouseDown={(e) => e.nativeEvent.stopPropagation()}
                onClick={openPopover}
              >
                <span className="h-2 w-2 rounded-full bg-brand-700" />
              </button>
            )}
          </span>
          <RateControl person={p} project={pj} assignment={a} isDefault={props.isDefault} onCreated={props.onCreated} />
          <span className="num ml-auto w-36 shrink-0 text-right font-semibold" data-testid={k === 0 ? `amount-${p.id}-${pj.id}` : undefined}>
            {k === 0 ? `${fmtNum(amount.total)}원` : ''}
          </span>
          <button
            type="button"
            aria-label={`${p.name} ${pj.name} 배정 상세`}
            title="기간·역할·재원 · 배정 여러 건"
            className="h-6 w-5 shrink-0 rounded text-slate-400 hover:bg-white hover:text-slate-700"
            onMouseDown={(e) => e.nativeEvent.stopPropagation()}
            onClick={openPopover}
          >
            {k === 0 ? '⋯' : ''}
          </button>
        </div>
      ))}
      {excluded.length > 0 && (
        <p className="pl-5 text-xs text-red-700">
          계상 제외 {excluded.length}개월 ({[...exCounts].map(([l, n]) => `${l} ${n}`).join(', ')})
        </p>
      )}
    </div>
  );
}

/** 슬라이더(1% 단위) + [−] 숫자(소수 둘째 자리) [+]. 새 배정은 0보다 큰 값을 넣을 때 기본값으로 생성 */
function RateControl(props: { person: Person; project: Project; assignment?: Assignment; isDefault: boolean; onCreated: () => void }) {
  const { person: p, project: pj, assignment: a } = props;
  const upsertAssignment = useApp((s) => s.upsertAssignment);
  const deleteAssignment = useApp((s) => s.deleteAssignment);
  const [text, setText] = useState<string | null>(null);
  const stored = a ? String(a.rate) : '';
  const shown = text ?? stored;
  const parsed = parseRate(shown);
  const current = a?.rate ?? 0;

  const setRate = (v: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(v * 100) / 100));
    if (a) {
      if (a.rate !== clamped) upsertAssignment({ ...a, rate: clamped });
    } else if (clamped > 0) {
      const created = defaultAssignment(newId('asg'), p.id, pj, clamped);
      if (created) {
        upsertAssignment(created);
        props.onCreated();
      }
    }
  };

  const commit = () => {
    if (text === null) return;
    const v = parseRate(text);
    setText(null);
    if (v !== null || !a) return;
    if (
      !props.isDefault &&
      !window.confirm(`${p.name} · ${pj.name}: 기간·역할·재원을 따로 정한 배정입니다.\n(${a.start}~${a.end}, ${a.rate}%)\n삭제할까요?`)
    )
      return;
    deleteAssignment(a.id);
  };

  return (
    <span className="flex shrink-0 items-center gap-2">
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        aria-label={`${p.name} ${pj.name} 참여율 슬라이더`}
        className="rate-slider w-40"
        value={Math.round(current)}
        onChange={(e) => {
          setText(null);
          setRate(Number(e.target.value));
        }}
      />
      <span className="flex h-8 items-center rounded-full border border-sage-300 bg-white">
        <button type="button" aria-label="1% 줄이기" className="h-8 w-7 rounded-l-full text-slate-600 hover:bg-sage-100" onClick={() => setRate(current - 1)}>
          −
        </button>
        <input
          inputMode="decimal"
          aria-label={`${p.name} ${pj.name} 참여율`}
          className={cx('num h-7 w-14 bg-transparent text-right font-semibold outline-none', parsed === undefined && 'text-red-700')}
          value={shown}
          placeholder="0"
          onChange={(e) => {
            setText(e.target.value);
            const v = parseRate(e.target.value);
            if (typeof v === 'number') setRate(v);
          }}
          onBlur={commit}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              setText(null);
              e.currentTarget.blur();
            }
          }}
        />
        <span className="pr-1 text-xs text-slate-500">%</span>
        <button type="button" aria-label="1% 늘리기" className="h-8 w-7 rounded-r-full text-slate-600 hover:bg-sage-100" onClick={() => setRate(current + 1)}>
          +
        </button>
      </span>
    </span>
  );
}

/** 기본급(연): 기본 ●●●, 누르면 표시·수정 (가장 최근 급여 이력의 기본급) */
function BaseSalaryInput({ person, value, show }: { person: Person; value: number | undefined; show: boolean }) {
  const presets = useApp((s) => s.dataset.presets);
  const upsertPerson = useApp((s) => s.upsertPerson);
  const [revealed, setRevealed] = useState(false);
  const [text, setText] = useState<string | null>(null);
  if (!show && !revealed) {
    return (
      <button
        type="button"
        aria-label={`${person.name} 기본급 표시`}
        className="rounded-full bg-sage-100 px-2.5 py-0.5 tracking-widest text-slate-500 hover:bg-sage-200"
        onClick={() => setRevealed(true)}
      >
        {value === undefined ? '미입력' : MASK}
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
  return (
    <input
      inputMode="numeric"
      aria-label={`${person.name} 기본급(연)`}
      className="num h-6 w-32 rounded-full border border-sage-300 bg-white px-2.5 text-right text-xs font-medium text-slate-800 outline-none focus:border-brand-500"
      value={text ?? (value === undefined ? '' : fmtNum(value))}
      placeholder="미입력"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        commit();
        if (!show) setRevealed(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setText(null);
      }}
    />
  );
}
