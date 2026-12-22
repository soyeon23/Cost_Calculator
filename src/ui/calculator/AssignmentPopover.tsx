/**
 * 배정 팝오버: 참여 기간·참여율·역할·재원 입력, 한 칸에 배정 여러 건 (D35)
 * - 새 배정은 참여 기간을 비워 두고 빠른 선택([과제 시작부터] [입사월부터] [이번 달부터] / [과제 종료까지] [퇴사월까지]) 또는 직접 입력으로 정한다.
 * - 재원은 제안값(engine/suggest.ts)으로 시작하고 근거를 보여 준다. 사용자가 고른 값이 저장된다.
 */
import { useCallback, useRef, useState } from 'react';
import type { Assignment, CompanySettings, FundSource, Issue, Person, Project, Role } from '../../domain/types';
import { assignmentSchema } from '../../domain/schema';
import { FUND_SOURCE_LABEL, NEW_HIRE_NOTICE, SPECIALIST_NOTICE, selectableFundSources, suggestFundSource } from '../../engine/suggest';
import { useApp } from '../../store';
import { ErrorList, useDismiss, YmInput } from '../components/inputs';
import { btn, cx, inputCls, LEVEL_TEXT, newId } from '../util';
import { zodMessages } from '../zodMessages';
import { draftAssignment, parseRate, quickEnds, quickStarts, type QuickPick } from './model';

type Row = Omit<Assignment, 'rate'> & { rateText: string };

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
  const [rows, setRows] = useState<Row[]>(() =>
    props.assignments.length > 0 ? props.assignments.map(({ rate, ...a }) => ({ ...a, rateText: String(rate) })) : [newRow(props.initialRate)],
  );
  const [errors, setErrors] = useState<string[]>([]);
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const starts = quickStarts(person, project);
  const ends = quickEnds(person, project);

  const apply = () => {
    const errs: string[] = [];
    const parsed: Assignment[] = [];
    rows.forEach(({ rateText, ...r }, i) => {
      const n = rows.length > 1 ? `${i + 1}번째 배정 ` : '';
      const rate = parseRate(rateText);
      if (rate === null || rate === undefined) errs.push(`${n}참여율: 0~100, 소수 둘째 자리까지`);
      if (!r.start) errs.push(`${n}참여 시작월을 정하세요`);
      if (!r.end) errs.push(`${n}참여 종료월을 정하세요`);
      if (typeof rate !== 'number' || !r.start || !r.end) return;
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
      {rows.map((r, i) => {
        const options = selectableFundSources(company, r.fundSource);
        return (
          <fieldset key={r.id} className="space-y-1.5 rounded border border-sage-200 p-2" aria-label={`배정 ${i + 1}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <label className="flex items-center gap-1">
                <span className="text-[13px] text-slate-500">참여율</span>
                <input
                  aria-label="참여율"
                  inputMode="decimal"
                  className={cx(inputCls, 'w-16 text-right tabular-nums', parseRate(r.rateText) === undefined && 'border-red-500')}
                  value={r.rateText}
                  onChange={(e) => setRow(i, { rateText: e.target.value })}
                />
                %
              </label>
              <label className="flex items-center gap-1">
                <span className="text-[13px] text-slate-500">역할</span>
                <select aria-label="역할" className={inputCls} value={r.role} onChange={(e) => setRow(i, { role: e.target.value as Role })}>
                  <option value="member">참여</option>
                  <option value="PI">책임</option>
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
              <button type="button" className="ml-auto text-xs text-red-700 hover:underline" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                삭제
              </button>
            </div>
            <PeriodPicker label="참여 시작" ariaLabel="참여 시작월" value={r.start} picks={starts} onChange={(v) => setRow(i, { start: v })} />
            <PeriodPicker label="참여 종료" ariaLabel="참여 종료월" value={r.end} picks={ends} onChange={(v) => setRow(i, { end: v })} />
            <FundNote row={r} suggestion={suggestion} />
          </fieldset>
        );
      })}
      {rows.length === 0 && <p className="text-xs text-slate-500">배정 없음 · 적용하면 이 과제 배정이 지워짐</p>}
      <button type="button" className={cx(btn.base, btn.secondary, 'py-0.5 text-xs')} onClick={() => setRows([...rows, newRow()])}>
        + 배정 추가 (기간을 나눠 참여율이 바뀔 때)
      </button>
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
      {props.value === '' && <span className="text-orange-700">필수</span>}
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
