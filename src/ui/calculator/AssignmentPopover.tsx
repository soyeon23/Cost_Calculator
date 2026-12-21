/** 칸 옆 ⋯ 버튼으로 여는 팝오버: 배정의 기간·역할·재원 변경, 한 칸에 배정 여러 건 */
import { useCallback, useRef, useState } from 'react';
import type { Assignment, FundType, Issue, Person, Project, Role } from '../../domain/types';
import { assignmentSchema } from '../../domain/schema';
import { useApp } from '../../store';
import { ErrorList, useDismiss, YmInput } from '../components/inputs';
import { btn, cx, inputCls, LEVEL_TEXT, newId } from '../util';
import { zodMessages } from '../zodMessages';
import { defaultAssignment, parseRate, projectSpan } from './model';

type Row = Omit<Assignment, 'rate'> & { rateText: string };

const FIELD_LABELS: Record<string, string> = { start: '시작월', end: '종료월', rate: '참여율', role: '역할', fundType: '재원' };

export function AssignmentPopover(props: {
  person: Person;
  project: Project;
  assignments: Assignment[];
  issues: Issue[];
  anchor: DOMRect;
  onClose: () => void;
}) {
  const upsertAssignment = useApp((s) => s.upsertAssignment);
  const deleteAssignment = useApp((s) => s.deleteAssignment);
  const ref = useRef<HTMLDivElement>(null);
  const { onClose } = props;
  const close = useCallback(() => onClose(), [onClose]);
  useDismiss(true, close, ref);

  const span = projectSpan(props.project);
  const autoFund = props.person.hireType === 'new' ? '현금' : '현물';
  const [rows, setRows] = useState<Row[]>(() =>
    props.assignments.length > 0
      ? props.assignments.map(({ rate, ...a }) => ({ ...a, rateText: String(rate) }))
      : [toRow(defaultAssignment(newId('asg'), props.person.id, props.project, 0)!, '')],
  );
  const [errors, setErrors] = useState<string[]>([]);
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const apply = () => {
    const errs: string[] = [];
    const parsed: Assignment[] = [];
    rows.forEach(({ rateText, fundType, ...r }, i) => {
      const rate = parseRate(rateText);
      if (rate === null || rate === undefined) {
        errs.push(`${i + 1}번째 배정 참여율: 0~100, 소수 둘째 자리까지`);
        return;
      }
      const res = assignmentSchema.safeParse({ ...r, ...(fundType ? { fundType } : {}), rate });
      if (res.success) parsed.push(res.data);
      else errs.push(...zodMessages(res.error, FIELD_LABELS).map((m) => `${i + 1}번째 배정 ${m}`));
    });
    if (errs.length > 0) return setErrors(errs);
    const keep = new Set(parsed.map((a) => a.id));
    for (const a of props.assignments) if (!keep.has(a.id)) deleteAssignment(a.id);
    for (const a of parsed) upsertAssignment(a);
    close();
  };

  const width = 520;
  const left = Math.max(8, Math.min(props.anchor.left, window.innerWidth - width - 8));
  const below = props.anchor.bottom + 4;
  const top = below + 260 > window.innerHeight ? Math.max(8, props.anchor.top - 264) : below;

  return (
    <div
      ref={ref}
      data-popover
      role="dialog"
      aria-label={`${props.person.name} × ${props.project.name} 배정`}
      className="fixed z-50 space-y-2 rounded border border-slate-300 bg-white p-3 text-sm shadow-lg"
      style={{ left, top, width }}
    >
      <div className="flex items-baseline justify-between">
        <span className="font-semibold">
          {props.person.name} · {props.project.name}
        </span>
        <span className="text-xs text-slate-500">
          기본값: {span ? `${span.start}~${span.end}` : '과제 기간 없음'} · 참여 · 재원 자동({autoFund})
        </span>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr>
            <th className="font-normal">참여율</th>
            <th className="font-normal">기간</th>
            <th className="font-normal">역할</th>
            <th className="font-normal">재원</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id}>
              <td className="py-0.5 pr-1">
                <span className="flex items-center gap-0.5">
                  <input
                    aria-label="참여율"
                    inputMode="decimal"
                    className={cx(inputCls, 'w-14 text-right tabular-nums', parseRate(r.rateText) === undefined && 'border-red-500')}
                    value={r.rateText}
                    onChange={(e) => setRow(i, { rateText: e.target.value })}
                  />
                  %
                </span>
              </td>
              <td className="py-0.5 pr-1">
                <span className="flex items-center gap-0.5">
                  <YmInput ariaLabel="배정 시작월" value={r.start} onChange={(v) => setRow(i, { start: v })} />~
                  <YmInput ariaLabel="배정 종료월" value={r.end} onChange={(v) => setRow(i, { end: v })} />
                </span>
              </td>
              <td className="py-0.5 pr-1">
                <select aria-label="역할" className={inputCls} value={r.role} onChange={(e) => setRow(i, { role: e.target.value as Role })}>
                  <option value="member">참여</option>
                  <option value="PI">책임</option>
                </select>
              </td>
              <td className="py-0.5 pr-1">
                <select
                  aria-label="재원"
                  className={inputCls}
                  value={r.fundType ?? ''}
                  onChange={(e) => setRow(i, { fundType: (e.target.value || undefined) as FundType | undefined })}
                >
                  <option value="">자동({autoFund})</option>
                  <option value="cash">현금</option>
                  <option value="inKind">현물</option>
                </select>
              </td>
              <td className="py-0.5 text-right">
                <button type="button" className="text-xs text-red-700 hover:underline" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                  삭제
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="text-xs text-slate-500">배정 없음 · 적용하면 이 칸이 비워짐</p>}
      {span && (
        <button
          type="button"
          className={cx(btn.base, btn.secondary, 'py-0.5 text-xs')}
          onClick={() => setRows([...rows, toRow(defaultAssignment(newId('asg'), props.person.id, props.project, 0)!, '')])}
        >
          + 배정 추가 (기간을 나눠 참여율이 바뀔 때)
        </button>
      )}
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

function toRow({ rate: _rate, ...a }: Assignment, rateText: string): Row {
  return { ...a, rateText };
}
