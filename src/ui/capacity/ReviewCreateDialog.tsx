/**
 * [이 구성으로 과제 만들기] 확인 창 (개편 4차 G3, D68): 배정 제안을 채워 보여 주고, 사람·역할·참여율을 고친 뒤 [과제 만들기]를 눌러야 저장된다.
 * 만든 뒤에는 일반 과제와 같다: 사람마다 총 사업기간 참여율 배정 한 줄.
 * '가정으로 포함'을 켤 때도 같은 창을 쓴다(mode = 'assume', D80): 정한 값을 검토안에 고정할 뿐 실제 과제는 만들지 않는다.
 */
import { useEffect, useRef, useState } from 'react';
import type { CapacityScenario, Dataset, Role } from '../../domain/types';
import type { FundKind } from '../../engine/fundKind';
import { reviewToProject, type ReviewPick, type ReviewResult } from '../../engine/projectReview';
import { appStore } from '../../store';
import { applyTail, defaultTailPerson, tailsOf } from '../../engine/fundAdjust';
import { FUND_TONE, FundChip, fundSelectCls } from '../components/Fund';
import { InfoTip } from '../components/HintTag';
import { ErrorList } from '../components/inputs';
import { navStore } from '../nav';
import { RATE_HINT, readRateText, ROLE_LABEL } from '../sheet/model';
import { btn, cx, fmtWon, inputCls, newId } from '../util';
import { fmtBp } from './model';
import { fundWhy, judgeText, KIND_LABEL, sortReview, verdictText } from './review';

const TAIL_HINT = '고른 사람의 금액에 남은 금액을 더해 목표와 정확히 맞춤\n배정 참여율은 그대로 두고 금액과 최종 참여율만 바뀜\n기간 전체 목표면 그 사람의 마지막 연차, 연차별 목표면 모자란 연차에 더함';

interface Row {
  on: boolean;
  role: Role;
  rate: string;
  /** 연차별 목표로 연차마다 다른 제안이면 연차 칸 (빈칸 = 그 연차 미참여, D81) */
  years?: Record<number, string>;
  fund: FundKind;
}

export function ReviewCreateDialog(props: { dataset: Dataset; scenario: CapacityScenario; result: ReviewResult; mode?: 'create' | 'assume'; onClose: () => void; onCreated: (message: string) => void }) {
  const { scenario, result, onClose } = props;
  const assume = props.mode === 'assume';
  // 가정으로 포함한 검토안으로 과제를 만들면 고정해 둔 값부터 (지금 저장된 값. 열어 둔 입력은 옛 값일 수 있음)
  const fixed = assume ? undefined : props.dataset.capacityScenarios?.find((s) => s.id === scenario.id)?.assumed;
  const initial = fixed ?? result.proposal;
  const need = scenario.staffing?.kind === 'roles' ? scenario.staffing : undefined;
  // 최소 참여율에 못 미쳐도 직접 넣어 배정한 사람은 제안에 있음 (D84)
  const direct = (id: string) => result.proposal?.some((x) => x.personId === id) ?? false;
  const people = sortReview(result.persons).filter((p) => !p.reason || direct(p.personId));
  const minRate = (role: Role) => String((role === 'PI' ? need?.pi : need?.member)?.minRate || '');
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(
      people.map((p) => {
        const x = initial?.find((y) => y.personId === p.personId);
        const role: Role = x?.role ?? (p.canMember ? 'member' : 'PI');
        return [p.personId, { on: x !== undefined, role, rate: x ? String(x.rate) : minRate(role), ...(x?.years ? { years: Object.fromEntries(p.byYear.map((y) => [y.year, String(x.years![y.year] ?? '')])) } : {}), fund: p.canCash ? (x?.fund ?? p.fund) : p.fund }];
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
    const over = (rate: number, max: { usableBp: number; assignBp: number }, label: string) => {
      const bp = Math.round(rate * 100);
      if (bp > max.usableBp) warnings.push(`${label}: 투입 가능 ${fmtBp(max.usableBp)}를 넘음`);
      else if (bp > max.assignBp) warnings.push(`${label}: 이번 배정 최대 ${fmtBp(max.assignBp)}를 넘음`);
    };
    const texts = x.years ? p.byYear.map((y) => ({ y, text: x.years![y.year] ?? '' })).filter((t) => t.text.trim() !== '') : [];
    const read = (x.years ? texts.map((t) => t.text) : [x.rate]).map(readRateText);
    const rates = read.filter((r) => typeof r === 'number');
    if (rates.length === 0 || rates.length < read.length) {
      errors.push(`${p.name}: 참여율을 입력하세요 (${RATE_HINT.split(' · ')[0]})`);
      continue;
    }
    picks.push({ personId: p.personId, role: x.role, rate: Math.max(...rates), ...(x.years ? { years: Object.fromEntries(texts.map((t, i) => [t.y.year, rates[i]!])) } : {}), fund: x.fund });
    if (x.years) texts.forEach((t, i) => over(rates[i]!, t.y, `${p.name} ${t.y.year}차`));
    else over(rates[0]!, p, p.name);
    if (x.role === 'PI' && p.limit?.pi !== undefined) warnings.push(`${p.name}: 연구책임자로 정하면 책임 과제 ${p.limit.pi + 1}개`);
  }
  const chosen = Object.values(rows).filter((x) => x.on).length;
  if (picks.filter((x) => x.role === 'PI').length > 1) errors.push('연구책임자는 과제당 1명 · 한 명만 남기세요');
  if (assume && chosen === 0) errors.push('가정에 넣을 사람을 고르세요');
  const lost = fixed?.filter((x) => !people.some((p) => p.personId === x.personId)) ?? [];
  if (lost.length > 0) warnings.push(`가정에 넣었던 ${lost.map((x) => props.dataset.persons.find((p) => p.id === x.personId)?.name ?? '지운 사람').join(', ')}: 지금은 넣을 수 없어 뺌`);
  const title = assume ? '가정으로 포함' : '과제 만들기';

  // 끝자리 조정 (D96): 지금 고른 사람·참여율로 만들 과제에서 목표 대비 남은 금액
  const [adjust, setAdjust] = useState<Partial<Record<FundKind, string>>>({}); // '' = 조정 안 함, 없으면 기본값
  const tail = (() => {
    if (assume || errors.length > 0 || picks.length === 0) return undefined;
    let n = 0;
    const built = reviewToProject(props.dataset, scenario, picks, { projectId: 'tail-preview', newId: () => `tail-${n++}` });
    const tails = tailsOf(props.dataset, scenario, built);
    const chosen: Partial<Record<FundKind, string>> = {};
    for (const t of tails) {
      const own = adjust[t.kind];
      const id = own === '' || (own !== undefined && t.personIds.includes(own)) ? own : defaultTailPerson(props.dataset, t, built);
      if (id && t.short > 0) chosen[t.kind] = id;
    }
    return { tails, chosen, result: applyTail(props.dataset, tails, built, chosen) };
  })();
  const nameOf = (id: string) => props.dataset.persons.find((p) => p.id === id)?.name ?? '';

  const create = () => {
    const st = appStore.getState();
    if (assume) {
      st.setAssumed(scenario.id, picks);
      props.onCreated(`가정으로 포함함: ${scenario.name} · ${picks.length}명 · 실제 과제·배정은 그대로`);
      return;
    }
    const projectId = newId('project');
    const built = reviewToProject(st.dataset, scenario, picks, { projectId, newId: () => newId('assignment') });
    const { assignments } = built;
    const { project } = applyTail(st.dataset, tail?.tails ?? [], built, tail?.chosen ?? {});
    st.upsertProject(project);
    st.setAssignments((d) => [...d.assignments, ...assignments]);
    st.setAssumed(scenario.id, undefined); // 실제 과제가 됐으므로 가정에서는 뺌
    props.onCreated(`과제를 만들었습니다: ${project.name} · 배정 ${assignments.length}건`);
    navStore.getState().openPanel({ kind: 'project', id: projectId });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/20 py-12" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className="w-[52rem] max-w-[95vw] space-y-3 rounded-2xl bg-white p-5 text-sm shadow-xl" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div>
          <h2 className="text-lg font-bold">{scenario.name.trim() || '(과제명 없음)'}</h2>
          <p className="text-[13px] text-slate-600">
            {scenario.start}~{scenario.end} · {scenario.countsTowardLimit ? '3책5공 산입' : '3책5공 미산입'} · 누르기 전에는 저장하지 않음
          </p>
          {assume && <p className="mt-1 text-[13px] text-slate-600">선정됐다고 가정하고 다른 검토안과 참여율 현황의 '가정 포함 보기'에 더함 · 아래 값으로 고정 · 실제 과제는 만들지 않음</p>}
        </div>
        {!result.proposal && <p className="text-[13px] text-orange-700">{result.verdict ? `${verdictText(result.verdict)} · 제안이 없어 배정할 사람을 직접 고르세요` : '배정할 사람을 고르세요'}</p>}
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
                      {x.years ? (
                        p.byYear.map((y) => (
                          <label key={y.year} className="flex items-center gap-1 text-[13px]">
                            {y.year}차
                            <input
                              aria-label={`${p.name} ${y.year}차 참여율`}
                              inputMode="decimal"
                              placeholder="·"
                              className={cx(inputCls, 'h-7 w-16 py-0 text-right tabular-nums')}
                              disabled={!x.on}
                              value={x.years![y.year] ?? ''}
                              onChange={(e) => patch(p.personId, { years: { ...x.years, [y.year]: e.target.value } })}
                            />
                            %
                          </label>
                        ))
                      ) : (
                        <>
                          <input aria-label={`${p.name} 참여율`} inputMode="decimal" className={cx(inputCls, 'w-16 text-right tabular-nums')} disabled={!x.on} value={x.rate} onChange={(e) => patch(p.personId, { rate: e.target.value })} /> %
                        </>
                      )}
                    </td>
                    <td className="px-3 py-1">
                      <select aria-label={`${p.name} 지급구분`} className={cx(inputCls, fundSelectCls(x.fund))} value={x.fund} disabled={!x.on || !p.canCash} title={fundWhy(p)} onChange={(e) => patch(p.personId, { fund: e.target.value as FundKind })}>
                        {(['cash', 'inKind'] as const).map((k) => (
                          <option key={k} value={k} className={FUND_TONE[k]}>
                            {KIND_LABEL[k]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-1 whitespace-nowrap tabular-nums">
                      {fmtBp(p.usableBp)}
                      {p.assignBp < p.usableBp && <span className="block text-xs text-slate-500">이번 최대 {fmtBp(p.assignBp)}</span>}
                    </td>
                    <td className="px-3 py-1 text-[13px]">{judgeText(p, scenario, direct(p.personId))}</td>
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
        {tail && tail.tails.length > 0 && (
          <div className="space-y-2 rounded-lg border border-sage-200 bg-sage-50/40 p-3" data-testid="tail">
            <p className="font-semibold">
              끝자리 조정 인원 <InfoTip label="끝자리 조정 설명" hint={TAIL_HINT} />
            </p>
            {tail.tails.map((t) => {
              const changes = tail.result.changes.filter((c) => c.kind === t.kind);
              const over = t.goals.filter((g) => g.gap < 0);
              // 최종 참여율이 그 연차의 투입 가능을 넘으면 알림 (월 참여율 점검은 실제 참여율로 하므로 막지는 않음)
              const beyond = changes.filter((c) => c.toBp > (people.find((p) => p.personId === c.personId)?.byYear.find((y) => y.year === c.year)?.usableBp ?? Infinity));
              return (
                <div key={t.kind} data-testid={`tail-${t.kind}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <FundChip kind={t.kind} />
                    {t.short > 0 ? <span className="tabular-nums">목표까지 {fmtWon(t.short)} 남음</span> : <span className="text-slate-600">{over.length > 0 ? '조정할 금액 없음' : '목표와 같음 · 조정할 금액 없음'}</span>}
                    {t.short > 0 && (
                      <select aria-label={`${KIND_LABEL[t.kind]} 끝자리 조정 인원`} className={inputCls} value={tail.chosen[t.kind] ?? ''} onChange={(e) => setAdjust({ ...adjust, [t.kind]: e.target.value })}>
                        <option value="">조정 안 함</option>
                        {t.personIds.map((id) => (
                          <option key={id} value={id}>
                            {nameOf(id)}
                          </option>
                        ))}
                      </select>
                    )}
                    {changes.length > 0 && tail.result.left[t.kind] === 0 && <span className="text-brand-800">{over.length > 0 ? '모자란 연차를 목표와 같게 맞춤' : '목표와 같음'}</span>}
                  </div>
                  {changes.map((c) => (
                    <p key={c.year} className="text-[13px] text-slate-600 tabular-nums">
                      {c.year}차 금액에 +{fmtWon(c.added)} · 최종 참여율 {fmtBp(c.fromBp)}
                      {c.toBp !== c.fromBp && ` → ${fmtBp(c.toBp)}`} (배정 참여율은 그대로)
                    </p>
                  ))}
                  {tail.chosen[t.kind] && tail.result.left[t.kind] > 0 && <p className="text-[13px] text-orange-700">이 사람으로는 {fmtWon(tail.result.left[t.kind])}이 모자란 채 남음 (연봉의 100%까지 · 배정된 연차만)</p>}
                  {t.short > 0 && !t.small && <p className="text-[13px] text-orange-700">끝자리보다 큰 부족 · 참여율이나 인원을 먼저 고치기를 권장</p>}
                  {beyond.length > 0 && <p className="text-[13px] text-orange-700">{beyond.map((c) => `${c.year}차`).join('·')} 최종 참여율이 투입 가능을 넘음 · 다른 사람 권장</p>}
                  {over.length > 0 && <p className="text-[13px] text-orange-700">{over.map((g) => `${g.year ? `${g.year}차 ` : ''}목표를 ${fmtWon(-g.gap)} 넘음`).join(' · ')} · 넘은 금액은 조정하지 않음</p>}
                </div>
              );
            })}
          </div>
        )}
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
            {assume ? `${chosen}명 · 값을 바꾸려면 끄고 다시 켜기` : `${chosen === 0 ? '배정 없이 과제만 만듦' : `배정 ${chosen}명 · 총 사업기간 참여율로 저장`} · 과제번호 등은 만든 뒤 과제 정보에서 입력`}
          </span>
          <button type="button" className={cx(btn.base, btn.secondary, 'ml-auto')} onClick={onClose}>
            취소
          </button>
          <button type="button" className={cx(btn.base, btn.primary)} disabled={errors.length > 0} onClick={create}>
            {title}
          </button>
        </div>
      </div>
    </div>
  );
}
