/**
 * [이 구성으로 과제 만들기] 확인 창 (개편 4차 G3, D68): 배정 제안을 채워 보여 주고, 사람·역할·참여율을 고친 뒤 [과제 만들기]를 눌러야 저장된다.
 * 만든 뒤에는 일반 과제와 같다: 사람마다 총 사업기간 참여율 배정 한 줄.
 */
import { useEffect, useRef, useState } from 'react';
import type { CapacityScenario, Dataset, Role } from '../../domain/types';
import type { FundKind } from '../../engine/fundKind';
import { reviewToProject, type ReviewPick, type ReviewResult } from '../../engine/projectReview';
import { appStore } from '../../store';
import { ErrorList } from '../components/inputs';
import { navStore } from '../nav';
import { RATE_HINT, readRateText, ROLE_LABEL } from '../sheet/model';
import { btn, cx, inputCls, newId } from '../util';
import { fmtBp } from './model';
import { fundWhy, judgeText, KIND_LABEL, sortReview } from './review';

interface Row {
  on: boolean;
  role: Role;
  rate: string;
  fund: FundKind;
}

export function ReviewCreateDialog(props: { dataset: Dataset; scenario: CapacityScenario; result: ReviewResult; onClose: () => void; onCreated: (message: string) => void }) {
  const { scenario, result, onClose } = props;
  const need = scenario.staffing?.kind === 'roles' ? scenario.staffing : undefined;
  const people = sortReview(result.persons).filter((p) => !p.reason);
  const minRate = (role: Role) => String((role === 'PI' ? need?.pi : need?.member)?.minRate || '');
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(
      people.map((p) => {
        const x = result.proposal?.find((y) => y.personId === p.personId);
        const role: Role = x?.role ?? (p.canMember ? 'member' : 'PI');
        return [p.personId, { on: x !== undefined, role, rate: x ? String(x.rate) : minRate(role), fund: p.fund }];
      }),
    ),
  );
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), []);
  const patch = (id: string, x: Partial<Row>) => setRows((cur) => ({ ...cur, [id]: { ...cur[id]!, ...x } }));

  const errors: string[] = scenario.name.trim() === '' ? ['과제명을 입력하세요'] : [];
  const warnings: string[] = [];
  const picks: ReviewPick[] = [];
  for (const p of people) {
    const x = rows[p.personId]!;
    if (!x.on) continue;
    const rate = readRateText(x.rate);
    if (typeof rate !== 'number') {
      errors.push(`${p.name}: 참여율을 입력하세요 (${RATE_HINT.split(' · ')[0]})`);
      continue;
    }
    picks.push({ personId: p.personId, role: x.role, rate, fund: x.fund });
    if (Math.round(rate * 100) > p.usableBp) warnings.push(`${p.name}: 투입 가능 ${fmtBp(p.usableBp)}를 넘음`);
    if (x.role === 'PI' && p.limit?.pi !== undefined) warnings.push(`${p.name}: 연구책임자로 정하면 책임 과제 ${p.limit.pi + 1}개`);
  }
  const chosen = Object.values(rows).filter((x) => x.on).length;

  const create = () => {
    const st = appStore.getState();
    const projectId = newId('project');
    const { project, assignments } = reviewToProject(st.dataset, scenario, picks, { projectId, newId: () => newId('assignment') });
    st.upsertProject(project);
    st.setAssignments((d) => [...d.assignments, ...assignments]);
    props.onCreated(`과제를 만들었습니다: ${project.name} · 배정 ${assignments.length}건`);
    navStore.getState().openPanel({ kind: 'project', id: projectId });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/20 py-12" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label="과제 만들기" className="w-[52rem] max-w-[95vw] space-y-3 rounded-2xl bg-white p-5 text-sm shadow-xl" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div>
          <h2 className="text-lg font-bold">{scenario.name.trim() || '(과제명 없음)'}</h2>
          <p className="text-[13px] text-slate-600">
            {scenario.start}~{scenario.end} · {scenario.countsTowardLimit ? '3책5공 산입' : '3책5공 미산입'} · 누르기 전에는 저장하지 않음
          </p>
        </div>
        {!result.proposal && <p className="text-[13px] text-orange-700">{result.verdict ? '필요 인력을 다 채울 수 없어 제안이 없음 · 배정할 사람을 직접 고르세요' : '배정할 사람을 고르세요'}</p>}
        <div className="max-h-[50vh] overflow-auto rounded-lg border border-sage-200">
          <table className="w-full" aria-label="배정할 사람">
            <thead className="sticky top-0 bg-sage-50 text-left text-[13px] text-slate-600">
              <tr>
                <th className="px-3 py-1.5 font-medium">이름</th>
                <th className="px-3 py-1.5 font-medium">역할</th>
                <th className="px-3 py-1.5 font-medium">참여율</th>
                <th className="px-3 py-1.5 font-medium">지급구분</th>
                <th className="px-3 py-1.5 font-medium">투입 가능</th>
                <th className="px-3 py-1.5 font-medium">판정</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p, i) => {
                const x = rows[p.personId]!;
                return (
                  <tr key={p.personId} className={cx('border-t border-sage-100', !x.on && 'text-slate-500')}>
                    <td className="px-3 py-1">
                      <label className="flex items-center gap-1.5">
                        <input type="checkbox" {...(i === 0 ? { 'data-autofocus': true } : {})} aria-label={`${p.name} 배정`} checked={x.on} onChange={(e) => patch(p.personId, { on: e.target.checked })} />
                        {p.name}
                      </label>
                    </td>
                    <td className="px-3 py-1">
                      <select
                        aria-label={`${p.name} 역할`}
                        className={inputCls}
                        value={x.role}
                        disabled={!x.on}
                        onChange={(e) => {
                          const role = e.target.value as Role;
                          // 참여율을 직접 고치지 않았으면 새 역할의 최소 참여율로
                          patch(p.personId, { role, ...(x.rate === minRate(x.role) ? { rate: minRate(role) } : {}) });
                        }}
                      >
                        {(Object.keys(ROLE_LABEL) as Role[]).map((k) => (
                          <option key={k} value={k}>
                            {ROLE_LABEL[k]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-1 whitespace-nowrap">
                      <input aria-label={`${p.name} 참여율`} inputMode="decimal" className={cx(inputCls, 'w-16 text-right tabular-nums')} disabled={!x.on} value={x.rate} onChange={(e) => patch(p.personId, { rate: e.target.value })} /> %
                    </td>
                    <td className="px-3 py-1">
                      <select aria-label={`${p.name} 지급구분`} className={inputCls} value={x.fund} disabled={!x.on || !p.canCash} title={fundWhy(p)} onChange={(e) => patch(p.personId, { fund: e.target.value as FundKind })}>
                        <option value="cash">{KIND_LABEL.cash}</option>
                        <option value="inKind">{KIND_LABEL.inKind}</option>
                      </select>
                    </td>
                    <td className="px-3 py-1 tabular-nums">{fmtBp(p.usableBp)}</td>
                    <td className="px-3 py-1 text-[13px]">{judgeText(p, scenario)}</td>
                  </tr>
                );
              })}
              {people.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-2 text-slate-500">
                    참여할 수 있는 사람 없음 · 과제만 만듦
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <ErrorList errors={errors} />
        {warnings.length > 0 && (
          <ul data-testid="create-warnings" className="list-disc pl-5 text-[13px] text-orange-700">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-slate-600">
            {chosen === 0 ? '배정 없이 과제만 만듦' : `배정 ${chosen}명 · 총 사업기간 참여율로 저장`} · 과제번호 등은 만든 뒤 과제 정보에서 입력
          </span>
          <button type="button" className={cx(btn.base, btn.secondary, 'ml-auto')} onClick={onClose}>
            취소
          </button>
          <button type="button" className={cx(btn.base, btn.primary)} disabled={errors.length > 0} onClick={create}>
            과제 만들기
          </button>
        </div>
      </div>
    </div>
  );
}
