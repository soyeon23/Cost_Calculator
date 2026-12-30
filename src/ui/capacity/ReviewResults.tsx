/**
 * 신규 과제 검토의 결과 (D100): 한 문장 답 → 목표 / 회사 여유 / 주의 인원 → 사람 목록(ReviewPeople.tsx, D108).
 * 계산은 모두 엔진 값(engine/projectReview.ts), 문구는 review.ts. 배정 금액 합계와 남은 금액, 저장·과제 만들기는 하단 바(ReviewBar)에 있다.
 */
import type { ReactNode } from 'react';
import type { CapacityScenario } from '../../domain/types';
import { monthRange, ymOf } from '../../domain/yearMonth';
import type { ReviewPlan, ReviewResult } from '../../engine/projectReview';
import { ExportButton } from '../components/ExportDialog';
import { FundChip, FundWords } from '../components/Fund';
import { InfoTip } from '../components/HintTag';
import { PERSON_AMOUNT_NOTE, RevealAllButton, Secret } from '../components/Secret';
import { cx, fmtWon } from '../util';
import { fmtBp } from './model';
import { ReviewPeople, type PeopleProps } from './ReviewPeople';
import { APPLY_PLAN, autoWhy, FIXED_ERROR_TEXT, fixedErrorText, goalLines, headcount, headline, maxCostHint, METHOD_LABEL, MORE_LABEL, namesText, ORDER_LABEL, reserveText, SPECIALIST_CAUTION, tallyText } from './review';

export function Results(props: PeopleProps) {
  const { scenario, result: r } = props;
  const nameOf = (id: string) => r.persons.find((p) => p.personId === id)?.name ?? id;
  const direct = r.persons.some((p) => (scenario.fixedRates?.[p.personId] ?? 0) > 0);
  const answer = headline(r);
  const why = autoWhy(r, scenario);
  const { plan } = r;
  const goals = plan ? goalLines(plan) : [];
  const notes = plan
    ? [plan.extra > 0 ? `필요 인원보다 참여연구원 ${plan.extra}명 더 배정` : '', plan.noSalary > 0 ? `연봉 미입력 ${plan.noSalary}명은 금액에서 빠짐` : '', plan.method === 'target' && plan.targets.length === 0 ? `목표 금액이 없어 ${scenario.staffing ? '최소 참여율만' : '직접 넣은 사람만'} 넣음` : ''].filter(Boolean)
    : [];
  return (
    <>
      <div className="space-y-3 rounded-xl border border-sage-200 bg-white p-4" data-testid="review-answer">
        {r.fixedErrors && (
          <p role="alert" data-testid="fixed-errors" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            <span className="font-semibold">{FIXED_ERROR_TEXT}</span> {r.fixedErrors.map((e) => `${nameOf(e.personId)} ${fmtBp(e.rateBp)} (${fixedErrorText(e)})`).join(', ')} · 고치면 다시 배정함
          </p>
        )}
        {answer && (
          <div>
            <p data-testid="review-verdict" className={cx('text-xl font-bold tabular-nums', answer.ok ? 'text-brand-800' : 'text-orange-700')}>
              {answer.text}
            </p>
            {plan && (
              <p className="text-[13px] text-slate-500">
                {plan.amended && `${APPLY_PLAN} · `}
                {METHOD_LABEL[plan.method]}
                {plan.method === 'target' && plan.targets.length > 0 && ` · ${ORDER_LABEL[scenario.plan?.order ?? 'room']}`}
              </p>
            )}
          </div>
        )}
        {scenario.plan?.method === 'target' && !scenario.targetCash && !scenario.targetInKind && !direct && !scenario.includeIds && (
          <p data-testid="review-no-target" className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
            목표 금액을 넣으면 사람별 배정이 채워집니다
          </p>
        )}
        {why && (direct || scenario.includeIds || plan!.targets.length > 0) && (
          <p data-testid="auto-why" className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900">
            {why}
          </p>
        )}
        {plan && (
          <dl className="grid grid-cols-1 gap-2 text-sm md:grid-cols-3" aria-label="결과 요약">
            <Box label="목표" testId="plan-targets">
              {goals.length === 0 ? <span className="text-slate-600">목표 금액 없음</span> : goals.map((g) => <Goal key={g.kind} {...g} />)}
            </Box>
            <Box label="회사 여유 (배정 전 → 후)" testId="after-left" hint="사업기간에 재직하는 전원의 남은 참여율 합 · 300% = 3명분">
              <Spare after={plan.after} />
            </Box>
            <Box label="주의 인원 (배정 후)" testId="review-watch">
              <Watch label="참여율 95% 이상" testId="after-busy" tally={plan.after.busy} nameOf={nameOf} />
              <Watch label="동시수행 상한" testId="after-full" tally={plan.after.full} nameOf={nameOf} />
            </Box>
          </dl>
        )}
        {plan?.toCash && <ToCash toCash={plan.toCash} nameOf={nameOf} />}
        {notes.length > 0 && (
          <p className="text-[13px] text-slate-600 tabular-nums" data-testid="plan-notes">
            {notes.join(' · ')}
          </p>
        )}
        {r.persons.some((p) => p.specialist) && (
          <p className="text-[13px] text-orange-700" data-testid="review-specialist">
            {SPECIALIST_CAUTION}
          </p>
        )}
        <Limits scenario={scenario} result={r} />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <ExportButton />
        <span className="flex items-center gap-1.5">
          <RevealAllButton />
          <InfoTip label="연봉 가리기 설명" hint={PERSON_AMOUNT_NOTE} />
        </span>
      </div>
      <ReviewPeople {...props} />
    </>
  );
}

function Box({ label, testId, hint, children }: { label: string; testId: string; hint?: string; children: ReactNode }) {
  return (
    <div className="rounded-lg bg-sage-50 p-3">
      <dt className="mb-1 flex items-center gap-1 text-[13px] text-slate-600">
        {label} {hint && <InfoTip label={`${label} 설명`} hint={hint} />}
      </dt>
      <dd className="space-y-1.5 tabular-nums" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

function Goal({ kind, target, percent, ok, why }: ReturnType<typeof goalLines>[number]) {
  return (
    <div data-testid={`goal-${kind}`}>
      <div className="flex items-center gap-2">
        <FundChip kind={kind} /> <span className={cx('text-base font-semibold', !ok && 'text-orange-700')}>{percent}%</span> <span className="ml-auto text-[13px] text-slate-600">목표 {fmtWon(target)}</span>
      </div>
      <span aria-hidden className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-sage-200">
        <span className={cx('block h-full rounded-full', ok ? 'bg-brand-600' : 'bg-orange-500')} style={{ width: `${Math.min(100, percent)}%` }} />
      </span>
      {why.map((x) => (
        <p key={x} className="mt-0.5 text-[13px] text-slate-600">
          {x}
        </p>
      ))}
    </div>
  );
}

function Spare({ after }: { after: ReviewPlan['after'] }) {
  const reserve = reserveText(after);
  return (
    <>
      <p className="text-base font-semibold">
        {fmtBp(after.beforeBp)} → {fmtBp(after.leftBp)}
      </p>
      <p className="text-[13px] text-slate-600">
        {headcount(after.beforeBp)} → {headcount(after.leftBp)}
      </p>
      {after.blockedBp > 0 && <p className="text-[13px] text-slate-600">그중 {fmtBp(after.blockedBp)}는 3책5공 상한이라 새 과제에 못 씀</p>}
      {reserve && <p className={cx('text-[13px]', after.reserveShortBp > 0 ? 'text-orange-700' : 'text-slate-600')}>{reserve}</p>}
    </>
  );
}

function Watch({ label, testId, tally, nameOf }: { label: string; testId: string; tally: ReviewPlan['after']['busy']; nameOf: (id: string) => string }) {
  return (
    <p className="text-[13px] text-slate-600">
      {label}{' '}
      <span className={cx('font-semibold', tally.people > 0 ? 'text-orange-700' : 'text-slate-700')} data-testid={testId}>
        {tallyText(tally)}
      </span>
      {tally.people > 0 && <span className="block">{namesText(tally.ids, nameOf)}</span>}
    </p>
  );
}

function ToCash({ toCash, nameOf }: { toCash: NonNullable<ReviewPlan['toCash']>; nameOf: (id: string) => string }) {
  return (
    <p className="text-[13px] text-slate-600" data-testid="plan-to-cash">
      참고: {toCash.personIds.map(nameOf).join(', ')} {toCash.personIds.length}명을 현물에서 현금으로 바꾸면 현금{' '}
      {toCash.personIds.length === 1 ? <Secret kind="personAmount" text={fmtWon(toCash.gain)} label={`${nameOf(toCash.personIds[0]!)} 현금 전환 금액`} /> : fmtWon(toCash.gain)} 더 채움 ·{' '}
      {toCash.short > 0 ? `그래도 ${fmtWon(toCash.short)} 부족` : '부족 해소'}
      {toCash.inKindLoss > 0 && ` · 현물 배정은 ${fmtWon(toCash.inKindLoss)} 줄어듦`}
    </p>
  );
}

/** 이번 배정 결과가 아니라 '전부 넣으면 어디까지'인 숫자라 접어 둠 */
function Limits({ scenario, result: r }: { scenario: CapacityScenario; result: ReviewResult }) {
  const s = r.summary;
  const item = (label: ReactNode, testId: string, value: string) => (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-600">{label}</dt>
      <dd className="font-semibold tabular-nums" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
  return (
    <details className="text-sm" data-testid="review-limits">
      <summary className="w-fit cursor-pointer text-[13px] text-brand-700 hover:underline">남은 참여율을 전부 넣으면 최대 얼마까지? (참고)</summary>
      <dl className="mt-1 grid max-w-2xl grid-cols-1 gap-x-8 gap-y-1 sm:grid-cols-2" aria-label="최대 인건비">
        {item(`${MORE_LABEL} 합 (제외한 사람 빼고)`, 'review-usable', `${fmtBp(s.usableBp)} (${headcount(s.usableBp)})`)}
        {item(scenario.staffing?.kind === 'roles' ? '최소 참여율을 만족하는 인원' : '참여할 수 있는 인원', 'review-people', `${s.people}명`)}
        {item(<FundWords text="최대 인건비 · 현금" />, 'review-cash', fmtWon(s.cash))}
        {item(<FundWords text="최대 인건비 · 현물" />, 'review-inKind', fmtWon(s.inKind))}
      </dl>
      <p className="mt-1 text-[13px] text-slate-600" data-testid="review-notes">
        {[maxCostHint(monthRange(ymOf(scenario.start), ymOf(scenario.end)).length), s.noSalary > 0 ? `연봉 미입력 ${s.noSalary}명은 인건비에서 빠짐` : '', s.undecided > 0 ? `참여율 미정 ${s.undecided}명은 미정을 0%로 보고 계산` : ''].filter(Boolean).join(' · ')}
      </p>
    </details>
  );
}
