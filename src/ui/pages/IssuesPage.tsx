/**
 * 검증 목록: 사람별로 묶어 언제·무엇이·고칠 방법을 한 줄씩 (issueGroups.ts, D103). 수준·코드·인력·과제로 거르고, 누르면 원인을 고칠 입력 화면으로 이동.
 */
import { useEffect, useState } from 'react';
import type { Issue, IssueCode, IssueLevel } from '../../domain/types';
import { specialistCandidates, toSpecialist, unifyFund } from '../../engine/fundKind';
import { mainFundSource } from '../../engine/pairRate';
import { FUND_SOURCE_LABEL } from '../../engine/suggest';
import { appStore, useApp, useSettlement } from '../../store';
import { InfoTip } from '../components/HintTag';
import { issueTarget, useNav } from '../nav';
import { visibleIssues } from '../settlement';
import { groupIssues } from './issueGroups';
import { btn, cx, getReport, inputCls, ISSUE_LABEL, LEVEL_BADGE } from '../util';

const LEVEL_LABEL: Record<IssueLevel, string> = { error: '오류', warning: '경고', info: '참고' };
const LEVEL_STYLE = LEVEL_BADGE;
const LEVEL_ORDER: IssueLevel[] = ['error', 'warning', 'info'];

export function IssuesPage() {
  const dataset = useApp((s) => s.dataset);
  const settlement = useSettlement();
  const presetLevel = useNav((s) => s.issueLevel);
  const result = getReport(dataset);
  const [level, setLevel] = useState<IssueLevel | ''>(presetLevel ?? '');
  const [code, setCode] = useState<IssueCode | ''>('');
  const [personId, setPersonId] = useState('');
  const [projectId, setProjectId] = useState('');

  // 다른 화면에서 수준을 지정해 이동해 오면 반영
  useEffect(() => {
    if (presetLevel) setLevel(presetLevel);
  }, [presetLevel]);

  if (!result.ok) return <p className="text-red-700">계산 오류: {result.message}</p>;
  const r = { ...result.report, issues: visibleIssues(result.report.issues, settlement) };

  const personName = new Map(dataset.persons.map((p) => [p.id, p.name]));
  const projectName = new Map(dataset.projects.map((p) => [p.id, p.name]));
  const rateAt = new Map(r.personMonths.map((x) => [`${x.personId}|${x.month}`, x]));

  /** 인력·월 단위 항목(과제 id 없음)은 그 달 해당 과제에 참여했으면 과제 필터에 포함 */
  const matchesProject = (i: Issue) => {
    if (!projectId) return true;
    if (i.projectId) return i.projectId === projectId;
    if (i.personId && i.month) {
      return rateAt.get(`${i.personId}|${i.month}`)?.items.some((it) => it.kind === 'project' && it.id === projectId) ?? false;
    }
    return false;
  };

  /** 섞인 지급구분을 가장 긴 기간의 재원으로 (D78) */
  const unify = (person: string, project: string) => {
    const to = FUND_SOURCE_LABEL[mainFundSource(dataset.assignments.filter((a) => a.personId === person && a.projectId === project))];
    if (!window.confirm(`${personName.get(person)} · ${projectName.get(project)}의 지급구분을 하나로 맞출까요?\n\n- 맞출 값: ${to} (가장 긴 기간 기준)\n- 참여율과 기간은 그대로`)) return;
    appStore.getState().update((d) => ({ ...d, assignments: unifyFund(d, person, project) }));
  };

  /** 신고한 회사의 '현금-중앙행정기관 인정' 배정을 한꺼번에 (D79) */
  const specialist = r.issues.filter((i) => i.code === 'SPECIALIST_AVAILABLE');
  const changeAll = () => {
    const names = specialist.map((i) => `${personName.get(i.personId!)} · ${projectName.get(i.projectId!)}`);
    const list = names.slice(0, 8).map((x) => `  ${x}`).join('\n') + (names.length > 8 ? `\n  외 ${names.length - 8}건` : '');
    if (
      !window.confirm(
        `${names.length}건(배정 ${specialistCandidates(dataset).length}줄)을 '${FUND_SOURCE_LABEL.cashSpecialist}'로 바꿀까요?\n\n${list}\n\n- 거르기와 관계없이 모두 바꿈\n- 중앙행정기관의 인정을 실제로 받은 배정이 있으면 취소하고 하나씩 고치세요\n- 참여율·기간·금액은 그대로`,
      )
    )
      return;
    appStore.getState().update((d) => ({ ...d, assignments: toSpecialist(d) }));
  };

  const filtered = r.issues.filter(
    (i) =>
      (!level || i.level === level) &&
      (!code || i.code === code) &&
      (!personId || i.personId === personId) &&
      matchesProject(i),
  );
  const groups = groupIssues(dataset, r.personMonths, filtered);
  const lineCount = groups.reduce((n, g) => n + g.lines.length, 0);
  const people = groups.filter((g) => g.personId).length;
  const others = groups.length - people;
  const allLines = groupIssues(dataset, r.personMonths, r.issues).flatMap((g) => g.lines);
  const codesPresent = [...new Set(r.issues.map((i) => i.code))];

  const reset = () => {
    setLevel('');
    setCode('');
    setPersonId('');
    setProjectId('');
  };

  return (
    <div className="space-y-2">
      <div>
        <p className="mt-1 text-xs text-slate-500">{settlement ? '항목을 누르면 계산기에서 고칠 칸·행·패널로 이동' : '항목을 누르면 고칠 곳으로 이동 · 급여 정산 항목은 설정에서 기능을 켜면 보임'}</p>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-md border border-slate-200 bg-white p-2 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-600">수준</span>
          <select className={inputCls} value={level} onChange={(e) => setLevel(e.target.value as IssueLevel | '')}>
            <option value="">전체</option>
            {LEVEL_ORDER.map((l) => (
              <option key={l} value={l}>
                {LEVEL_LABEL[l]} ({allLines.filter((x) => x.level === l).length})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-600">코드</span>
          <select className={inputCls} value={code} onChange={(e) => setCode(e.target.value as IssueCode | '')}>
            <option value="">전체</option>
            {codesPresent.map((c) => (
              <option key={c} value={c}>
                {ISSUE_LABEL[c]} ({c})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-600">인력</span>
          <select className={inputCls} value={personId} onChange={(e) => setPersonId(e.target.value)}>
            <option value="">전체</option>
            {dataset.persons.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-600">과제</span>
          <select className={inputCls} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">전체</option>
            {dataset.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <button className="text-sm text-brand-700 hover:underline" onClick={reset}>
          필터 초기화
        </button>
        <span className="ml-auto inline-flex items-center gap-1 text-[13px] text-slate-600 tabular-nums" data-testid="issues-count">
          {[people > 0 && `사람 ${people}명`, others > 0 && `과제 ${others}개`].filter(Boolean).join(' · ')}
          {groups.length > 0 && ' · '}문제 {lineCount}개
          <InfoTip label="문제 수 설명" hint={`이어지는 달의 같은 문제는 한 줄로 묶음\n달마다 1건으로 세면 ${filtered.length}건 (엑셀 '검증결과' 시트와 같은 방식)`} />
        </span>
      </div>

      {specialist.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-700" data-testid="specialist-available">
          전문연구사업자 신고 상태 — {FUND_SOURCE_LABEL.cashSpecialist}로 바꿀 수 있음 · {specialist.length}건
          <button type="button" className={cx(btn.base, btn.secondary)} onClick={changeAll}>
            일괄 변경
          </button>
        </p>
      )}

      {filtered.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          {r.issues.length === 0 ? '검증 항목 없음' : '조건에 맞는 항목 없음'}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-sage-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-1.5 font-medium">누구</th>
                <th className="px-2 py-1.5 font-medium">수준</th>
                <th className="px-2 py-1.5 font-medium">언제</th>
                <th className="px-2 py-1.5 font-medium">무엇이</th>
                <th className="px-2 py-1.5 font-medium">고칠 방법</th>
                <th className="px-2 py-1.5 font-medium">이동</th>
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.key} data-testid={`issues-${g.personId ?? g.projectId ?? 'etc'}`}>
              {g.lines.map((x, k) => {
                const i = x.issues[0]!;
                const target = issueTarget(i, (id) => dataset.assignments.find((a) => a.id === id)?.personId);
                const go = () => target?.go();
                return (
                  <tr
                    key={k}
                    data-testid="issue-line"
                    onClick={go}
                    className={cx('align-top', k === 0 ? 'border-t border-slate-300' : 'border-t border-slate-100', target && 'cursor-pointer hover:bg-brand-50')}
                  >
                    {k === 0 && (
                      <th scope="rowgroup" rowSpan={g.lines.length} className="bg-white px-3 py-1.5 text-left font-semibold">
                        {g.personId ? personName.get(g.personId) || '(이름 없음)' : g.projectId ? projectName.get(g.projectId) : '회사'}
                      </th>
                    )}
                    <td className="px-2 py-1.5">
                      <span className={cx('rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap', LEVEL_STYLE[x.level])}>{LEVEL_LABEL[x.level]}</span>
                    </td>
                    <td className="px-2 py-1.5 tabular-nums whitespace-nowrap">{x.when || '—'}</td>
                    <td className="px-2 py-1.5">
                      {x.what}
                      {g.personId && i.projectId && <span className="block text-[13px] text-slate-500">{projectName.get(i.projectId)}</span>}
                    </td>
                    <td className="px-2 py-1.5 font-medium text-slate-900">{x.fix ?? <span className="font-normal text-slate-500">고칠 것 없음</span>}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {target ? (
                        <button
                          className="text-brand-700 hover:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            go();
                          }}
                        >
                          {target.label} →
                        </button>
                      ) : (
                        '—'
                      )}
                      {i.code === 'FUND_MIXED_IN_PROJECT' && (
                        <button
                          className="ml-3 text-brand-700 hover:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            unify(i.personId!, i.projectId!);
                          }}
                        >
                          하나로 맞추기
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </div>
  );
}
