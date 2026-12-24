/** 목록 한 줄: 이름(직급) | 월 최대 참여율 막대 | % | 인건비 | 상태. 누르면 고칠 방법 + 과제 행 */
import { useState, type KeyboardEvent } from 'react';
import type { Assignment, Dataset, Person, Project } from '../../domain/types';
import { estimateNotice } from '../../engine/estimate';
import type { CostReport } from '../../engine/report';
import { yearCells, yearLines } from '../../engine/yearRates';
import { yearAmounts, type Remaining, type RemainingScope, type Scope, type ScopeAmounts, type YearAmount } from '../../engine/yearView';
import { useApp } from '../../store';
import { issueTitle, parseRate, thisMonth, type GridRow } from '../calculator/model';
import { cutsForRanges, overlapsRanges } from '../calculator/split';
import { assignmentTags, personTags } from '../calculator/tags';
import { HintTag, HintText } from '../components/HintTag';
import { MASK, Secret } from '../components/Secret';
import { TagChip, TagList } from '../components/Tag';
import { navStore, type AssignRequest } from '../nav';
import { rateLabel } from '../sheet/model';
import { cx, fmtNum, RATE_TONE_FILL, RATE_TONE_TEXT, rateTone } from '../util';
import { UNDECIDED_RATE_TAG, type Employment } from './employment';
import { barGeometry, bpToPct, excludedByAssignment, fmtRange, hasNoSalary, isUnassigned, limitHint, remainingText, unitPriceText, type PersonStatus, type RateSummary } from './model';

/** 표 머리글과 행이 같은 열 폭을 쓴다 */
export const COLS = 'grid grid-cols-[minmax(130px,180px)_minmax(110px,1fr)_56px_136px_144px_minmax(180px,270px)] items-center gap-x-4';

/** 고른 연도·연차 기준 값 (engine/yearView.ts) */
export interface PeriodView {
  scope: Scope;
  rest: RemainingScope;
  amounts: ScopeAmounts;
  remaining: Map<string, Remaining>;
}

const DOT = { error: 'bg-red-600', warning: 'bg-orange-500', none: 'bg-slate-400' };
const TEXT = { error: 'text-red-700', warning: 'text-orange-700', none: 'text-slate-500' };

export function PersonRow(props: {
  dataset: Dataset;
  report: CostReport;
  row: GridRow;
  rate: RateSummary;
  status: PersonStatus;
  /** 화면 '기준' 기간의 재직·참여 상태 */
  employment: Employment;
  /** 상태 이유 (이름표에 마우스·포커스) */
  employmentHint: string;
  /** 과제 기간이 하나도 없으면 없음 */
  view: PeriodView | undefined;
  expanded: boolean;
  onToggle: () => void;
  highlight: boolean;
}) {
  const { row, rate: s, status } = props;
  const p = row.person;
  const tone = status.level ?? 'none';
  const bar = barGeometry(s.maxBp, s.limitBp);
  // '참여 중'은 이름표 없음. 참여율이 미정이면 [참여율 미정]
  const employmentTag = props.employment.status !== '참여 중' ? props.employment.status : props.employment.undecided ? UNDECIDED_RATE_TAG : undefined;
  const amount = props.view?.amounts.byPerson.get(p.id)?.total ?? 0;
  const unassigned = isUnassigned(props.dataset, p.id);

  return (
    <div
      id={`row-${p.id}`}
      data-testid={`row-${p.id}`}
      className={cx('scroll-mt-24 border-t border-sage-200 first:border-t-0', props.expanded && 'bg-sage-50/60', props.highlight && 'ring-2 ring-inset ring-brand-500')}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={props.expanded}
        aria-label={`${p.name} ${props.expanded ? '접기' : '펼치기'}`}
        onClick={props.onToggle}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
            e.preventDefault();
            props.onToggle();
          }
        }}
        className={cx(COLS, 'min-h-11 cursor-pointer px-5 py-1.5 hover:bg-sage-50')}
      >
        <span className="flex min-w-0 items-baseline gap-1.5">
          {/* 자리가 모자라면 직급부터 줄임 */}
          <span className="truncate font-semibold">{p.name || '(이름 없음)'}</span>
          <span className="shrink-[99] truncate text-[13px] text-slate-500">{p.position}</span>
          {employmentTag && <HintTag text={employmentTag} hint={props.employmentHint} testId={`employment-${p.id}`} />}
        </span>
        <span
          className="relative block h-2.5 overflow-hidden rounded-full bg-slate-200"
          data-testid={`bar-${p.id}`}
          title={`월 최대 참여율 ${bpToPct(s.maxBp)} · 상한 ${bpToPct(s.limitBp)}`}
          aria-hidden
        >
          <span className={cx('absolute inset-y-0 left-0 rounded-full', RATE_TONE_FILL[rateTone(s.maxBp, s.limitBp)])} style={{ width: `${bar.fillPct}%` }} data-fill />
          {/* 상한 위치 세로선: 빨간 막대 위에서는 흰색 2px */}
          <span className={cx('absolute inset-y-0 w-0.5', bar.over ? 'bg-white' : 'bg-slate-400')} style={{ left: `calc(${bar.tickPct}% - 1px)` }} data-tick />
        </span>
        <span className={cx('num text-right', bar.over && 'font-semibold', RATE_TONE_TEXT[rateTone(s.maxBp, s.limitBp)])} data-testid={`max-rate-${p.id}`}>
          {bpToPct(s.maxBp)}
        </span>
        <span className="num text-right font-semibold" data-testid={`person-total-${p.id}`}>
          {hasNoSalary(p) && amount === 0 ? <NoAmount muted={unassigned} /> : <Secret kind="amount" text={fmtNum(amount)} label={`${p.name} 인건비`} />}
        </span>
        <span className="text-right leading-tight" data-testid={`remaining-${p.id}`}>
          <RemainingCell name={p.name} value={props.view?.remaining.get(p.id)} muted={unassigned} />
        </span>
        <span className={cx('flex min-w-0 items-center gap-2 text-[13px]', TEXT[tone])} title={status.title} data-testid={`status-${p.id}`}>
          <span className={cx('h-2 w-2 shrink-0 rounded-full', DOT[tone])} aria-hidden />
          <span className="truncate">{status.text}</span>
        </span>
      </div>
      {props.expanded && <Expanded {...props} />}
    </div>
  );
}

/** 잔여 참여율 + 추가 가능 금액 (A6). 달마다 다르면 범위와 바뀌는 시점, 금액은 월별 합 */
const RemainingCell = ({ name, value: v, muted }: { name: string; value: Remaining | undefined; muted: boolean }) =>
  !v || v.months === 0 ? (
    <NoMonths />
  ) : (
    <>
      <span className="block">
        <RemainingRate value={v} tagless />
      </span>
      <span className="block text-[13px]">
        <RemainingAmount name={name} value={v} muted={muted} />
      </span>
      <LimitTag value={v} />
    </>
  );

const NoMonths = () => (
  <span className="text-[13px] text-slate-400" title="이 기간에 재직하는 달이 없음(휴직 포함)">
    -
  </span>
);

export const LimitTag = ({ value: v }: { value: Remaining }) => (v.limit ? <HintTag text="3책5공 상한" hint={limitHint(v.limit)} tone="warning" /> : null);

const remainingNotes = (v: Remaining) =>
  [
    `재직 ${v.months}개월`,
    ...(v.varies ? ['금액은 월별 합'] : []),
    ...(v.undecided ? ['참여율 미정 배정은 0%로 보고 계산'] : []),
    ...(v.someNoSalary ? ['연봉이 없는 달은 금액에서 제외'] : []),
  ].join('\n');

/** 잔여율('23%' 또는 '0~50%' + '7월부터 50%', D64) + [3책5공 상한]. 계산기 목록·인원·참여율 표·사람별 배정 창이 함께 씀 */
export function RemainingRate({ value: v, tagless }: { value: Remaining | undefined; tagless?: boolean }) {
  if (!v || v.months === 0) return <NoMonths />;
  const t = remainingText(v);
  const cls = cx('num font-semibold whitespace-nowrap', v.limit && 'text-slate-400');
  return (
    <>
      {t.since ? (
        <HintText hint={`${t.months}\n${remainingNotes(v)}`} label={t.label} className="text-right whitespace-nowrap">
          <span className={cx(cls, 'block')}>{t.range}</span>
          <span className="block text-[13px] text-slate-500">{t.since}</span>
        </HintText>
      ) : (
        <span title={remainingNotes(v)} className={cls}>
          {t.range}
        </span>
      )}
      {!tagless && v.limit && (
        <span className="block">
          <LimitTag value={v} />
        </span>
      )}
    </>
  );
}

/** 추가 가능 금액 + '미정 포함'. muted: 배정이 없는 사람의 '연봉 미입력'은 회색 참고 */
export function RemainingAmount({ name, value: v, muted }: { name: string; value: Remaining | undefined; muted?: boolean }) {
  if (!v || v.months === 0) return <NoMonths />;
  return (
    <span title={remainingNotes(v)}>
      <span className={cx('num block', v.limit ? 'text-slate-400' : 'text-slate-600')}>{v.amount === undefined ? <NoAmount muted={muted} /> : <Secret kind="amount" text={fmtNum(v.amount)} label={`${name} 추가 가능 금액`} />}</span>
      {v.undecided && <span className="block text-[13px] text-slate-500">미정 포함</span>}
    </span>
  );
}

const YEAR_STATE: Record<Exclude<YearAmount['state'], 'amount'>, string> = { none: '배정 없음', undecided: '미정', absent: '불참', noSalary: '연봉 미입력' };
/** 연차별 금액 또는 상태. label은 눈 버튼 이름(사람·과제) */
export const YearAmountText = ({ y, label }: { y: YearAmount; label: string }) =>
  y.state === 'amount' ? <Secret kind="amount" text={fmtNum(y.amount)} label={`${label} ${y.year}차 금액`} /> : <>{YEAR_STATE[y.state]}</>;

/** 연봉이 없어 금액을 계산하지 않음 (0원과 구분) */
export const NoAmount = ({ muted }: { muted?: boolean }) => (
  <span className={cx('text-[13px] font-normal', muted ? 'text-slate-500' : 'text-orange-700')} title={muted ? '참고: 과제 배정이 없어 계산할 금액이 없음' : '연봉이 비어 있어 금액을 계산하지 않음'}>
    연봉 미입력
  </span>
);

function Expanded(props: Parameters<typeof PersonRow>[0]) {
  const { dataset: d, report: r, row, status } = props;
  const p = row.person;
  const openAssign = (req: Omit<AssignRequest, 'personId'> = {}) => navStore.getState().openAssign({ personId: p.id, ...req });
  const exByAsg = excludedByAssignment(r);
  const assigned = d.projects.filter((pj) => row.cells.find((c) => c.projectId === pj.id)!.assignments.length > 0);
  // 초과 기간만 나누기(C5): 초과 구간 앞뒤로 나눌 수 있는 연차 칸이 있을 때만
  const overRanges = props.rate.overRanges.map(({ start, end }) => ({ start, end }));
  const splittable =
    overRanges.length > 0 &&
    assigned.some((pj) =>
      yearCells(d, p.id, pj.id).some((c) => c.kind !== 'none' && yearLines(d, p.id, pj.id, c.year).some((l) => overlapsRanges(l, overRanges) && cutsForRanges(l, overRanges).length > 0)),
    );
  const externals = d.externalParticipations.filter((x) => x.personId === p.id);
  const first = status.reasons[0];
  const unitPrice = unitPriceText(p, thisMonth());
  const notice = estimateNotice(p);

  return (
    <div className={cx(COLS, 'px-5 pb-3')}>
      <div className="col-span-5 col-start-2 space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-[13px]">
          <p className={first ? (first.level === 'error' ? 'text-red-700' : 'text-orange-700') : 'text-slate-500'} data-testid={`hint-${p.id}`}>
            {first ? first.hint : hasNoSalary(p) && assigned.length === 0 ? '과제 배정이 없어 계산할 금액이 없음 · 연봉 미입력(참고)' : '오류·경고 없음'}
          </p>
          <span className="flex shrink-0 gap-3">
            {d.projects.length > 0 && (
              <button type="button" className="text-brand-700 hover:underline" title="모든 과제의 연차별 참여율을 한 창에서 입력" onClick={() => openAssign()}>
                + 과제 배정
              </button>
            )}
            <button type="button" className="text-brand-700 hover:underline" onClick={() => navStore.getState().openPanel({ kind: 'person', id: p.id })}>
              인력 상세 ›
            </button>
          </span>
        </div>
        {(unitPrice || notice) && (
          <p className="text-[13px] text-slate-600">
            {unitPrice && (
              <span className="tabular-nums" data-testid={`unit-price-${p.id}`}>
                <Secret text={unitPrice} maskedText={unitPriceText(p, thisMonth(), MASK)} label={`${p.name} 월 단가·연봉`} />
              </span>
            )}
            {notice && (
              <button
                type="button"
                className="ml-2 text-orange-800 hover:underline"
                data-testid={`estimate-notice-${p.id}`}
                onClick={() => navStore.getState().openPanel({ kind: 'person', id: p.id, section: 'salary' })}
              >
                {notice}
              </button>
            )}
          </p>
        )}
        <TagList tags={personTags(p)} label={`${p.name} 퇴사·휴직`} onClick={() => navStore.getState().openPanel({ kind: 'person', id: p.id })} />
        {splittable && (
          <button
            type="button"
            className="rounded-md border border-red-300 bg-white px-2 py-0.5 text-[13px] text-red-700 hover:bg-red-50"
            title="초과한 기간 앞뒤로 나눈 배정 창을 엶 · 참여율은 직접 정하고 적용"
            onClick={() => openAssign({ overRanges })}
          >
            초과 기간만 나누기
          </button>
        )}
        {status.reasons.length > 1 && (
          <ul className="space-y-0.5 text-[13px] text-slate-600">
            {status.reasons.slice(1).map((x) => (
              <li key={x.code}>
                <span className={x.level === 'error' ? 'text-red-700' : 'text-orange-700'}>{x.level === 'error' ? '오류' : '경고'}</span> · {x.hint}
              </li>
            ))}
          </ul>
        )}
        {(assigned.length > 0 || externals.length > 0) && (
          <div className="divide-y divide-sage-200 rounded-xl border border-sage-200 bg-white px-4">
            {assigned.map((pj) => {
              const cell = row.cells.find((c) => c.projectId === pj.id)!;
              return (
                <ProjectLine
                  key={pj.id}
                  d={d}
                  r={r}
                  view={props.view}
                  person={p}
                  project={pj}
                  assignments={cell.assignments}
                  issues={cell.issues}
                  excludedMonths={cell.assignments.reduce((n, a) => n + (exByAsg.get(a.id)?.length ?? 0), 0)}
                  onOpen={(year) => openAssign({ projectId: pj.id, ...(year !== undefined ? { year } : {}) })}
                />
              );
            })}
            {externals.map((x) => (
              <div key={x.id} className="grid grid-cols-[minmax(0,1fr)_auto_128px] items-center gap-4 py-2 text-[13px] text-slate-600">
                <span className="truncate">
                  외부 참여 과제 · {x.title || '(과제명 없음)'} <span className="text-slate-500">· {x.organization} · {fmtRange(x)}</span>
                </span>
                <span className="num w-[132px] text-center">{x.rate}%</span>
                <span className="text-right text-slate-500">금액 계산 없음</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** 과제 1개: 배정이 여러 건이면 줄도 여러 개. 금액은 과제 단위(엔진 셀 합) */
function ProjectLine(props: {
  d: Dataset;
  r: CostReport;
  view: PeriodView | undefined;
  person: Person;
  project: Project;
  assignments: Assignment[];
  issues: GridRow['issues'];
  excludedMonths: number;
  /** 사람별 배정 창을 그 과제(·연차)에서 엶 */
  onOpen: (year?: number) => void;
}) {
  const { person: p, project: pj } = props;
  // 행의 인건비와 같은 기준. 과제를 골라 보는 중이면 다른 과제는 합계에 없으므로 '-'
  const outside = props.view?.scope.projectId !== undefined && props.view.scope.projectId !== pj.id;
  const amount = props.view?.amounts.byPair.get(`${p.id}|${pj.id}`) ?? 0;
  const years = yearAmounts(props.d, props.r, p.id, pj.id);
  const rows = props.assignments;
  const cells = yearCells(props.d, p.id, pj.id);
  /** 배정이 걸친 연차 */
  const yearsOf = (a: Assignment) => cells.filter((c) => c.assignments.some((x) => x.id === a.id)).map((c) => c.year);
  const level = props.issues.some((i) => i.level === 'error') ? 'error' : props.issues.some((i) => i.level === 'warning') ? 'warning' : undefined;

  return (
    <div id={`block-${p.id}-${pj.id}`} className="scroll-mt-24 py-1" title={props.issues.length ? issueTitle(props.issues) : undefined}>
      {rows.map((a, k) => {
        // 기본값 = 과제 전체 기간 · 참여연구원 · 현물. 다른 항목만 이름표로 (단계 C)
        const tags = assignmentTags(a, pj);
        const span = yearsOf(a);
        const open = () => props.onOpen(span.length > 1 ? span[0] : undefined); // 연차가 여럿이면 연차 칸으로
        return (
          <div key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto_128px] items-center gap-4 py-1">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className={cx('truncate', k > 0 && 'text-[13px] text-slate-500')}>{k === 0 ? pj.name || '(과제명 없음)' : a.autoYear !== undefined ? `${a.autoYear}차` : `기간 ${k + 1}`}</span>
              {k === 0 && a.autoYear !== undefined && rows.length > 1 && <span className="shrink-0 text-[13px] text-slate-500">{a.autoYear}차</span>}
              {tags.length > 0 && (
                <span className="flex shrink-0 flex-wrap gap-1" aria-label={`${p.name} ${pj.name} 기본값과 다른 항목`}>
                  {tags.map((t) => (
                    <TagChip key={t.label} tag={t} onClick={open} />
                  ))}
                </span>
              )}
              <button
                type="button"
                className="shrink-0 text-[13px] text-slate-500 hover:text-brand-700 hover:underline"
                title="연차별 참여율·역할·재원 수정, 기간 나누기"
                aria-label={`${p.name} ${pj.name} 배정 설정`}
                onClick={open}
              >
                설정
              </button>
              {k === 0 && props.excludedMonths > 0 && (
                <span className={cx('shrink-0 text-[13px]', level === 'error' ? 'text-red-700' : 'text-orange-700')}>계상 제외 {props.excludedMonths}개월</span>
              )}
            </span>
            {span.length > 1 ? (
              <button
                type="button"
                aria-label={`${p.name} ${pj.name} 참여율 ${rateLabel(a.rate)} · 연차 ${span.length}개에 같은 참여율, 눌러서 연차별로 수정`}
                title={`${span[0]}차~${span.at(-1)}차에 같은 참여율 · 눌러서 연차별로 수정`}
                className="num h-8 w-[132px] text-center font-semibold text-slate-800 underline decoration-dotted underline-offset-4 hover:text-brand-700"
                onClick={open}
              >
                {rateLabel(a.rate)}
              </button>
            ) : (
              <RateControl person={p} project={pj} assignment={a} />
            )}
            <span className="num text-right" data-testid={k === 0 ? `amount-${p.id}-${pj.id}` : undefined} title={k === 0 && outside ? '고른 과제가 아니라 위 인건비에 넣지 않음' : undefined}>
              {k > 0 ? '' : outside ? '-' : hasNoSalary(p) && amount === 0 ? <NoAmount /> : <Secret kind="amount" text={fmtNum(amount)} label={`${p.name} ${pj.name} 금액`} />}
            </span>
          </div>
        );
      })}
      {years.length > 1 && (
        <p className="flex flex-wrap gap-x-3 pb-1 text-[13px] text-slate-600 tabular-nums" data-testid={`years-${p.id}-${pj.id}`}>
          {years.map((y) => (
            <span key={y.year} title={`${y.start}~${y.end}`}>
              <span className="text-slate-500">{y.year}차</span> <YearAmountText y={y} label={`${p.name} ${pj.name}`} />
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** 한 연차 배정의 [−] 숫자(소수 둘째 자리) [+]. 비우면 참여율 미정 (A3, D50) */
function RateControl(props: { person: Person; project: Project; assignment: Assignment }) {
  const { person: p, project: pj, assignment: a } = props;
  const upsertAssignment = useApp((s) => s.upsertAssignment);
  const [text, setText] = useState<string | null>(null);
  // 참여율 미정(null)은 빈칸 (D50)
  const undecided = a.rate === null;
  const shown = text ?? (a.rate !== null ? String(a.rate) : '');
  const current = a.rate ?? 0;

  const setRate = (v: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(v * 100) / 100));
    if (a.rate !== clamped) upsertAssignment({ ...a, rate: clamped });
  };

  const commit = () => {
    if (text === null) return;
    const v = parseRate(text);
    setText(null);
    if (v === null && !undecided) upsertAssignment({ ...a, rate: null }); // 빈칸 = 미정. 삭제는 '설정' 창에서
  };

  return (
    <span className="flex h-8 w-[132px] items-center rounded-full border border-sage-300 bg-white">
      <button type="button" aria-label="1% 줄이기" className="h-8 w-8 rounded-l-full text-slate-600 hover:bg-sage-100" onClick={() => setRate(current - 1)}>
        −
      </button>
      <input
        inputMode="decimal"
        aria-label={`${p.name} ${pj.name} 참여율`}
        className={cx('num h-7 w-0 flex-1 bg-transparent text-right font-semibold outline-none', parseRate(shown) === undefined && 'text-red-700')}
        value={shown}
        placeholder={undecided ? '미정' : '0'}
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
      <span className="pr-0.5 text-[13px] text-slate-500">%</span>
      <button type="button" aria-label="1% 늘리기" className="h-8 w-8 rounded-r-full text-slate-600 hover:bg-sage-100" onClick={() => setRate(current + 1)}>
        +
      </button>
    </span>
  );
}
