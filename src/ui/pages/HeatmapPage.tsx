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
import { cx, EXCLUDE_LABEL, getReport } from '../util';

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

function cellClass(rate: PersonMonthRate | undefined, over: boolean): string {
  if (!rate) return 'bg-white text-slate-300';
  if (over) return 'bg-red-600 font-semibold text-white';
  if (rate.totalBp === 10000) return 'bg-brand-800 font-semibold text-white';
  if (rate.totalBp === 0) return 'bg-white text-slate-500';
  if (rate.totalBp < 5000) return 'bg-brand-100 text-slate-800';
  if (rate.totalBp < 8000) return 'bg-brand-200 text-slate-800';
  return 'bg-brand-400 text-white';
}

export function HeatmapPage() {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);
  const [hover, setHover] = useState<Hover | null>(null);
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

  const months = monthRange(range[0], range[1]);
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];

  return (
    <div className="space-y-2">
      <div>
        <ul className="mt-1 list-disc pl-5 text-xs text-slate-500">
          <li>칸 = 그 달 참여율 합계(%) · 외부 참여 과제 포함 · 마우스를 올리면 과제별 참여율과 사유 표시</li>
          <li>
            기간: {range[0]} ~ {range[1]} (배정·외부 과제·과제 기간의 첫 달 ~ 마지막 달)
          </li>
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs" aria-label="범례">
        <Legend cls="bg-brand-100">50% 미만</Legend>
        <Legend cls="bg-brand-200">80% 미만</Legend>
        <Legend cls="bg-brand-400">100% 미만</Legend>
        <Legend cls="bg-brand-800">정확히 100%</Legend>
        <Legend cls="bg-red-600">상한 초과 (오류)</Legend>
        <Legend cls="bg-white ring-2 ring-inset ring-orange-400">과제 수 경고</Legend>
        <Legend cls="hatch bg-sage-100">퇴사 후 · 휴직</Legend>
      </div>

      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
        <table className="border-collapse text-xs">
          <thead>
            <tr className="bg-sage-50 text-slate-600">
              <th rowSpan={2} className="sticky left-0 z-10 min-w-28 bg-sage-50 px-3 py-1 text-left">
                인력
              </th>
              {years.map((y) => (
                <th
                  key={y}
                  colSpan={months.filter((m) => m.startsWith(y)).length}
                  className="border-l border-slate-200 px-2 py-1 text-left"
                >
                  {y}
                </th>
              ))}
            </tr>
            <tr className="bg-sage-50 text-slate-500">
              {months.map((m) => (
                <th key={m} className={cx('w-10 px-0.5 py-1 text-center font-normal', m.endsWith('-01') && 'border-l border-slate-200')}>
                  {Number(m.slice(5))}월
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dataset.persons.map((p) => (
              <tr key={p.id} className="border-t border-slate-100">
                <th className="sticky left-0 z-10 bg-white px-3 py-1 text-left font-medium whitespace-nowrap">
                  {p.name}
                  {p.resignDate && <span className="ml-1 text-[10px] font-normal text-slate-500">퇴사</span>}
                </th>
                {months.map((m) => {
                  const k = `${p.id}|${m}`;
                  const rate = rateMap.get(k);
                  const iss = issueMap.get(k) ?? [];
                  const over = iss.some((i) => i.code === 'RATE_OVER');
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
                      aria-label={`${p.name} ${m} 참여율 ${rate ? fmtRate(rate.totalBp) : 0}%`}
                      onMouseEnter={(e) => show(e.currentTarget)}
                      onMouseLeave={() => setHover(null)}
                      onFocus={(e) => show(e.currentTarget)}
                      onBlur={() => setHover(null)}
                      className={cx(
                        'h-7 w-10 border border-white text-center tabular-nums',
                        cellClass(rate, over),
                        blocked && 'hatch',
                        blocked && !rate && 'bg-sage-100',
                        warn && !over && 'ring-2 ring-inset ring-orange-400',
                        ex && !over && 'ring-2 ring-inset ring-red-500',
                        m.endsWith('-01') && 'border-l-slate-200',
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
      className="pointer-events-none fixed z-50 w-80 space-y-1.5 rounded-md border border-slate-300 bg-white p-3 text-xs shadow-lg"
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
            <li key={k} className={i.level === 'error' ? 'text-red-700' : 'text-orange-700'}>
              {i.message}
            </li>
          ))}
        </ul>
      )}
      {props.excluded.length > 0 && (
        <ul className="space-y-0.5 border-t border-slate-100 pt-1.5 text-red-700">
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
