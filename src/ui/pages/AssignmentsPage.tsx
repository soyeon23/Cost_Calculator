import { useEffect, useState } from 'react';
import type { Assignment, FundType, Issue, Person, Project, Role } from '../../domain/types';
import { assignmentSchema } from '../../domain/schema';
import { useApp } from '../../store';
import { btn, cx, getReport, inputCls, newId } from '../util';
import { zodMessages } from '../zodMessages';
import { focusRing, scrollToElement, useNav } from '../nav';

const FIELD_LABELS: Record<string, string> = { rate: '참여율', start: '시작월', end: '종료월', role: '역할' };

export function AssignmentsPage() {
  const dataset = useApp((s) => s.dataset);
  const upsertAssignment = useApp((s) => s.upsertAssignment);
  const deleteAssignment = useApp((s) => s.deleteAssignment);
  const { persons, projects, assignments, externalParticipations } = dataset;
  const externalCount = (personId: string) => externalParticipations.filter((x) => x.personId === personId).length;
  const result = getReport(dataset);
  const focus = useNav((s) => s.focus);

  useEffect(() => {
    if (focus?.kind === 'assignment') scrollToElement(`assign-${focus.id}`);
    if (focus?.kind === 'personRow') scrollToElement(`assign-row-${focus.id}`);
  }, [focus?.seq, focus?.kind, focus?.id]);
  const issues = result.ok ? result.report.issues : [];

  if (persons.length === 0 || projects.length === 0) {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">참여 배정</h2>
        <p className="rounded-md border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          인력과 과제를 먼저 1개 이상 등록 필요 (현재 인력 {persons.length}명 · 과제 {projects.length}개)
        </p>
      </div>
    );
  }

  const addAssignment = (person: Person, project: Project) => {
    const sorted = [...project.periods].sort((a, b) => a.year - b.year);
    upsertAssignment({
      id: newId('assign'),
      personId: person.id,
      projectId: project.id,
      role: 'member',
      start: sorted[0]?.start ?? '',
      end: sorted.at(-1)?.end ?? '',
      rate: 0,
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">참여 배정</h2>
        <ul className="mt-1 list-disc pl-5 text-xs text-slate-500">
          <li>행 = 인력, 열 = 과제 · 한 칸에 기간이 다른 배정 여러 건 입력 가능</li>
          <li>입력 즉시 반영 · 형식이 맞지 않는 값은 반영하지 않고 빨간 글씨로 표시</li>
          <li>재원 '자동' = 인력 구분 기준 (기존 인력 → 현물, 신규 채용 → 현금)</li>
        </ul>
      </div>
      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
        <table className="text-sm">
          <thead className="bg-slate-50 text-left text-slate-600">
            <tr>
              <th className="sticky left-0 z-10 min-w-36 bg-slate-50 px-3 py-2">인력 \ 과제</th>
              {projects.map((p) => {
                const sorted = [...p.periods].sort((a, b) => a.year - b.year);
                return (
                  <th key={p.id} className="min-w-80 px-3 py-2 align-top">
                    <div className="font-semibold text-slate-800">{p.name || '(과제명 없음)'}</div>
                    <div className="text-xs font-normal tabular-nums">
                      {p.code} · {sorted[0]?.start} ~ {sorted.at(-1)?.end}
                    </div>
                    {!p.countsTowardLimit && <div className="text-xs font-normal text-amber-700">3책5공 미산입</div>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {persons.map((person) => {
              const rateOver = issues.filter((i) => i.code === 'RATE_OVER' && i.personId === person.id).length;
              const personWarn = issues.filter(
                (i) => (i.code === 'CONCURRENT_OVER' || i.code === 'PI_OVER') && i.personId === person.id,
              ).length;
              return (
                <tr
                  key={person.id}
                  id={`assign-row-${person.id}`}
                  className={cx(
                    'border-t border-slate-200 align-top',
                    focus?.kind === 'personRow' && focus.id === person.id && 'bg-blue-50 outline-2 outline-blue-500',
                  )}
                >
                  <th className="sticky left-0 z-10 bg-white px-3 py-2 text-left font-normal">
                    <div className="font-medium">{person.name}</div>
                    <div className="text-xs text-slate-500">{person.position}</div>
                    {person.resignDate && <div className="mt-1 text-xs text-slate-600">퇴사 {person.resignDate}</div>}
                    {person.leaves.map((l, k) => (
                      <div key={k} className="text-xs text-slate-600 tabular-nums">
                        {l.type} {l.start}~{l.end}
                      </div>
                    ))}
                    {externalCount(person.id) > 0 && (
                      <div className="text-xs text-slate-600">외부 과제 {externalCount(person.id)}건 (참여율 검증 포함)</div>
                    )}
                    {rateOver > 0 && (
                      <div className="mt-1 text-xs font-medium text-red-700">참여율 초과 {rateOver}개월</div>
                    )}
                    {personWarn > 0 && <div className="mt-1 text-xs text-amber-700">과제 수 경고 {personWarn}건</div>}
                  </th>
                  {projects.map((project) => {
                    const cell = assignments.filter((a) => a.personId === person.id && a.projectId === project.id);
                    return (
                      <td key={project.id} className="space-y-2 px-3 py-2">
                        {cell.map((a) => (
                          <AssignmentEditor
                            key={a.id}
                            assignment={a}
                            focused={focus?.kind === 'assignment' && focus.id === a.id}
                            issues={issues.filter((i) => i.assignmentId === a.id)}
                            onCommit={upsertAssignment}
                            onDelete={() => {
                              if (window.confirm(`${person.name} · ${project.name} 배정을 삭제할까요?`)) deleteAssignment(a.id);
                            }}
                          />
                        ))}
                        <button className={btn.link} onClick={() => addAssignment(person, project)}>
                          + 배정
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface EditorDraft {
  rate: string;
  start: string;
  end: string;
  role: Role;
  fund: '' | FundType;
}

function AssignmentEditor(props: {
  assignment: Assignment;
  focused: boolean;
  issues: Issue[];
  onCommit: (a: Assignment) => void;
  onDelete: () => void;
}) {
  const a = props.assignment;
  const [d, setD] = useState<EditorDraft>({
    rate: String(a.rate),
    start: a.start,
    end: a.end,
    role: a.role,
    fund: a.fundType ?? '',
  });
  const [errors, setErrors] = useState<string[]>([]);

  const change = (patch: Partial<EditorDraft>) => {
    const next = { ...d, ...patch };
    setD(next);
    const candidate: Assignment = {
      id: a.id,
      personId: a.personId,
      projectId: a.projectId,
      role: next.role,
      start: next.start,
      end: next.end,
      rate: next.rate.trim() === '' ? Number.NaN : Number(next.rate),
      ...(next.fund ? { fundType: next.fund } : {}),
    };
    const result = assignmentSchema.safeParse(candidate);
    if (result.success) {
      setErrors([]);
      props.onCommit(result.data);
    } else {
      setErrors(zodMessages(result.error, FIELD_LABELS));
    }
  };

  const hasError = errors.length > 0 || props.issues.some((i) => i.level === 'error');

  return (
    <div
      id={`assign-${a.id}`}
      className={cx(
        'space-y-1.5 rounded-md border p-2',
        hasError ? 'border-red-300 bg-red-50/50' : 'border-slate-200',
        props.focused && focusRing,
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          inputMode="decimal"
          aria-label="참여율"
          className={cx(inputCls, 'w-20 text-right')}
          value={d.rate}
          onChange={(e) => change({ rate: e.target.value })}
        />
        <span className="text-slate-500">%</span>
        <select
          aria-label="역할"
          className={inputCls}
          value={d.role}
          onChange={(e) => change({ role: e.target.value as Role })}
        >
          <option value="member">참여</option>
          <option value="PI">책임</option>
        </select>
        <select
          aria-label="재원"
          className={inputCls}
          value={d.fund}
          onChange={(e) => change({ fund: e.target.value as EditorDraft['fund'] })}
        >
          <option value="">재원 자동</option>
          <option value="cash">현금</option>
          <option value="inKind">현물</option>
        </select>
        <button className="ml-auto text-xs text-red-700 hover:underline" onClick={props.onDelete}>
          삭제
        </button>
      </div>
      <div className="flex items-center gap-1.5">
        <input
          type="month"
          aria-label="시작월"
          className={cx(inputCls, 'w-36')}
          value={d.start}
          onChange={(e) => change({ start: e.target.value })}
        />
        <span className="text-slate-500">~</span>
        <input
          type="month"
          aria-label="종료월"
          className={cx(inputCls, 'w-36')}
          value={d.end}
          onChange={(e) => change({ end: e.target.value })}
        />
      </div>
      {errors.length > 0 && (
        <ul className="text-xs text-red-700">
          {errors.map((e) => (
            <li key={e}>입력 오류 · {e}</li>
          ))}
        </ul>
      )}
      {props.issues.length > 0 && (
        <ul className="space-y-0.5 text-xs">
          {props.issues.map((i, k) => (
            <li
              key={k}
              className={i.level === 'error' ? 'text-red-700' : i.level === 'warning' ? 'text-amber-700' : 'text-sky-700'}
            >
              {i.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
