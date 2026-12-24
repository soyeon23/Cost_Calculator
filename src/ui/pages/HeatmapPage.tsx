/**
 * 월별 히트맵: 행 = 인력, 열 = 월.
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
import { btn, cx, EXCLUDE_LABEL, getReport, inputCls, type RateTone } from '../util';
import { monthKey, monthTone, needsCheck, unassignedIds } from './heatmap';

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

/** 상태 색 (D82·D83): 80% 미만은 칠하지 않고 숫자만 연하게, 빨강은 상한 초과에만 */
const TONE_CELL: Record<RateTone, string> = {
  normal: 'bg-white text-slate-500',
  warn: 'bg-orange-200 text-orange-950',
  full: 'bg-slate-600 font-semibold text-white',
  over: 'bg-red-600 font-semibold text-white',
};
const COUNT_RING = 'ring-2 ring-inset ring-orange-500';
const EXCLUDED_RING = 'outline-2 -outline-offset-2 outline-dashed outline-slate-500';
/** 이번 달 왼쪽의 세로선 */
const NOW_LINE = 'border-l-2 border-l-brand-700';

export function HeatmapPage() {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);
  const [hover, setHover] = useState<Hover | null>(null);
  const [year, setYear] = useState('');
  const [onlyCheck, setOnlyCheck] = useState(false);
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
  // 데이터가 바뀌어 고른 연도가 없어지면 전체로
  const picked = allYears.includes(year) ? year : '';
  const months = picked ? allMonths.filter((m) => m.startsWith(picked)) : allMonths;
  const years = picked ? [picked] : allYears;
  const now = thisMonth();
  const line = (m: YearMonth) => (m === now ? NOW_LINE : m.endsWith('-01') && 'border-l border-l-slate-300');

  const toneOf = (k: string) => {
    const rate = rateMap.get(k);
    return rate && monthTone(dataset, rate, issueMap.get(k) ?? []);
  };
  const unassigned = unassignedIds(dataset);
  const listed = dataset.persons.filter((p) => !unassigned.has(p.id) && (!onlyCheck || months.some((m) => needsCheck(toneOf(monthKey(p.id, m)), issueMap.get(monthKey(p.id, m)) ?? []))));
  // 배정 없는 사람은 확인할 것이 없으므로 '확인 필요한 사람만'에서는 늘 뺌
  const rows = showUnassigned && !onlyCheck ? [...listed, ...dataset.persons.filter((p) => unassigned.has(p.id))] : listed;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-700">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={onlyCheck} onChange={(e) => setOnlyCheck(e.target.checked)} />
          확인 필요한 사람만
        </label>
        <label className="flex items-center gap-1.5">
          연도
          <select aria-label="연도" className={cx(inputCls, 'h-8')} value={picked} onChange={(e) => setYear(e.target.value)}>
            <option value="">전체</option>
            {allYears.map((y) => (
              <option key={y} value={y}>
                {y}년
              </option>
            ))}
          </select>
        </label>
        {unassigned.size > 0 && !onlyCheck && (
          <button type="button" className={btn.link} aria-expanded={showUnassigned} onClick={() => setShowUnassigned(!showUnassigned)}>
            배정 없는 {unassigned.size}명 {showUnassigned ? '숨기기' : '보기'}
          </button>
        )}
        <span className="ml-auto inline-flex items-center gap-1 text-[13px] text-slate-600">
          칸 = 그 달 참여율 합계(%)
          <InfoTip
            label="히트맵 보는 방법"
            hint={`외부 참여 과제 포함 · 칸에 마우스를 올리면 과제별 참여율과 사유\n확인 필요 = 80% 이상, 초과, 과제 수 경고가 있는 달이 있는 사람 (고른 연도 안에서)\n기간: ${range[0]} ~ ${range[1]} (배정·외부 과제·과제 기간의 첫 달 ~ 마지막 달)`}
          />
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-[13px] text-slate-600" aria-label="범례">
        <Legend cls={TONE_CELL.warn}>80% 이상</Legend>
        <Legend cls={TONE_CELL.full}>정확히 100%</Legend>
        <Legend cls={TONE_CELL.over}>초과</Legend>
        <Legend cls={cx('bg-white', COUNT_RING)}>과제 수 경고</Legend>
        <Legend cls={cx('bg-white', EXCLUDED_RING)}>계상 제외 달</Legend>
        <Legend cls="hatch bg-sage-100">퇴사 후 · 휴직</Legend>
        {months.includes(now) && (
          <span className="flex items-center gap-1">
            <span className="inline-block h-4 w-0.5 bg-brand-700" />
            이번 달
          </span>
        )}
      </div>

      <div className="max-w-full overflow-x-auto rounded-md border border-slate-200 bg-white" data-testid="heatmap">
        <table className="border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr className="bg-sage-50 text-slate-600">
              <th rowSpan={2} className="sticky left-0 z-20 min-w-28 border-r border-slate-300 bg-sage-50 px-3 py-1 text-left">
                인력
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
                <td colSpan={months.length + 1} className="px-3 py-3 text-slate-500">
                  {onlyCheck ? '확인 필요한 사람 없음' : '배정이 있는 사람 없음'}
                </td>
              </tr>
            )}
            {rows.map((p) => (
              <tr key={p.id} data-testid={`heat-${p.id}`}>
                <th scope="row" className="sticky left-0 z-10 border-t border-r border-t-slate-200 border-r-slate-300 bg-white px-3 py-1 text-left font-medium whitespace-nowrap">
                  {p.name}
                  {p.resignDate && p.resignDate.slice(0, 7) < now && <span className="ml-1 text-xs font-normal text-slate-500">퇴사</span>}
                </th>
                {months.map((m) => {
                  const k = monthKey(p.id, m);
                  const rate = rateMap.get(k);
                  const iss = issueMap.get(k) ?? [];
                  const tone = toneOf(k);
                  const warn = iss.some((i) => i.code !== 'RATE_OVER');
                  const blocked = isAfterResign(p, m) || leaveAt(p, m) !== undefined;
                  const ex = exMap.get(k);
                  const show = (el: HTMLElement) => {
                    const rect = el.getBoundingClientRect();
                    setHover({ personId: p.id, month: m, x: rect.left, y: rect.bottom });
                  };
                  return (
                    <td
                      key={m}
                      tabIndex={0}
                      data-tone={tone}
                      aria-label={`${p.name} ${m} 참여율 ${rate ? fmtRate(rate.totalBp) : 0}%`}
                      onMouseEnter={(e) => show(e.currentTarget)}
                      onMouseLeave={() => setHover(null)}
                      onFocus={(e) => show(e.currentTarget)}
                      onBlur={() => setHover(null)}
                      className={cx(
                        'h-7 min-w-11 border-t border-t-slate-200 px-1 text-right tabular-nums',
                        tone ? TONE_CELL[tone] : !blocked && 'bg-white',
                        blocked && 'hatch',
                        blocked && !rate && 'bg-sage-100',
                        warn && COUNT_RING,
                        ex && tone !== 'over' && EXCLUDED_RING,
                        line(m),
                      )}
                    >
                      {rate ? fmtRate(rate.totalBp) : ''}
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
