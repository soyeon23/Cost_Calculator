/** 신규 과제 검토의 배정 방식·연구책임자·여유 남기기 입력과 배정 결과 (D81). 계산은 engine/reviewPlan.ts */
import { Fragment, type ReactNode } from 'react';
import type { CapacityScenario, ReviewMargin, ReviewPlanInput } from '../../domain/types';
import { scenarioProject } from '../../engine/capacity';
import { leadProblem, leadRate, type ReviewPerson, type ReviewResult } from '../../engine/projectReview';
import { FundChip } from '../components/Fund';
import { Field, OptionalMoneyInput, PercentInput } from '../components/inputs';
import { Secret, SecretGroup } from '../components/Secret';
import { InfoTip } from '../components/HintTag';
import { cx, fmtNum, fmtWon, inputCls, RATE_TONE_TEXT, rateTone } from '../util';
import { fmtBp, withYearTargets } from './model';
import { AMEND_HINT, AMEND_OPTION, AMEND_PLAN, AMEND_TAG, APPLY_PLAN, afterLeftText,fundLines, fundLineText, KIND_LABEL, leadCandidates, leadWhy, LIMIT_LAST_LABEL, METHOD_HINT, METHOD_LABEL, ORDER_LABEL, RESERVE_LABEL, reserveText, tallyText, targetTexts, YEAR_COST_TITLE, yearCostNote } from './review';

type Edit = (fn: (s: CapacityScenario) => CapacityScenario) => void;
/** 값이 undefined인 항목은 뺌 */
const clean = <T extends object>(x: T): T => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as T;

/** 연구책임자 선택: 고를 수 없는 사람은 흐리게, 이유와 함께 */
export function LeadPicker({ draft, edit, persons, minRate }: { draft: CapacityScenario; edit: Edit; persons: readonly ReviewPerson[]; minRate: number }) {
  const id = draft.piPersonId;
  const list = leadCandidates(persons, minRate);
  const chosen = persons.find((p) => p.personId === id);
  const problem = id === undefined ? undefined : leadProblem(chosen, Math.round(minRate * 100), Math.round(leadRate(draft, minRate) * 100));
  const direct = id === undefined ? undefined : draft.fixedRates?.[id];
  return (
    <div className="space-y-1 rounded-lg bg-sage-50 p-2">
      <Field label="연구책임자 선택" hint="★ = 인력 정보에서 '연구책임자 가능'으로 체크 · 흐린 사람은 고를 수 없음">
        <select aria-label="연구책임자 선택" className={cx(inputCls, 'w-full')} value={id ?? ''} onChange={(e) => edit((s) => clean({ ...s, piPersonId: e.target.value || undefined }) as CapacityScenario)}>
          <option value="">고르지 않음</option>
          {id !== undefined && !chosen && <option value={id}>(대상 인원이 아닌 사람)</option>}
          {list.map((x) => (
            <option key={x.person.personId} value={x.person.personId} disabled={x.problem !== undefined}>
              {x.text}
            </option>
          ))}
        </select>
      </Field>
      {direct !== undefined ? <p className="text-[13px] text-slate-600">참여율 {direct}% (표에 직접 넣은 배정 참여율)</p> : <label className="flex items-center gap-1 text-[13px] text-slate-600">
        참여율
        <PercentInput ariaLabel="연구책임자 참여율" className="w-16" placeholder={String(minRate)} value={draft.plan?.piRate} onChange={(v) => edit((s) => ({ ...s, plan: clean({ ...(s.plan ?? { method: 'min' as const }), piRate: v }) }))} />
        % (비우면 최소 참여율)
      </label>}
      {problem && <p className="text-[13px] text-orange-700">{leadWhy(problem, chosen)}</p>}
    </div>
  );
}

/** staffed = 필요 인력을 입력함 */
export function PlanFields({ draft, edit, withLead, staffed }: { draft: CapacityScenario; edit: Edit; withLead: boolean; staffed: boolean }) {
  const plan: ReviewPlanInput = draft.plan ?? { method: 'min' };
  const setPlan = (x: Partial<ReviewPlanInput>) => edit((s) => ({ ...s, plan: clean({ ...(s.plan ?? { method: 'min' as const }), ...x }) }));
  const periods = scenarioProject(draft).periods;
  const byYear = draft.targetByYear;
  const total = (kind: 'cash' | 'inKind') => (kind === 'cash' ? draft.targetCash : draft.targetInKind) ?? 0;
  return (
    <fieldset className="space-y-2 text-sm">
      <legend className="sr-only">배정 방식</legend>
      <div className="space-y-1">
        {(['min', 'target', 'max'] as const).map((m) => (
          <div key={m}>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="plan-method" aria-describedby={`plan-method-${m}`} checked={plan.method === m} onChange={() => setPlan({ method: m })} />
              {METHOD_LABEL[m]}
            </label>
            <p id={`plan-method-${m}`} className="pl-5 text-[13px] text-slate-500">
              {METHOD_HINT[m]}
            </p>
          </div>
        ))}
      </div>
      {plan.method === 'target' && (
        <div className="space-y-2 rounded-lg bg-sage-50 p-2">
          {(periods.length > 1 || byYear) && (
            <div className="flex gap-4">
              <label className="flex items-center gap-1">
                <input type="radio" name="target-span" checked={!byYear} onChange={() => edit((s) => withYearTargets(s, undefined))} />
                기간 전체
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" name="target-span" checked={!!byYear} onChange={() => edit((s) => (s.targetByYear ? s : withYearTargets(s, {})))} />
                연차별
              </label>
            </div>
          )}
          {!byYear ? (
            <div className="flex flex-wrap gap-2">
              <Field label="현금 목표 금액(원)">
                <OptionalMoneyInput ariaLabel="현금 목표 금액" placeholder="0" value={draft.targetCash} onChange={(v) => edit((s) => clean({ ...s, targetCash: v }) as CapacityScenario)} />
              </Field>
              <Field label="현물 목표 금액(원)">
                <OptionalMoneyInput ariaLabel="현물 목표 금액" placeholder="0" value={draft.targetInKind} onChange={(v) => edit((s) => clean({ ...s, targetInKind: v }) as CapacityScenario)} />
              </Field>
            </div>
          ) : (
            <table className="text-[13px]" aria-label="연차별 목표 금액">
              <thead>
                <tr className="text-left text-slate-600">
                  <th className="pr-2 font-medium">연차</th>
                  <th className="pr-1 font-medium">현금(원)</th>
                  <th className="font-medium">현물(원)</th>
                </tr>
              </thead>
              <tbody>
                {periods.map((x) => (
                  <tr key={x.year}>
                    <td className="pr-2 whitespace-nowrap" title={`${x.start}~${x.end}`}>
                      {x.year}차
                    </td>
                    {(['cash', 'inKind'] as const).map((kind) => (
                      <td key={kind} className="py-0.5 pr-1">
                        <OptionalMoneyInput
                          ariaLabel={`${x.year}차 ${KIND_LABEL[kind]} 목표`}
                          placeholder="0"
                          className="w-28"
                          value={byYear[x.year]?.[kind]}
                          onChange={(v) => edit((s) => withYearTargets(s, { ...s.targetByYear, [x.year]: clean({ ...s.targetByYear?.[x.year], [kind]: v }) }))}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="tabular-nums">
                  <td className="pr-2">합계</td>
                  <td className="pr-3 text-right">{fmtNum(total('cash'))}</td>
                  <td className="pr-3 text-right">{fmtNum(total('inKind'))}</td>
                </tr>
              </tbody>
            </table>
          )}
          {byYear && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={plan.amend === true} onChange={(e) => setPlan({ amend: e.target.checked || undefined })} />
              {AMEND_OPTION}
              <InfoTip label={`${AMEND_OPTION} 설명`} hint={AMEND_HINT} />
            </label>
          )}
          <Field label="올리는 순서">
            <select aria-label="올리는 순서" className={inputCls} value={plan.order ?? 'room'} onChange={(e) => setPlan({ order: e.target.value === 'room' ? undefined : (e.target.value as 'salary' | 'even') })}>
              {(['room', 'salary', 'even'] as const).map((k) => (
                <option key={k} value={k}>
                  {ORDER_LABEL[k]}
                </option>
              ))}
            </select>
          </Field>
          <label className={cx('flex items-center gap-1.5', !staffed && 'text-slate-400')} title={staffed ? undefined : '필요 인력을 넣었을 때만 고를 수 있음'}>
            <input type="checkbox" checked={!plan.noExtra || !staffed} disabled={!staffed} onChange={(e) => setPlan({ noExtra: e.target.checked ? undefined : true })} />
            인원 추가 허용
            <InfoTip label="목표를 채우는 순서" hint={`필요 인력을 최소 참여율로 먼저 넣고, 지급구분이 맞는 사람을 ${plan.order === 'even' ? '같은 참여율씩 함께 올림' : '올림'}\n${plan.noExtra && staffed ? '모자라도 입력한 인원만으로 채움' : plan.order === 'even' ? '필요 인원 밖의 대상자도 함께 올림' : '그래도 모자라면 사람을 더 넣음'}`} />
          </label>
        </div>
      )}
      {withLead && plan.method !== 'min' && (
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={plan.raisePI === true} onChange={(e) => setPlan({ raisePI: e.target.checked || undefined })} />
          책임자도 올리기
        </label>
      )}
    </fieldset>
  );
}

export function MarginFields({ draft, edit }: { draft: CapacityScenario; edit: Edit }) {
  const m: ReviewMargin = draft.margin ?? {};
  const set = (x: Partial<ReviewMargin>) => edit((s) => ({ ...s, margin: clean({ ...s.margin, ...x }) }));
  const row = 'flex items-center justify-between gap-2';
  return (
    <div className="space-y-1.5 text-sm">
      <label className={row}>
        <span title="공고일에 진행 중이거나 사업기간에 진행되는 기존 과제 + 가정 포함 과제 + 이번 배정">배정 후 1인 참여율 상한</span>
        <span className="whitespace-nowrap">
          <PercentInput ariaLabel="1인 참여율 상한" className="w-16" placeholder="100" value={m.personCap} onChange={(v) => set({ personCap: v })} /> %
        </span>
      </label>
      <label className={row}>
        <span title="300% = 3명분">{RESERVE_LABEL}</span>
        <span className="whitespace-nowrap">
          <PercentInput ariaLabel={RESERVE_LABEL} className="w-16" placeholder="0" max={100_000} value={m.reserve} onChange={(v) => set({ reserve: v || undefined })} /> %
        </span>
      </label>
      <label className="flex items-center gap-1.5">
        <input type="checkbox" checked={m.limitLast === true} onChange={(e) => set({ limitLast: e.target.checked || undefined })} />
        {LIMIT_LAST_LABEL}
      </label>
    </div>
  );
}

function Item({ label, testId, warn, children }: { label: string; testId: string; warn?: boolean; children: ReactNode }) {
  return (
    <div className="rounded-lg bg-sage-50 p-2">
      <dt className="text-[13px] text-slate-600">{label}</dt>
      <dd className={cx('font-semibold tabular-nums', warn && 'text-orange-700')} data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

/** 하단 바를 펼쳤을 때의 배정 요약: 현금·현물 각각 목표 / 직접 배정 / 자동 배정 (D84). 남은 금액은 바에 있어 뺌 (D89) */
export function FundSummary({ plan }: { plan: NonNullable<ReviewResult['plan']> }) {
  return (
    <ul aria-label="배정 요약" className="flex flex-wrap gap-x-6 gap-y-1 px-1 text-sm">
      {fundLines(plan).map(({ left: _left, ...x }) => (
        <li key={x.kind} data-testid={`fund-line-${x.kind}`} className="tabular-nums">
          <FundChip kind={x.kind} /> {fundLineText(x)}
        </li>
      ))}
    </ul>
  );
}

const cellTh = 'px-2 py-1 font-medium whitespace-nowrap';
const cellTd = 'px-2 py-1 whitespace-nowrap';

/** 협약변경을 해야 쓸 수 있는 참여율·금액 (D92) */
export const AmendTag = () => <span className="rounded-full bg-orange-50 px-1.5 text-xs font-normal whitespace-nowrap text-orange-800">{AMEND_TAG}</span>;

/** 연차별 배정 금액 (D86): 연차마다 현금 / 현물 / 합계. 합계라 연봉을 가려도 보임. 협약변경 반영 계획을 켜면 오른쪽에 따로 (D92) */
export function YearCostTable({ result }: { result: ReviewResult }) {
  const plan = result.plan!;
  const { amended } = plan;
  const more = (year: number) => amended!.years.find((y) => y.year === year)!;
  const row = (cash: number, inKind: number) => [cash, inKind, cash + inKind].map((v, i) => <td key={i} className={cx(cellTd, 'text-right')}>{fmtWon(v)}</td>);
  return (
    <div className="overflow-x-auto rounded-xl border border-sage-200 bg-white p-3 text-sm">
      <h3 className="mb-1 font-semibold">{YEAR_COST_TITLE}</h3>
      <table className="w-full tabular-nums" aria-label={YEAR_COST_TITLE}>
        <thead className="bg-sage-50 text-left text-[13px] text-slate-600">
          {amended && (
            <tr>
              <td colSpan={2} />
              <th colSpan={3} className={cx(cellTh, 'text-right')}>
                {APPLY_PLAN}
              </th>
              <th colSpan={4} className={cx(cellTh, 'border-l border-sage-300')}>
                {AMEND_PLAN}
              </th>
            </tr>
          )}
          <tr>
            <th className={cellTh}>연차</th>
            <th className={cellTh}>기간</th>
            {(amended ? [APPLY_PLAN, AMEND_PLAN] : [APPLY_PLAN]).map((group) => (
              <Fragment key={group}>
                {(['cash', 'inKind'] as const).map((k) => (
                  <th key={k} className={cx(cellTh, 'text-right')}>
                    <FundChip kind={k} />
                  </th>
                ))}
                <th className={cx(cellTh, 'text-right')}>합계</th>
              </Fragment>
            ))}
            {amended && <td />}
          </tr>
        </thead>
        <tbody>
          {plan.years.map((y) => (
            <tr key={y.year} data-testid={`year-cost-${y.year}`} className="border-t border-sage-100">
              <td className={cellTd}>{y.year}차</td>
              <td className={cellTd}>
                {y.start}~{y.end} <span className="text-[13px] text-slate-500">({y.months}개월)</span>
              </td>
              {row(y.cash, y.inKind)}
              {amended && row(more(y.year).cash, more(y.year).inKind)}
              {amended && <td className={cellTd}>{amended.changed.some((x) => x.year === y.year) && <AmendTag />}</td>}
            </tr>
          ))}
          <tr data-testid="year-cost-total" className="border-t border-sage-300 font-semibold">
            <td className={cellTd}>총합</td>
            <td className={cellTd}>{result.months}개월</td>
            {row(plan.cash, plan.inKind)}
            {amended && row(amended.cash, amended.inKind)}
            {amended && <td />}
          </tr>
        </tbody>
      </table>
      <p className="mt-1 text-[13px] text-slate-500" data-testid="year-cost-note">
        {yearCostNote(result)}
      </p>
    </div>
  );
}

/** 사람별 표에서 펼친 줄: 그 사람의 연차별 참여율과 금액 (D86) */
export function PersonYears({ plan, person }: { plan: NonNullable<ReviewResult['plan']>; person: ReviewPerson }) {
  const total = plan.people[person.personId]?.amount;
  const { amended } = plan;
  /** 신청 계획에는 없고 협약변경 반영 계획에만 들어간 사람은 신청 쪽이 모두 '-' */
  const applied = plan.years.some((y) => y.people[person.personId]);
  const cells = (x: { rateBp: number; amount?: number } | undefined, money: (text: string) => ReactNode) => (
    <>
      <td className={cx(cellTd, 'text-right')}>{x && x.rateBp > 0 ? fmtBp(x.rateBp) : '-'}</td>
      <td className={cx(cellTd, 'text-right')}>{!x || x.rateBp === 0 ? '-' : x.amount === undefined ? '연봉 미입력' : money(fmtWon(x.amount))}</td>
    </>
  );
  const sum = (amount: number | undefined, money: (text: string) => ReactNode) => (amount === undefined ? '연봉 미입력' : money(fmtWon(amount)));
  return (
    <SecretGroup label={`${person.name} 연차별 금액`}>
      {(money, eye) => (
        <table className="text-[13px] tabular-nums" aria-label={`${person.name} 연차별 배정`}>
          <thead className="text-left text-slate-600">
            <tr>
              <th className={cellTh}>연차</th>
              <th className={cellTh}>기간</th>
              <th className={cx(cellTh, 'text-right')}>참여 개월</th>
              <th className={cx(cellTh, 'text-right')}>참여율</th>
              <th className={cx(cellTh, 'text-right')}>금액 {eye}</th>
              {amended && (
                <>
                  <th className={cx(cellTh, 'text-right')}>{AMEND_PLAN} 참여율</th>
                  <th className={cx(cellTh, 'text-right')}>{AMEND_PLAN} 금액</th>
                  <td />
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {plan.years.map((y, i) => {
              const x = y.people[person.personId];
              const next = amended?.years[i]!.people[person.personId];
              return (
                <tr key={y.year} className="border-t border-sage-100" data-testid={`person-year-${person.personId}-${y.year}`}>
                  <td className={cellTd}>{y.year}차</td>
                  <td className={cellTd}>
                    {y.start}~{y.end}
                  </td>
                  <td className={cx(cellTd, 'text-right')}>{(next ?? x)?.rateBp ? `${(next ?? x)!.months}개월` : '-'}</td>
                  {cells(x, money)}
                  {amended && cells(next, money)}
                  {amended && <td className={cellTd}>{(next?.rateBp ?? 0) > (x?.rateBp ?? 0) && <AmendTag />}</td>}
                </tr>
              );
            })}
            <tr className="border-t border-sage-300 font-semibold" data-testid={`person-year-${person.personId}-total`}>
              <td className={cellTd} colSpan={4}>
                합계
              </td>
              <td className={cx(cellTd, 'text-right')}>{applied ? sum(total, money) : '-'}</td>
              {amended && (
                <>
                  <td className={cx(cellTd, 'text-right')} colSpan={2}>
                    {sum(amended.people[person.personId]?.amount, money)}
                  </td>
                  <td />
                </>
              )}
            </tr>
          </tbody>
        </table>
      )}
    </SecretGroup>
  );
}

/** 배정 결과: 목표 대비, 부족 원인, 배정 후 상태 */
export function PlanResult({ scenario, plan, nameOf }: { scenario: CapacityScenario; plan: NonNullable<ReviewResult['plan']>; nameOf: (id: string) => string }) {
  const { after, toCash } = plan;
  const notes = [
    plan.extra > 0 ? `필요 인원보다 참여연구원 ${plan.extra}명 더 배정` : '',
    plan.noSalary > 0 ? `연봉 미입력 ${plan.noSalary}명은 금액에서 빠짐` : '',
    plan.method === 'target' && plan.targets.length === 0 ? `목표 금액이 없어 ${scenario.staffing ? '최소 참여율만' : '직접 넣은 사람만'} 넣음` : '',
  ].filter(Boolean);
  const reserve = reserveText(after);
  return (
    <div className="space-y-2 rounded-xl border border-sage-200 bg-white p-3 text-sm" data-testid="plan-result">
      <h3 className="font-semibold">
        배정 결과{plan.amended && ` · ${APPLY_PLAN}`} · {METHOD_LABEL[plan.method]}
        {plan.method === 'target' && plan.targets.length > 0 && <span className="text-[13px] font-normal text-slate-600"> ({ORDER_LABEL[scenario.plan?.order ?? 'room']})</span>}
      </h3>
      {plan.targets.length > 0 && (
        <ul className="space-y-1" data-testid="plan-targets">
          {plan.targets.map((t) => {
            const x = targetTexts(t);
            return (
              <li key={`${t.year ?? 0}-${t.kind}`} className="tabular-nums">
                <span className={cx('font-semibold', x.state === 'ok' ? 'text-brand-800' : 'text-orange-700')}>{x.text}</span>
                {x.why && <span className="block text-[13px] text-slate-600">{x.why}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {toCash && (
        <p className="text-[13px] text-slate-600" data-testid="plan-to-cash">
          참고: {toCash.personIds.map(nameOf).join(', ')} {toCash.personIds.length}명을 현물에서 현금으로 바꾸면 현금{' '}
          {toCash.personIds.length === 1 ? <Secret kind="personAmount" text={fmtWon(toCash.gain)} label={`${nameOf(toCash.personIds[0]!)} 현금 전환 금액`} /> : fmtWon(toCash.gain)} 더 채움 ·{' '}
          {toCash.short > 0 ? `그래도 ${fmtWon(toCash.short)} 부족` : '부족 해소'}
          {toCash.inKindLoss > 0 && ` · 현물 배정은 ${fmtWon(toCash.inKindLoss)} 줄어듦`}
        </p>
      )}
      {/* 배정 금액 합계는 하단 바에 (D89) */}
      {notes.length > 0 && (
        <p className="text-[13px] text-slate-600 tabular-nums" data-testid="plan-notes">
          {notes.join(' · ')}
        </p>
      )}
      <dl className="grid grid-cols-1 gap-2 md:grid-cols-[2fr_1fr_1fr]" aria-label="배정 후 상태">
        <Item label="배정 후 회사 전체 잔여 (사업기간 재직 전원)" testId="after-left" warn={after.reserveShortBp > 0}>
          {afterLeftText(after)}
          {reserve && <span className="block text-[13px] font-medium">{reserve}</span>}
        </Item>
        <Item label="배정 후 95% 이상" testId="after-busy">
          {tallyText(after.busy)}
        </Item>
        <Item label="배정 후 동시수행 상한" testId="after-full">
          {tallyText(after.full)}
        </Item>
      </dl>
    </div>
  );
}

/** 사람별 표 '배정 결과'의 둘째 줄: '합계 30% · 잔여 70%' */
export function AfterCell({ plan, person, limitBp }: { plan: ReviewResult['plan']; person: ReviewPerson; /** 참여율 상한 (상태 색 기준) */ limitBp: number }) {
  const x = plan?.people[person.personId];
  if (!x) return null;
  const tone = rateTone(x.totalBp, limitBp);
  return (
    <span className="block text-[13px] text-slate-600">
      <span className="whitespace-nowrap">
        합계{' '}
        <span className={RATE_TONE_TEXT[tone]} data-tone={tone}>
          {fmtBp(x.totalBp)}
        </span>
      </span>{' '}
      · <span className="whitespace-nowrap">잔여 {fmtBp(x.leftBp)}</span>
    </span>
  );
}
