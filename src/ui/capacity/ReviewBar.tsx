/**
 * 신규 과제 검토의 하단 고정 요약 바 (D89): 배정 금액 합계와 목표 대비 남은 금액. 펼치면 위로 연차별 배정 금액 표.
 * 합계라서 연봉을 가려도 보인다. sticky라 자기 높이만큼 자리를 차지하므로, 끝까지 내리면 표의 마지막 행이 가려지지 않는다.
 */
import { useEffect, useMemo, useState } from 'react';
import type { CapacityScenario, Dataset } from '../../domain/types';
import type { FundKind } from '../../engine/fundKind';
import type { ReviewResult } from '../../engine/projectReview';
import { FundChip } from '../components/Fund';
import { InfoTip } from '../components/HintTag';
import { cx, fmtWon } from '../util';
import { AmendTag, FundSummary, YearCostTable } from './ReviewPlanFields';
import { TAIL_HINT, TAIL_TITLE, TailRow, tailState } from './TailPicker';
import { AMEND_PLAN, APPLY_PLAN, fundLines, KIND_LABEL, YEAR_COST_TITLE } from './review';

/** 값이 바뀌면 잠깐 강조. 처음 보일 때는 강조하지 않음 */
function Flash({ text, testId, className }: { text: string; testId: string; className?: string }) {
  const [now, setNow] = useState({ text, count: 0 });
  if (now.text !== text) setNow({ text, count: now.count + 1 });
  return (
    <span key={now.count} data-testid={testId} className={cx('rounded px-0.5 whitespace-nowrap', now.count > 0 && 'flash', className)}>
      {text}
    </span>
  );
}

/** folded = 왼쪽 입력을 접음: 접힌 막대 폭만큼만 띄움 (D95) */
export function ReviewBar({ dataset, scenario, result, open, folded, onToggle, onTail }: { dataset: Dataset; scenario: CapacityScenario; result: ReviewResult; open: boolean; folded: boolean; onToggle: (open: boolean) => void; onTail: (kind: FundKind, personId: string) => void }) {
  const { plan } = result;
  /** 과제를 만들 때 남은 금액을 맡을 사람 (D97). 제안대로 만든다고 보고 계산 */
  const tail = useMemo(() => {
    const fundOf = new Map(result.persons.map((p) => [p.personId, p.fund]));
    return tailState(dataset, scenario, (result.proposal ?? []).map((x) => ({ ...x, fund: x.fund ?? fundOf.get(x.personId)! })), scenario.tailPersons);
  }, [dataset, scenario, result]);
  const shorts = tail?.tails.filter((t) => t.short > 0) ?? [];
  const shown = open && plan !== undefined;
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      // 창·오른쪽 패널·설명이 떠 있으면 그것만 닫힘. 그것들이 먼저 닫혀 사라지기 전에 보도록 capture
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"], [role="tooltip"]')) onToggle(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [shown, onToggle]);

  const lines = plan && fundLines(plan);
  const goals = lines?.filter((x) => x.target !== undefined) ?? [];
  return (
    <section aria-label="배정 금액 요약 바" data-review-bar className={cx('sticky bottom-0 z-20 mt-auto pt-3', folded ? 'min-[1100px]:ml-[72px]' : 'min-[1100px]:ml-[356px]')}>
      <div className="rounded-t-xl border border-b-0 border-sage-300 bg-white shadow-[0_-4px_12px_rgb(15_23_42/0.10)]">
        {shown && (
          <div id="review-bar-years" className="max-h-[55vh] space-y-2 overflow-y-auto border-b border-sage-200 p-3">
            <FundSummary plan={plan} />
            <YearCostTable result={result} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm tabular-nums">
          <p className="flex flex-wrap items-center gap-x-2" data-testid="bar-amounts">
            {plan?.amended && <span className="font-semibold text-slate-700">{APPLY_PLAN}</span>}
            <FundChip kind="cash" /> <Flash testId="bar-cash" text={plan ? fmtWon(plan.cash) : '-'} className="font-semibold" />
            <span className="text-slate-400">·</span>
            <FundChip kind="inKind" /> <Flash testId="bar-inKind" text={plan ? fmtWon(plan.inKind) : '-'} className="font-semibold" />
            <span className="text-slate-400">·</span>
            <span className="text-slate-600">합계</span> <Flash testId="bar-total" text={plan ? fmtWon(plan.cash + plan.inKind) : '-'} className="text-base font-bold" />
          </p>
          <p className="flex flex-wrap items-center gap-x-2 xl:border-l xl:border-sage-300 xl:pl-4" data-testid="bar-left">
            {!plan ? (
              <span className="text-slate-600">{result.fixedErrors ? '배정 참여율을 고치면 다시 계산' : '배정 없음'}</span>
            ) : goals.length === 0 ? (
              <span className="text-slate-600">목표 없음</span>
            ) : (
              <>
                <span className="text-slate-600">남은 금액</span>
                {lines!.map((x) => (
                  <span key={x.kind} className="inline-flex items-center gap-1 whitespace-nowrap">
                    <span className="text-slate-600">{KIND_LABEL[x.kind]}</span>{' '}
                    {x.left === undefined ? <span className="text-slate-600">목표 없음</span> : <Flash testId={`bar-left-${x.kind}`} text={fmtWon(x.left)} className={cx('font-semibold', x.over && 'text-orange-700')} />}
                    {x.over && <span className="rounded-full bg-orange-50 px-1.5 text-[13px] text-orange-800">목표 초과</span>}
                  </span>
                ))}
                <InfoTip label="남은 금액 설명" hint="아래에서 끝자리 조정 인원을 고르면 과제 만들 때 0원으로 맞춰집니다" />
              </>
            )}
          </p>
          <button
            type="button"
            aria-expanded={shown}
            aria-controls={shown ? 'review-bar-years' : undefined}
            disabled={!plan}
            title={plan ? YEAR_COST_TITLE : '배정이 있을 때 볼 수 있음'}
            className="ml-auto font-semibold whitespace-nowrap text-brand-800 hover:underline disabled:text-slate-400 disabled:no-underline"
            onClick={() => onToggle(!open)}
          >
            {shown ? '연차별 접기 ▾' : '연차별 보기 ▴'}
          </button>
          {tail && tail.tails.length > 0 && (
            <div className="order-1 flex w-full flex-wrap items-center gap-x-4 gap-y-1 border-t border-sage-200 pt-2" data-testid="bar-tail">
              <span className="inline-flex items-center gap-1 font-semibold text-brand-900">
                {TAIL_TITLE} <InfoTip label="끝자리 조정 설명" hint={`${TAIL_HINT}\n'이 구성으로 과제 만들기'를 누를 때 적용`} />
              </span>
              {shorts.length === 0 && <span className="text-slate-600">맞출 금액 없음</span>}
              {shorts.map((t) => (
                <TailRow key={t.kind} compact state={tail} tail={t} people={result.persons} onChange={(id) => onTail(t.kind, id)} />
              ))}
            </div>
          )}
          {plan?.amended && (
            // 신청 계획과 섞이지 않게 한 줄을 따로 (D92)
            <p className="flex w-full flex-wrap items-center gap-x-2" data-testid="bar-amended">
              <span className="font-semibold text-orange-800">{AMEND_PLAN}</span>
              <FundChip kind="cash" /> <Flash testId="bar-amended-cash" text={fmtWon(plan.amended.cash)} className="font-semibold" />
              <span className="text-slate-400">·</span>
              <FundChip kind="inKind" /> <Flash testId="bar-amended-inKind" text={fmtWon(plan.amended.inKind)} className="font-semibold" />
              <span className="text-slate-400">·</span>
              <span className="text-slate-600">합계</span> <Flash testId="bar-amended-total" text={fmtWon(plan.amended.cash + plan.amended.inKind)} className="text-base font-bold" />
              {plan.amended.changed.length > 0 ? (
                <>
                  <span className="text-slate-600">({plan.amended.changed.map((x) => `${x.year}차`).join('·')})</span> <AmendTag />
                </>
              ) : (
                <span className="text-slate-600">늘릴 연차 없음 (목표를 채웠거나 늘어나는 참여율이 없음)</span>
              )}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
