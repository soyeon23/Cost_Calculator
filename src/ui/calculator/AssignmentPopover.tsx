/**
 * 배정 팝오버: 참여 기간·참여율·역할·재원 입력, 한 칸에 배정 여러 건 (D35)
 * - 새 배정은 참여 기간을 정하지 않아도 된다: 연차마다 과제 연차·재직 기간에 맞춘 배정을 만든다 (A3, D53).
 *   '기간 직접 정하기'를 펼치면 빠른 선택([과제 시작부터] [입사월부터] [이번 달부터] / [과제 종료까지] [퇴사월까지]) 또는 직접 입력.
 * - 재원은 제안값(engine/suggest.ts)으로 시작하고 근거를 보여 준다. 사용자가 고른 값이 저장된다.
 * - 기간 나누기(C4): 나눌 날을 고르면 그 배정이 두 줄로 나뉘고 참여율은 복사된다.
 * - 초과 기간만 나누기(C5): overRanges를 받으면 초과 구간 앞뒤로 나눈 상태로 연다. 참여율은 사용자가 정하고, '적용' 전에는 저장하지 않는다.
 */
import { useCallback, useRef, useState } from 'react';
import type { Assignment, CompanySettings, FundSource, Issue, Person, Project, Role } from '../../domain/types';
import { assignmentSchema } from '../../domain/schema';
import { FUND_SOURCE_LABEL, NEW_HIRE_NOTICE, SPECIALIST_NOTICE, selectableFundSources, suggestFundSource } from '../../engine/suggest';
import { autoPeriod } from '../../engine/yearRates';
import { useApp } from '../../store';
import { DATE_HINT, readDate } from '../../domain/dateInput';
import { ErrorList, unreadableDates, useDismiss, YmInput } from '../components/inputs';
import { btn, cx, inputCls, LEVEL_TEXT, newId } from '../util';
import { zodMessages } from '../zodMessages';
import { draftAssignment, parseRate, quickEnds, quickStarts, type QuickPick } from './model';
import { canSplitAt, cutsForRanges, overlapsRanges, splitAt, splitByCuts } from './split';
import { fullRange } from './tags';

type Row = Omit<Assignment, 'rate'> & { rateText: string };

/** 새 배정에서 기간을 정하지 않음 = 과제 연차·재직 기간에 자동으로 맞춤 */
const isAuto = (r: Pick<Row, 'start' | 'end'>) => r.start === '' && r.end === '';
const NO_AUTO = '재직 기간이 과제 기간과 겹치지 않음 · 입사일·퇴사일을 확인하거나 기간을 직접 정하세요';

const FIELD_LABELS: Record<string, string> = { start: '참여 시작월', end: '참여 종료월', rate: '참여율', role: '역할', fundSource: '재원' };

export function AssignmentPopover(props: {
  person: Person;
  project: Project;
  company: CompanySettings;
  assignments: Assignment[];
  issues: Issue[];
  anchor: DOMRect;
  /** 계산기에서 숫자를 먼저 넣고 연 경우 그 참여율 */
  initialRate?: number;
  /** 초과 기간만 나누기(C5): 이 구간 앞뒤로 배정을 나눈 상태로 연다 */
  overRanges?: { start: string; end: string }[];
  onClose: () => void;
}) {
  const upsertAssignment = useApp((s) => s.upsertAssignment);
  const deleteAssignment = useApp((s) => s.deleteAssignment);
  const ref = useRef<HTMLDivElement>(null);
  const { onClose, person, project, company } = props;
  const close = useCallback(() => onClose(), [onClose]);
  useDismiss(true, close, ref);

  const suggestion = suggestFundSource(person, project, company);
  const newRow = (rate?: number): Row => toRow(draftAssignment(newId('asg'), person, project, company), rate === undefined ? '' : String(rate));
  const over = props.overRanges ?? [];
  const [rows, setRows] = useState<Row[]>(() => {
    if (props.assignments.length === 0) return [newRow(props.initialRate)];
    const base = props.assignments.map(({ rate, ...a }) => ({ ...a, rateText: rate === null ? '' : String(rate) }));
    return over.length === 0 ? base : base.flatMap((r) => splitByCuts(r, cutsForRanges(r, over), () => newId('asg')));
  });
  const [splitting, setSplitting] = useState<{ index: number; at: string; error?: string } | null>(null);
  const doSplit = () => {
    if (!splitting) return;
    const r = rows[splitting.index]!;
    if (!readDate(splitting.at).ok) return setSplitting({ ...splitting, error: DATE_HINT });
    if (!canSplitAt(r, splitting.at)) return setSplitting({ ...splitting, error: `${fullRange(r)} 안의 날(시작 다음 달·날부터 끝까지)을 YYYY-MM 또는 YYYY-MM-DD로` });
    const parts = splitAt(r, splitting.at, newId('asg'))!;
    setRows([...rows.slice(0, splitting.index), ...parts, ...rows.slice(splitting.index + 1)]);
    setSplitting(null);
  };
  const [errors, setErrors] = useState<string[]>([]);
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  /** 기간을 직접 바꾸면 연차 칸의 자동 기간(autoYear)을 풂 (D50) */
  const setPeriod = (i: number, patch: { start?: string; end?: string }) => setRow(i, { ...patch, autoYear: undefined });
  const starts = quickStarts(person, project);
  const ends = quickEnds(person, project);
  /** '기간 직접 정하기'를 펼친 배정 */
  const [manual, setManual] = useState<Set<string>>(new Set());
  const autoSpans = [...project.periods]
    .sort((a, b) => a.year - b.year)
    .flatMap(({ year }) => {
      const span = autoPeriod(project, person, year);
      return span ? [{ year, ...span }] : [];
    });
  const autoText = autoSpans.length === 0 ? NO_AUTO : `${autoSpans[0]!.start}~${autoSpans.at(-1)!.end} (자동${autoSpans.length > 1 ? ` · 연차 ${autoSpans.length}개에 같은 참여율` : ''})`;

  const apply = () => {
    const errs: string[] = [];
    const parsed: Assignment[] = [];
    rows.forEach(({ rateText, ...r }, i) => {
      const n = rows.length > 1 ? `${i + 1}번째 배정 ` : '';
      const rate = parseRate(rateText); // 빈칸(null) = 참여율 미정 (D50)
      if (rate === undefined) errs.push(`${n}참여율: 0~100, 소수 둘째 자리까지`);
      if (isAuto(r)) {
        // 기간을 정하지 않은 새 배정: 연차마다 자동 기간으로 한 줄씩 (D53)
        if (autoSpans.length === 0) errs.push(`${n}${NO_AUTO}`);
        else if (rate !== undefined) parsed.push(...autoSpans.map(({ year, ...span }, k) => ({ ...r, ...span, id: k === 0 ? r.id : newId('asg'), rate, autoYear: year })));
        return;
      }
      if (!r.start) errs.push(`${n}참여 시작월을 정하세요`);
      if (!r.end) errs.push(`${n}참여 종료월을 정하세요`);
      const bad = unreadableDates([['참여 시작월', r.start], ['참여 종료월', r.end]]);
      errs.push(...bad.map((m) => `${n}${m}`));
      if (rate === undefined || !r.start || !r.end || bad.length > 0) return;
      const res = assignmentSchema.safeParse({ ...r, rate });
      if (res.success) parsed.push(res.data);
      else errs.push(...zodMessages(res.error, FIELD_LABELS).map((m) => `${n}${m}`));
    });
    if (errs.length > 0) return setErrors(errs);
    const keep = new Set(parsed.map((a) => a.id));
    for (const a of props.assignments) if (!keep.has(a.id)) deleteAssignment(a.id);
    for (const a of parsed) upsertAssignment(a);
    close();
  };

  const width = 600;
  const left = Math.max(8, Math.min(props.anchor.left, window.innerWidth - width - 8));
  const below = props.anchor.bottom + 4;
  const top = below + 360 > window.innerHeight ? Math.max(8, props.anchor.top - 364) : below;

  return (
    <div
      ref={ref}
      data-popover
      role="dialog"
      aria-label={`${person.name} × ${project.name} 배정`}
      className="fixed z-50 max-h-[90vh] space-y-2 overflow-y-auto rounded border border-slate-300 bg-white p-3 text-sm shadow-lg"
      style={{ left, top, width }}
    >
      <div className="font-semibold">
        {person.name} · {project.name}
      </div>
      {over.length > 0 && (
        <p className="text-[13px] text-red-700" data-testid="over-note">
          참여율 초과 기간({over.map(fullRange).join(', ')})을 따로 나눴어요. 그 기간의 참여율을 정하고 적용하세요.
        </p>
      )}
      {rows.map((r, i) => {
        const options = selectableFundSources(company, r.fundSource);
        return (
          <fieldset
            key={r.id}
            className={cx('space-y-1.5 rounded border p-2', over.length > 0 && overlapsRanges(r, over) ? 'border-red-300 bg-red-50/40' : 'border-sage-200')}
            aria-label={`배정 ${i + 1}`}
          >
            {rows.length > 1 && (
              <div className="text-[13px] text-slate-500">
                기간 {i + 1}
                {over.length > 0 && overlapsRanges(r, over) && <span className="ml-1 text-red-700">· 참여율 초과 기간</span>}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <label className="flex items-center gap-1">
                <span className="text-[13px] text-slate-500">참여율</span>
                <input
                  aria-label="참여율"
                  inputMode="decimal"
                  placeholder="미정"
                  title="비우면 참여율 미정 (금액 계산 안 함) · 0은 불참"
                  className={cx(inputCls, 'w-16 text-right tabular-nums', parseRate(r.rateText) === undefined && 'border-red-500')}
                  value={r.rateText}
                  onChange={(e) => setRow(i, { rateText: e.target.value })}
                />
                %
              </label>
              <label className="flex items-center gap-1">
                <span className="text-[13px] text-slate-500">역할</span>
                <select aria-label="역할" className={inputCls} value={r.role} onChange={(e) => setRow(i, { role: e.target.value as Role })}>
                  <option value="member">참여연구원</option>
                  <option value="PI">연구책임자</option>
                </select>
              </label>
              <label className="flex items-center gap-1">
                <span className="text-[13px] text-slate-500">재원</span>
                <select aria-label="재원" className={inputCls} value={r.fundSource} onChange={(e) => setRow(i, { fundSource: e.target.value as FundSource })}>
                  {options.map((f) => (
                    <option key={f} value={f}>
                      {FUND_SOURCE_LABEL[f]}
                      {f === suggestion.source ? ' (제안)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <span className="ml-auto flex gap-3">
                {r.start && r.end && (
                  <button type="button" className="text-xs text-brand-700 hover:underline" onClick={() => setSplitting({ index: i, at: '' })}>
                    기간 나누기
                  </button>
                )}
                <button type="button" className="text-xs text-red-700 hover:underline" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                  삭제
                </button>
              </span>
            </div>
            {splitting?.index === i && (
              <div className="flex flex-wrap items-center gap-1.5 rounded bg-sage-50 p-1.5 text-[13px]">
                <span className="text-slate-600">나눌 날 (둘째 기간의 시작)</span>
                <YmInput allowDate ariaLabel="나눌 날" value={splitting.at} onChange={(at) => setSplitting({ index: i, at })} />
                <button type="button" className={cx(btn.base, btn.secondary, 'py-0.5 text-xs')} onClick={doSplit}>
                  나누기
                </button>
                <button type="button" className="text-xs text-slate-500 hover:underline" onClick={() => setSplitting(null)}>
                  취소
                </button>
                <span className="w-full text-slate-500">참여율·역할·재원은 두 기간에 그대로 복사돼요</span>
                {splitting.error && <span className="w-full text-red-700">{splitting.error}</span>}
              </div>
            )}
            <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
              <span className="text-slate-500">참여 기간</span>
              <span className={cx('tabular-nums', isAuto(r) && autoSpans.length === 0 && 'text-red-700')} data-testid="period-text">
                {isAuto(r) ? autoText : `${r.start || '?'}~${r.end || '?'}`}
                {r.autoYear !== undefined && ` (${r.autoYear}차 · 자동)`}
              </span>
              <button
                type="button"
                className="text-xs text-brand-700 hover:underline"
                aria-expanded={manual.has(r.id)}
                onClick={() => setManual((s) => (s.has(r.id) ? new Set([...s].filter((x) => x !== r.id)) : new Set(s).add(r.id)))}
              >
                {manual.has(r.id) ? '접기' : '기간 직접 정하기'}
              </button>
            </div>
            {manual.has(r.id) && (
              <>
                <PeriodPicker label="참여 시작" ariaLabel="참여 시작월" value={r.start} picks={starts} onChange={(v) => setPeriod(i, { start: v })} />
                <PeriodPicker label="참여 종료" ariaLabel="참여 종료월" value={r.end} picks={ends} onChange={(v) => setPeriod(i, { end: v })} />
              </>
            )}
            <FundNote row={r} suggestion={suggestion} />
          </fieldset>
        );
      })}
      {rows.length === 0 && (
        <div className="flex items-center gap-2">
          <p className="text-xs text-slate-500">배정 없음 · 적용하면 이 과제 배정이 지워짐</p>
          <button type="button" className={cx(btn.base, btn.secondary, 'py-0.5 text-xs')} onClick={() => setRows([newRow()])}>
            + 새 배정
          </button>
        </div>
      )}
      <p className="text-[13px] text-slate-500">{NEW_HIRE_NOTICE}</p>
      {props.issues.length > 0 && (
        <ul className="space-y-0.5 border-t border-slate-100 pt-1 text-xs">
          {props.issues.map((i, k) => (
            <li key={k} className={LEVEL_TEXT[i.level]}>
              {i.message}
            </li>
          ))}
        </ul>
      )}
      <ErrorList errors={errors} />
      <div className="flex gap-2">
        <button type="button" className={cx(btn.base, btn.primary)} onClick={apply}>
          적용
        </button>
        <button type="button" className={cx(btn.base, btn.secondary)} onClick={close}>
          취소
        </button>
      </div>
    </div>
  );
}

/** 빠른 선택 버튼 + [직접 입력] (YYYY-MM) */
function PeriodPicker(props: { label: string; ariaLabel: string; value: string; picks: QuickPick[]; onChange: (v: string) => void }) {
  const [manual, setManual] = useState(false);
  const picked = props.picks.find((p) => p.value === props.value);
  const showInput = manual || (props.value !== '' && !picked);
  return (
    <div className="flex flex-wrap items-center gap-1 text-[13px]">
      <span className="w-14 shrink-0 text-slate-500">{props.label}</span>
      {props.picks.map((p) => (
        <button
          key={p.label}
          type="button"
          aria-pressed={!manual && picked?.label === p.label}
          className={cx(
            'rounded-full border px-2 py-0.5',
            !manual && picked?.label === p.label ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-sage-300 bg-white hover:bg-sage-50',
          )}
          onClick={() => {
            setManual(false);
            props.onChange(p.value);
          }}
        >
          {p.label}
          <span className="ml-1 text-slate-500 tabular-nums">{p.value}</span>
        </button>
      ))}
      <button
        type="button"
        aria-pressed={showInput}
        className={cx('rounded-full border px-2 py-0.5', showInput ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-sage-300 bg-white hover:bg-sage-50')}
        onClick={() => setManual(true)}
      >
        직접 입력
      </button>
      {showInput && <YmInput allowDate ariaLabel={props.ariaLabel} value={props.value} onChange={props.onChange} />}
    </div>
  );
}

/** 재원 근거·안내: 제안 근거, 공고일 미입력, 신규채용·전문연구사업자 확인 문구 */
function FundNote(props: { row: Row; suggestion: ReturnType<typeof suggestFundSource> }) {
  const { row: r, suggestion: s } = props;
  const lines: string[] = [];
  if (r.fundSource === s.source && s.reason) lines.push(`제안 근거: ${s.reason}`);
  lines.push(...s.notes);
  if (r.fundSource === 'cashSpecialist') lines.push(SPECIALIST_NOTICE);
  if (lines.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-[13px] text-slate-600" data-testid="fund-note">
      {lines.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  );
}

function toRow({ rate: _rate, ...a }: Assignment, rateText: string): Row {
  return { ...a, rateText };
}
