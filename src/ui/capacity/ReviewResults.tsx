/**
 * 신규 과제 검토의 결과 (D100·D109): 두 줄 요약(한 문장 답 / 목표 │ 회사 여유 │ 주의 인원) → 모자라면 해결 버튼 → 사람 목록(ReviewPeople.tsx, D108) → 접힌 참고.
 * 계산은 모두 엔진 값(engine/projectReview.ts), 문구는 review.ts. 배정 금액 합계와 남은 금액, 저장·과제 만들기는 하단 바(ReviewBar)에 있다.
 */
import type { ReactNode } from 'react';
import type { CapacityScenario } from '../../domain/types';
import { monthRange, ymOf } from '../../domain/yearMonth';
import type { Fewest } from '../../engine/fewest';
import type { ReviewPlan, ReviewResult } from '../../engine/projectReview';
import { ExportButton } from '../components/ExportDialog';
import { FundChip, FundWords } from '../components/Fund';
import { HintText, InfoTip } from '../components/HintTag';
import { PERSON_AMOUNT_NOTE, RevealAllButton, Secret } from '../components/Secret';
import { cx, fmtWon } from '../util';
import { fmtBp } from './model';
import { ReviewPeople, type PeopleProps } from './ReviewPeople';
import { APPLY_PLAN, autoWhy, FIXED_ERROR_TEXT, fixedErrorText, goalLines, headcount, headline, KIND_LABEL, maxCostHint, METHOD_LABEL, MORE_LABEL, namesText, ORDER_LABEL, pickRate, reserveText, SPECIALIST_CAUTION, tallyText } from './review';

export function Results(props: PeopleProps & { onToCash: (personIds: readonly string[]) => void; fewest: Fewest | undefined; onFewest: () => void }) {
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
      <div className="space-y-1.5 rounded-xl border border-sage-200 bg-white px-4 py-2.5" data-testid="review-answer">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {answer && (
            <p data-testid="review-verdict" className={cx('text-lg font-bold tabular-nums', answer.ok ? 'text-brand-800' : 'text-orange-700')}>
              {answer.text}
            </p>
          )}
          {answer && plan && (
            <p className="text-[13px] text-slate-500">
              {plan.amended && `${APPLY_PLAN} · `}
              {METHOD_LABEL[plan.method]}
              {plan.method === 'target' && plan.targets.length > 0 && ` · ${ORDER_LABEL[scenario.plan?.order ?? 'room']}`}
            </p>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <ExportButton />
            <span className="flex items-center gap-1.5">
              <RevealAllButton />
              <InfoTip label="연봉 가리기 설명" hint={PERSON_AMOUNT_NOTE} />
            </span>
          </div>
        </div>
        {plan && (
          <dl className="flex flex-wrap items-start gap-x-3 gap-y-1 text-sm tabular-nums" aria-label="결과 요약">
            <Item label="목표" testId="plan-targets">
              {goals.length === 0 ? <span className="text-slate-600">목표 금액 없음</span> : goals.map((g) => <Goal key={g.kind} {...g} />)}
            </Item>
            <Item label="여유" testId="after-left" hint={spareHint(plan.after)} shown>
              <Spare after={plan.after} />
            </Item>
            {(plan.after.busy.people > 0 || plan.after.full.people > 0) && (
              <Item label="주의 인원" testId="review-watch">
                <span aria-hidden className="text-orange-700">
                  ⚠
                </span>
                <Watch label="참여율 95% 이상" testId="after-busy" tally={plan.after.busy} nameOf={nameOf} />
                <Watch label="동시수행 상한" testId="after-full" tally={plan.after.full} nameOf={nameOf} />
              </Item>
            )}
          </dl>
        )}
        {props.fewest && <FewestLine picks={props.fewest.picks} result={r} nameOf={nameOf} onApply={props.onFewest} />}
        {plan?.toCash && <ToCash toCash={plan.toCash} nameOf={nameOf} onApply={() => props.onToCash(plan.toCash!.personIds)} />}
        {r.fixedErrors && (
          <p role="alert" data-testid="fixed-errors" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            <span className="font-semibold">{FIXED_ERROR_TEXT}</span> {r.fixedErrors.map((e) => `${nameOf(e.personId)} ${fmtBp(e.rateBp)} (${fixedErrorText(e)})`).join(', ')} · 고치면 다시 배정함
          </p>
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
        {notes.length > 0 && (
          <p className="text-[13px] text-slate-600 tabular-nums" data-testid="plan-notes">
            {notes.join(' · ')}
          </p>
        )}
      </div>

      <ReviewPeople {...props} />
      <Limits scenario={scenario} result={r} />
    </>
  );
}

/** 요약 둘째 줄의 한 항목. 이름은 낭독기에만(shown이면 보임), 두 번째부터 왼쪽에 세로줄 */
function Item({ label, testId, hint, shown, children }: { label: string; testId: string; hint?: string; shown?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 border-sage-300 not-first:border-l not-first:pl-3">
      <dt className={shown ? 'text-slate-600' : 'sr-only'}>{label}</dt>
      <dd className="flex flex-wrap items-center gap-x-2" data-testid={testId}>
        {children}
      </dd>
      {hint && <InfoTip label={`${label} 설명`} hint={hint} />}
    </div>
  );
}

function Goal({ kind, target, percent, ok, why }: ReturnType<typeof goalLines>[number]) {
  return (
    <span className="flex flex-wrap items-center gap-x-1.5" data-testid={`goal-${kind}`}>
      <FundChip kind={kind} /> <span className={cx('font-semibold', !ok && 'text-orange-700')}>{percent}%</span> <span className="text-[13px] text-slate-600">목표 {fmtWon(target)}</span>
      {why.length > 0 && <span className="text-[13px] text-slate-600"> ({why.join(' · ')})</span>}
    </span>
  );
}

/** 여유의 (?): 참여율로 본 값과 3책5공으로 못 쓰는 몫 */
const spareHint = (after: ReviewPlan['after']) =>
  [
    '사업기간에 재직하는 전원의 남은 참여율 합 (배정 전 → 후) · 300% = 3명분',
    `참여율로는 ${fmtBp(after.beforeBp)} → ${fmtBp(after.leftBp)}`,
    after.blockedBp > 0 ? `그중 ${fmtBp(after.blockedBp)}는 3책5공 상한이라 새 과제에 못 씀` : '',
    after.reserveShortBp > 0 ? '' : reserveText(after),
  ]
    .filter(Boolean)
    .join('\n');

function Spare({ after }: { after: ReviewPlan['after'] }) {
  return (
    <>
      <span className="font-semibold">
        {headcount(after.beforeBp).replace('명분', '')} → {headcount(after.leftBp)}
      </span>
      {after.reserveShortBp > 0 && <span className="text-[13px] text-orange-700">{reserveText(after)}</span>}
    </>
  );
}

function Watch({ label, testId, tally, nameOf }: { label: string; testId: string; tally: ReviewPlan['after']['busy']; nameOf: (id: string) => string }) {
  if (tally.people === 0) return null;
  return (
    <HintText hint={`배정 후 ${label}: ${tally.ids.map(nameOf).join(', ')}`} testId={testId} className="font-semibold text-orange-700 underline decoration-dotted underline-offset-2">
      {label} {tallyText(tally)}
    </HintText>
  );
}

const FEWEST_SHOWN = 5;
const FEWEST_HINT = '한 사람이 채울 수 있는 금액이 큰 사람부터 최대로 넣어 계산\n지금의 지급구분·필요 인력·1인 상한·3책5공을 지키고, 뺀 사람은 넣지 않음\n직접 넣은 참여율과 [+ 넣기]는 빼고 계산';

/** 목표 금액을 채우는 최소 인원과 각자의 참여율 (D110). 지금 배정이 더 많으면 바꾸는 버튼 */
function FewestLine({ picks, result: r, nameOf, onApply }: { picks: Fewest['picks']; result: ReviewResult; nameOf: (id: string) => string; onApply: () => void }) {
  const fundOf = new Map(r.persons.map((p) => [p.personId, p.fund]));
  const kinds = (['cash', 'inKind'] as const).map((k) => [k, picks.filter((x) => fundOf.get(x.personId) === k).length] as const).filter(([, n]) => n > 0);
  const text = (list: Fewest['picks']) => list.map((x) => `${nameOf(x.personId)} ${pickRate(x)}`).join(' · ');
  const rest = picks.length - FEWEST_SHOWN;
  const best = r.plan !== undefined && !r.plan.targets.some((t) => t.short || t.over) && r.proposal?.length === picks.length;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm tabular-nums" data-testid="fewest">
      <span>
        목표를 채우는 최소 인원 <span className="font-semibold text-slate-900">{picks.length}명</span>
        {kinds.length > 1 && <span className="text-[13px] text-slate-600"> ({kinds.map(([k, n]) => `${KIND_LABEL[k]} ${n}명`).join(' · ')})</span>}
      </span>
      <InfoTip label="최소 인원 설명" hint={FEWEST_HINT} />
      {best ? (
        <span className="text-[13px] text-slate-600">지금 배정이 최소 인원</span>
      ) : (
        <>
          <span className="text-[13px] text-slate-700">
            {text(picks.slice(0, FEWEST_SHOWN))}
            {rest > 0 && (
              <>
                {' '}
                <HintText hint={text(picks.slice(FEWEST_SHOWN))} className="underline decoration-dotted underline-offset-2">
                  외 {rest}명
                </HintText>
              </>
            )}
          </span>
          <button type="button" className="h-7 rounded-md border border-brand-600 bg-white px-3 text-sm font-semibold whitespace-nowrap text-brand-800 hover:bg-brand-100" onClick={onApply}>
            최소 인원으로 바꾸기
          </button>
        </>
      )}
    </div>
  );
}

/** 현금이 모자랄 때의 해결 방법 (D109): 누르면 그 사람들의 지급구분을 한꺼번에 바꿈. 되돌리기는 배정된 사람 칸에 */
function ToCash({ toCash, nameOf, onApply }: { toCash: NonNullable<ReviewPlan['toCash']>; nameOf: (id: string) => string; onApply: () => void }) {
  const names = toCash.personIds.map(nameOf);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-slate-700 tabular-nums" data-testid="plan-to-cash">
      <button type="button" className="h-7 rounded-md border border-brand-600 bg-white px-3 text-sm font-semibold whitespace-nowrap text-brand-800 hover:bg-brand-100" onClick={onApply}>
        {names.length}명 현금으로 바꾸기
      </button>
      <span>
        <HintText hint={`현물에서 현금으로 바꿀 사람: ${names.join(', ')}`} className="underline decoration-dotted underline-offset-2">
          {namesText(toCash.personIds, nameOf)}
        </HintText>{' '}
        · 현금 {names.length === 1 ? <Secret kind="personAmount" text={fmtWon(toCash.gain)} label={`${names[0]!} 현금 전환 금액`} /> : fmtWon(toCash.gain)} 더 채움 ·{' '}
        {toCash.short > 0 ? `그래도 ${fmtWon(toCash.short)} 부족` : '부족 해소'}
        {toCash.inKindLoss > 0 && ` · 현물 배정은 ${fmtWon(toCash.inKindLoss)} 줄어듦`}
      </span>
    </div>
  );
}

/** 이번 배정 결과가 아니라 '전부 넣으면 어디까지'인 숫자와 공고 확인 안내라 목록 아래에 접어 둠 */
function Limits({ scenario, result: r }: { scenario: CapacityScenario; result: ReviewResult }) {
  const s = r.summary;
  const specialist = r.persons.some((p) => p.specialist);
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
      <summary className="w-fit cursor-pointer text-[13px] text-brand-700 hover:underline">참고 · 남은 참여율을 전부 넣으면 최대 얼마까지?{specialist && ' · 공고에서 확인할 점'}</summary>
      {specialist && (
        <p className="mt-1 text-[13px] text-orange-700" data-testid="review-specialist">
          {SPECIALIST_CAUTION}
        </p>
      )}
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
