/**
 * 월별 히트맵: 행 = 인력, 열 = 월. 이번 달부터 앞으로 상한에 닿을 사람을 먼저 보인다 (D106).
 * 칸 값은 엔진의 personMonths(외부 과제 포함 참여율 합계, RATE_OVER 판정과 같은 값)를 그대로 쓴다.
 */
import { useState } from 'react';
import type { Dataset, Issue, Person, YearMonth } from '../../domain/types';
import { compareYm, monthRange } from '../../domain/yearMonth';
import { isAfterResign, isBeforeHire, leaveAt, type ExcludedMonth } from '../../engine/cost';
import type { PersonMonthRate } from '../../engine/validate';
import { useApp, useSettlement } from '../../store';
import { thisMonth } from '../calculator/model';
import { InfoTip } from '../components/HintTag';
import { btn, cx, EXCLUDE_LABEL, getReport, inputCls } from '../util';
import { compareOutlook, HEAT_CELL, HEAT_FROM, heatLevel, monthKey, monthLimits, outlook, showsValue, unassignedIds, type HeatMonth, type Outlook } from './heatmap';

const PERSON_MONTH_CODES = new Set<Issue['code']>(['RATE_OVER', 'CONCURRENT_OVER', 'PI_OVER']);
const fmtRate = (bp: number) => `${bp / 100}`;

interface Hover {
  personId: string;
  month: YearMonth;
  x: number;
  y: number;
}

/** 데이터의 첫 달 ~ 마지막 달 (배정·외부 과제·과제 기간) */
function dataRange(d: Dataset): [YearMonth, YearMonth] | undefined {
  const ms: YearMonth[] = [];
  for (const a of d.assignments) ms.push(a.start, a.end);
  for (const x of d.externalParticipations) ms.push(x.start, x.end);
  for (const p of d.projects) for (const per of p.periods) ms.push(per.start, per.end);
  if (ms.length === 0) return undefined;
  ms.sort(compareYm);
  return [ms[0]!, ms.at(-1)!];
}

const COUNT_RING = 'ring-2 ring-inset ring-slate-900';
/** 이번 달 왼쪽의 세로선 */
const NOW_LINE = 'border-l-2 border-l-brand-700';
/** 기간 선택의 기본값: 이번 달부터 */
const AHEAD = 'ahead';
type Filter = 'all' | 'risk' | 'fix';

export function HeatmapPage() {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);
  const [hover, setHover] = useState<Hover | null>(null);
  const [period, setPeriod] = useState(AHEAD);
  const [filter, setFilter] = useState<Filter>('all');
  const [showUnassigned, setShowUnassigned] = useState(false);
  const settlement = useSettlement();

  if (!result.ok) return <p className="text-red-700">계산 오류: {result.message}</p>;
  const r = result.report;
  const range = dataRange(dataset);

  const rateMap = new Map(r.personMonths.map((x) => [`${x.personId}|${x.month}`, x]));
  const issueMap = new Map<string, Issue[]>();
  for (const i of r.issues) {
    if (!PERSON_MONTH_CODES.has(i.code) || !i.personId || !i.month) continue;
    const k = `${i.personId}|${i.month}`;
    issueMap.set(k, [...(issueMap.get(k) ?? []), i]);
  }
  const exMap = new Map<string, ExcludedMonth[]>();
  for (const e of r.excluded) {
    // 연봉이 없어 금액만 빠진 달은 급여 정산 기능을 켰을 때만 알림 (D70)
    if (!settlement && (e.reason === 'NO_SALARY' || e.reason === 'LEAVE_PAY_MISSING')) continue;
    const k = `${e.personId}|${e.month}`;
    exMap.set(k, [...(exMap.get(k) ?? []), e]);
  }

  if (dataset.persons.length === 0 || !range) {
    return (
      <div className="space-y-2">
        <p className="rounded-md border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          표시할 인력·배정 없음
        </p>
      </div>
    );
  }

  const allMonths = monthRange(range[0], range[1]);
  const allYears = [...new Set(allMonths.map((m) => m.slice(0, 4)))];
  const now = thisMonth();
  const ahead = allMonths.filter((m) => m >= now);
  // 데이터가 바뀌어 고른 기간이 없어지면 앞으로, 앞으로의 달도 없으면 전체
  const wanted = period === '' || allYears.includes(period) ? period : AHEAD;
  const picked = wanted === AHEAD && ahead.length === 0 ? '' : wanted;
  const months = picked === AHEAD ? ahead : picked ? allMonths.filter((m) => m.startsWith(picked)) : allMonths;
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const line = (m: YearMonth) => (m === now ? NOW_LINE : m.endsWith('-01') && 'border-l-2 border-l-slate-400');

  // 순서·인원 수는 보이는 달 중 이번 달부터로 판정(지난 달은 바꿀 수 없음). 지난 기간만 고르면 그 기간으로
  const comingShown = months.filter((m) => m >= now);
  const judged = comingShown.length > 0 ? comingShown : months;
  const isBlocked = (p: Person, m: YearMonth) => isAfterResign(p, m) || leaveAt(p, m) !== undefined;
  const heatOf = (p: Person, m: YearMonth): HeatMonth | undefined => {
    const k = monthKey(p.id, m);
    const rate = rateMap.get(k);
    if (!rate) return undefined;
    const limitBp = monthLimits(dataset, rate).maxRate * 100;
    return { month: m, totalBp: rate.totalBp, limitBp, level: heatLevel(rate.totalBp, limitBp, issueMap.get(k) ?? []) };
  };
  const unassigned = unassignedIds(dataset);
  const people = dataset.persons
    .filter((p) => !unassigned.has(p.id))
    .map((person) => {
      // 퇴사 후·휴직 달에 남은 배정은 참여율이 빠듯한 것이 아니라 고칠 것
      const o = outlook(judged.flatMap((m) => (isBlocked(person, m) ? [] : (heatOf(person, m) ?? []))));
      const fix = judged.some((m) => (issueMap.get(monthKey(person.id, m)) ?? []).length > 0 || exMap.has(monthKey(person.id, m)));
      return { person, o, fix };
    })
    .sort((a, b) => compareOutlook(a.o, b.o));
  const filters: { id: Filter; label: string; list: typeof people }[] = [
    { id: 'all', label: '전체', list: people },
    { id: 'risk', label: '초과 위험', list: people.filter((x) => x.o?.level === 'risk') },
    { id: 'fix', label: '이미 고칠 것', list: people.filter((x) => x.fix) },
  ];
  const listed = filters.find((f) => f.id === filter)!.list;
  // 배정 없는 사람은 '전체'에서만
  const rows = showUnassigned && filter === 'all' ? [...listed, ...dataset.persons.filter((p) => unassigned.has(p.id)).map((person) => ({ person, o: undefined, fix: false }))] : listed;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-700">
        <div role="group" aria-label="볼 사람" className="flex gap-1 rounded-full border border-sage-200 bg-white p-0.5">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cx('rounded-full px-3 py-1 font-semibold whitespace-nowrap', filter === f.id ? 'bg-brand-100 text-brand-800' : 'text-slate-600 hover:bg-sage-100')}
            >
              {f.label} {f.list.length}명
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5">
          기간
          <select aria-label="기간" className={cx(inputCls, 'h-8')} value={picked} onChange={(e) => setPeriod(e.target.value)}>
            {ahead.length > 0 && <option value={AHEAD}>이번 달부터</option>}
            <option value="">전체</option>
            {allYears.map((y) => (
              <option key={y} value={y}>
                {y}년
              </option>
            ))}
          </select>
        </label>
        {unassigned.size > 0 && filter === 'all' && (
          <button type="button" className={btn.link} aria-expanded={showUnassigned} onClick={() => setShowUnassigned(!showUnassigned)}>
            배정 없는 {unassigned.size}명 {showUnassigned ? '숨기기' : '보기'}
          </button>
        )}
        <div role="group" aria-label="범례" className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600">
          <span className="flex font-medium">
            {(
              [
                ['low', '여유'],
                ['mid', `${HEAT_FROM.mid}%~`],
                ['high', `주의 ${HEAT_FROM.high}%~`],
                ['risk', `초과 위험 ${HEAT_FROM.risk}~100%`],
              ] as const
            ).map(([level, label]) => (
              <span key={level} className={cx('px-2 py-0.5 first:rounded-l last:rounded-r', HEAT_CELL[level])}>
                {label}
              </span>
            ))}
          </span>
          <span className={cx('rounded border border-red-200 px-2 py-0.5 font-medium', HEAT_CELL.over)}>이미 초과</span>
          <Legend cls={cx('bg-white', COUNT_RING)}>과제 수 초과</Legend>
          <Legend cls="hatch bg-sage-100">퇴사 후 · 휴직 등</Legend>
          <InfoTip
            label="히트맵 보는 방법"
            hint={`칸 = 그 달 참여율 합계(외부 과제 포함). 숫자는 이번 달, 1월, 값이 바뀌는 달에만 쓰고, 색이 이어지면 같은 값\n초과 위험 = 상한의 ${HEAT_FROM.risk}~100%. 과제를 더하거나 참여율을 조금만 올려도 넘음\n순서 = 초과 위험 → 이미 초과 → 주의 → 여유, 이번 달부터의 값으로 판정\n이미 고칠 것 = 초과, 과제 수 초과, 배정이 남은 빗금 달이 있는 사람. 고치는 방법은 검증 목록\n빗금 = 퇴사 후, 휴직, 입사 전, 과제 기간 밖이라 금액에 넣지 않는 달\n칸에 마우스를 올리면 과제별 참여율과 사유\n전체 기간: ${range[0]} ~ ${range[1]}`}
          />
        </div>
      </div>

      <div className="max-w-full overflow-x-auto rounded-md border border-slate-200 bg-white" data-testid="heatmap">
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr className="bg-sage-50 text-slate-600">
              <th rowSpan={2} className="sticky left-0 z-20 min-w-28 border-r border-slate-300 bg-sage-50 px-3 py-1 text-left">
                인력
              </th>
              <th rowSpan={2} className="border-r border-slate-300 px-3 py-1 text-left whitespace-nowrap">
                가장 빠듯한 때
              </th>
              {years.map((y) => (
                <th
                  key={y}
                  colSpan={months.filter((m) => m.startsWith(y)).length}
                  className="border-l border-l-slate-300 px-2 py-1 text-left"
                >
                  {y}
                </th>
              ))}
            </tr>
            <tr className="bg-sage-50 text-slate-500">
              {months.map((m) => (
                <th key={m} aria-current={m === now ? 'date' : undefined} title={m === now ? '이번 달' : undefined} className={cx('min-w-11 px-0.5 py-1 text-center', m === now ? 'font-bold text-brand-800' : 'font-normal', line(m))}>
                  {Number(m.slice(5))}월
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={months.length + 2} className="px-3 py-3 text-slate-500">
                  {filter === 'risk' ? '초과 위험이 있는 사람 없음' : filter === 'fix' ? '고칠 것이 있는 사람 없음' : '배정이 있는 사람 없음'}
                </td>
              </tr>
            )}
            {rows.map(({ person: p, o }) => (
              <tr key={p.id} data-testid={`heat-${p.id}`}>
                <th scope="row" className="sticky left-0 z-10 border-r border-b border-r-slate-300 border-b-slate-100 bg-white px-3 py-1 text-left text-sm font-medium whitespace-nowrap">
                  {p.name}
                  {p.resignDate && p.resignDate.slice(0, 7) < now && <span className="ml-1 text-xs font-normal text-slate-500">퇴사</span>}
                </th>
                <td className="border-r border-b border-r-slate-300 border-b-slate-100 px-3 py-1 whitespace-nowrap tabular-nums" data-testid={`peak-${p.id}`}>
                  <Peak o={o} />
                </td>
                {months.map((m, n) => {
                  const k = monthKey(p.id, m);
                  const rate = rateMap.get(k);
                  const iss = issueMap.get(k) ?? [];
                  const level = heatOf(p, m)?.level;
                  const warn = iss.some((i) => i.code !== 'RATE_OVER');
                  const blocked = isBlocked(p, m);
                  const prev = n > 0 ? rateMap.get(monthKey(p.id, months[n - 1]!)) : undefined;
                  const ex = exMap.get(k);
                  const show = (el: HTMLElement) => {
                    const rect = el.getBoundingClientRect();
                    setHover({ personId: p.id, month: m, x: rect.left, y: rect.bottom });
                  };
                  return (
                    <td
                      key={m}
                      tabIndex={0}
                      data-level={level}
                      aria-label={`${p.name} ${m} 참여율 ${rate ? fmtRate(rate.totalBp) : 0}%`}
                      onMouseEnter={(e) => show(e.currentTarget)}
                      onMouseLeave={() => setHover(null)}
                      onFocus={(e) => show(e.currentTarget)}
                      onBlur={() => setHover(null)}
                      className={cx(
                        'h-9 min-w-12 border-y-2 border-y-white px-1 text-center text-sm font-semibold tabular-nums',
                        // 배정이 남은 퇴사 후·휴직 달은 빠듯한 정도가 아니라 고칠 것이라 단계 색을 쓰지 않음
                        blocked ? 'bg-sage-100 text-slate-700' : level ? HEAT_CELL[level] : 'bg-white',
                        (blocked || ex) && 'hatch',
                        warn && COUNT_RING,
                        m < now && 'opacity-60',
                        line(m),
                      )}
                    >
                      {rate && showsValue(m, now, rate.totalBp, prev?.totalBp) ? fmtRate(rate.totalBp) : ''}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {hover && (
        <Tooltip
          hover={hover}
          person={dataset.persons.find((p) => p.id === hover.personId)!}
          rate={rateMap.get(`${hover.personId}|${hover.month}`)}
          issues={issueMap.get(`${hover.personId}|${hover.month}`) ?? []}
          excluded={exMap.get(`${hover.personId}|${hover.month}`) ?? []}
          projectName={(id) => dataset.projects.find((x) => x.id === id)?.name ?? id}
          externalName={(id) => {
            const x = dataset.externalParticipations.find((e) => e.id === id);
            return x ? `${x.title} (${x.organization})` : id;
          }}
        />
      )}
    </div>
  );
}

/** 가장 빠듯한 때: 가장 높은 합계, 남은 참여율, 기간 */
function Peak({ o }: { o: Outlook | undefined }) {
  if (!o) return <span className="text-slate-500">참여 없음</span>;
  return (
    <>
      <span className={cx('text-sm font-semibold', o.leftBp < 0 ? 'text-red-700' : o.level === 'risk' ? 'text-orange-800' : 'text-slate-800')}>
        {o.leftBp < 0 ? `${fmtRate(-o.leftBp)}% 초과` : `${fmtRate(o.leftBp)}% 남음`}
      </span>
      <span className="ml-2 text-slate-500">{o.start === o.end ? o.start : `${o.start}~${o.end}`}</span>
    </>
  );
}

function Legend({ cls, children }: { cls: string; children: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={cx('inline-block h-4 w-5 border border-slate-300', cls)} />
      {children}
    </span>
  );
}

function Tooltip(props: {
  hover: Hover;
  person: Person;
  rate: PersonMonthRate | undefined;
  issues: Issue[];
  excluded: ExcludedMonth[];
  projectName: (id: string) => string;
  externalName: (id: string) => string;
}) {
  const { hover, person, rate } = props;
  const leave = leaveAt(person, hover.month);
  const status = isBeforeHire(person, hover.month)
    ? '입사 전'
    : isAfterResign(person, hover.month)
      ? `퇴사 후 (퇴사일 ${person.resignDate})`
      : leave
        ? `${leave.type} (${leave.start}~${leave.end})`
        : undefined;
  const left = Math.min(hover.x, window.innerWidth - 340);

  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 w-80 space-y-1.5 rounded-md border border-slate-300 bg-white p-3 text-[13px] shadow-lg"
      style={{ left, top: hover.y + 6 }}
    >
      <div className="font-semibold">
        {person.name} · {hover.month}
      </div>
      {status && <div className="text-slate-600">상태: {status}</div>}
      {rate ? (
        <>
          <div>
            참여율 합계 <span className="font-semibold tabular-nums">{fmtRate(rate.totalBp)}%</span>
          </div>
          <ul className="space-y-0.5">
            {rate.items.map((i, k) => (
              <li key={k} className="flex justify-between gap-2">
                <span className="truncate">
                  {i.kind === 'external' ? `[외부] ${props.externalName(i.id)}` : props.projectName(i.id)}
                  {i.role === 'PI' && ' · 책임'}
                  {!i.counted && <span className="text-slate-500"> · 과제 수 제외</span>}
                </span>
                <span className="tabular-nums">{i.undecided ? '미정' : `${fmtRate(i.rateBp)}%`}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="text-slate-500">참여 없음</div>
      )}
      {props.issues.length > 0 && (
        <ul className="space-y-0.5 border-t border-slate-100 pt-1.5">
          {props.issues.map((i, k) => (
            <li key={k} className={i.code === 'RATE_OVER' ? 'text-red-700' : 'text-orange-700'}>
              {i.message}
            </li>
          ))}
        </ul>
      )}
      {props.excluded.length > 0 && (
        <ul className="space-y-0.5 border-t border-slate-100 pt-1.5 text-slate-700">
          {props.excluded.map((e, k) => (
            <li key={k}>
              [{props.projectName(e.projectId)}] {EXCLUDE_LABEL[e.reason]} · 계상 제외
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
