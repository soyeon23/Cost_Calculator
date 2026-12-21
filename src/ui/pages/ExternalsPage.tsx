import { useEffect, useState } from 'react';
import type { ExternalParticipation, Issue, Person, Role } from '../../domain/types';
import { externalParticipationSchema } from '../../domain/schema';
import { indexToYm, ymToIndex } from '../../domain/yearMonth';
import { useApp } from '../../store';
import { btn, cx, getReport, inputCls, newId } from '../util';
import { zodMessages } from '../zodMessages';
import { scrollToElement, useNav } from '../nav';

const FIELD_LABELS: Record<string, string> = {
  personId: '인력',
  title: '과제명',
  organization: '기관',
  role: '역할',
  start: '시작월',
  end: '종료월',
  rate: '참여율',
};

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export function ExternalsPage() {
  const dataset = useApp((s) => s.dataset);
  const upsertExternal = useApp((s) => s.upsertExternal);
  const deleteExternal = useApp((s) => s.deleteExternal);
  const { persons, externalParticipations } = dataset;
  const result = getReport(dataset);
  const issues = result.ok ? result.report.issues : [];
  const focus = useNav((s) => s.focus);

  useEffect(() => {
    if (focus?.kind === 'external') scrollToElement(`ext-row-${focus.id}`);
  }, [focus?.seq, focus?.kind, focus?.id]);

  const add = () => {
    const start = thisMonth();
    upsertExternal({
      id: newId('ext'),
      personId: persons[0]!.id,
      title: '',
      organization: '',
      role: 'member',
      start,
      end: indexToYm(ymToIndex(start) + 11),
      rate: 0,
    });
  };

  const personOrder = new Map(persons.map((p, i) => [p.id, i]));
  const rows = [...externalParticipations].sort(
    (a, b) => (personOrder.get(a.personId) ?? 0) - (personOrder.get(b.personId) ?? 0),
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">외부 참여 과제</h2>
          <ul className="mt-1 list-disc pl-5 text-xs text-slate-500">
            <li>다른 기관(대학·연구소 등) 과제 참여 입력 · 금액은 계산하지 않음</li>
            <li>참여율 합계·동시수행 과제 수·책임자 과제 수 검증에만 반영 (참여율 0%는 과제 수 제외)</li>
            <li>입력 즉시 반영 · 형식이 맞지 않는 값은 반영하지 않고 빨간 글씨로 표시</li>
          </ul>
        </div>
        <button className={cx(btn.base, btn.primary)} onClick={add} disabled={persons.length === 0}>
          + 외부 과제 추가
        </button>
      </div>

      {persons.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          인력을 먼저 1명 이상 등록 필요
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          등록된 외부 참여 과제 없음
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-2">인력</th>
                <th className="px-3 py-2">과제명</th>
                <th className="px-3 py-2">기관</th>
                <th className="px-3 py-2">역할</th>
                <th className="px-3 py-2">기간</th>
                <th className="px-3 py-2">참여율</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <ExternalRow
                  key={x.id}
                  external={x}
                  focused={focus?.kind === 'external' && focus.id === x.id}
                  persons={persons}
                  issues={issues.filter(
                    (i) => i.externalId === x.id || (i.code === 'RATE_OVER' && i.personId === x.personId && inRange(i, x)),
                  )}
                  onCommit={upsertExternal}
                  onDelete={() => {
                    if (window.confirm(`외부 과제 '${x.title || '이름 없음'}'을(를) 삭제할까요?`)) deleteExternal(x.id);
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const inRange = (i: Issue, x: ExternalParticipation) => i.month !== undefined && x.start <= i.month && i.month <= x.end;

interface RowDraft {
  personId: string;
  title: string;
  organization: string;
  role: Role;
  start: string;
  end: string;
  rate: string;
}

function ExternalRow(props: {
  external: ExternalParticipation;
  focused: boolean;
  persons: Person[];
  issues: Issue[];
  onCommit: (x: ExternalParticipation) => void;
  onDelete: () => void;
}) {
  const x = props.external;
  const [d, setD] = useState<RowDraft>({ ...x, rate: String(x.rate) });
  const [errors, setErrors] = useState<string[]>([]);

  const change = (patch: Partial<RowDraft>) => {
    const next = { ...d, ...patch };
    setD(next);
    const result = externalParticipationSchema.safeParse({
      id: x.id,
      ...next,
      rate: next.rate.trim() === '' ? Number.NaN : Number(next.rate),
    });
    if (result.success) {
      setErrors([]);
      props.onCommit(result.data);
    } else {
      setErrors(zodMessages(result.error, FIELD_LABELS));
    }
  };

  const rateOverMonths = props.issues.filter((i) => i.code === 'RATE_OVER').length;
  const otherIssues = props.issues.filter((i) => i.code !== 'RATE_OVER');

  return (
    <>
      <tr
        id={`ext-row-${x.id}`}
        className={cx(
          'border-t border-slate-100 align-top',
          (errors.length > 0 || rateOverMonths > 0) && 'bg-red-50/50',
          props.focused && 'outline-2 outline-blue-500',
        )}
      >
        <td className="px-3 py-2">
          <select
            aria-label="인력"
            className={inputCls}
            value={d.personId}
            onChange={(e) => change({ personId: e.target.value })}
          >
            {props.persons.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </td>
        <td className="px-3 py-2">
          <input
            aria-label="과제명"
            className={cx(inputCls, 'w-48')}
            value={d.title}
            onChange={(e) => change({ title: e.target.value })}
          />
        </td>
        <td className="px-3 py-2">
          <input
            aria-label="기관"
            className={cx(inputCls, 'w-44')}
            value={d.organization}
            onChange={(e) => change({ organization: e.target.value })}
          />
        </td>
        <td className="px-3 py-2">
          <select aria-label="역할" className={inputCls} value={d.role} onChange={(e) => change({ role: e.target.value as Role })}>
            <option value="member">참여</option>
            <option value="PI">책임</option>
          </select>
        </td>
        <td className="px-3 py-2 whitespace-nowrap">
          <input
            type="month"
            aria-label="시작월"
            className={cx(inputCls, 'w-36')}
            value={d.start}
            onChange={(e) => change({ start: e.target.value })}
          />
          <span className="mx-1 text-slate-500">~</span>
          <input
            type="month"
            aria-label="종료월"
            className={cx(inputCls, 'w-36')}
            value={d.end}
            onChange={(e) => change({ end: e.target.value })}
          />
        </td>
        <td className="px-3 py-2 whitespace-nowrap">
          <input
            inputMode="decimal"
            aria-label="참여율"
            className={cx(inputCls, 'w-20 text-right')}
            value={d.rate}
            onChange={(e) => change({ rate: e.target.value })}
          />
          <span className="ml-1 text-slate-500">%</span>
        </td>
        <td className="px-3 py-2 text-right">
          <button className="text-sm text-red-700 hover:underline" onClick={props.onDelete}>
            삭제
          </button>
        </td>
      </tr>
      {(errors.length > 0 || rateOverMonths > 0 || otherIssues.length > 0) && (
        <tr>
          <td colSpan={7} className="px-3 pb-2 text-xs">
            {errors.map((e) => (
              <div key={e} className="text-red-700">
                입력 오류 · {e}
              </div>
            ))}
            {rateOverMonths > 0 && (
              <div className="text-red-700">이 기간 중 해당 인력의 참여율 합계 초과 {rateOverMonths}개월 (내부 배정 포함)</div>
            )}
            {otherIssues.map((i, k) => (
              <div key={k} className={i.level === 'error' ? 'text-red-700' : i.level === 'warning' ? 'text-amber-700' : 'text-sky-700'}>
                {i.message}
              </div>
            ))}
          </td>
        </tr>
      )}
    </>
  );
}
