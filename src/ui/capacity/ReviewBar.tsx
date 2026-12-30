/**
 * 신규 과제 검토의 하단 고정 요약 바 (D89): 배정 금액 합계와 목표 대비 남은 금액, [검토안 저장]과 [이 구성으로 과제 만들기](D100). 펼치면 위로 연차별 배정 금액 표.
 * 합계라서 연봉을 가려도 보인다. sticky라 자기 높이만큼 자리를 차지하므로, 끝까지 내리면 표의 마지막 행이 가려지지 않는다.
 */
import { useEffect, useState } from 'react';
import type { FundKind } from '../../engine/fundKind';
import type { ReviewResult } from '../../engine/projectReview';
import type { TailState } from '../../engine/reviewTail';
import { FundChip } from '../components/Fund';
import { InfoTip } from '../components/HintTag';
import { ErrorList } from '../components/inputs';
import { btn, cx, fmtWon } from '../util';
import { AmendTag, FundSummary, YearCostTable } from './ReviewPlanFields';
import { TAIL_HINT, TAIL_TITLE, TailRow } from './TailPicker';
import { AMEND_PLAN, APPLY_PLAN, FIXED_ERROR_TEXT, fundLines, headline, KIND_LABEL, YEAR_COST_TITLE } from './review';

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

interface Props {
  /** 끝자리 조정(tail)까지 반영한 값 (D98). 사업기간을 넣기 전이면 없음 */
  result: ReviewResult | undefined;
  tail: TailState | undefined;
  open: boolean;
  /** 왼쪽 입력을 접음: 접힌 막대 폭만큼만 띄움 (D95) */
  folded: boolean;
  saveLabel: string;
  /** 저장·과제 만들기 뒤의 안내 */
  message: string | undefined;
  /** 저장하지 못한 이유 */
  errors: string[];
  onToggle: (open: boolean) => void;
  onTail: (kind: FundKind, personId: string) => void;
  onSave: () => void;
  onCreate: () => void;
}

export function ReviewBar({ result, tail, open, folded, saveLabel, message, errors, onToggle, onTail, onSave, onCreate }: Props) {
  const plan = result?.plan;
  // 끝자리 조정은 맞출 금액이 있을 때만. 크게 모자라면 인원이나 참여율을 먼저 고칠 일이라 보이지 않음 (D109)
  const shorts = tail?.tails.filter((t) => t.short > 0 && (t.small || tail.chosen[t.kind])) ?? [];
  /** 목표를 채웠으면 '과제 만들기'가 다음 할 일 */
  const ready = result !== undefined && headline(result)?.ok === true;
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
        {shown && result && (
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
              <span className="text-slate-600">{!result ? '사업기간을 넣으면 계산' : result.fixedErrors ? '배정 참여율을 고치면 다시 계산' : '배정 없음'}</span>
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
                <InfoTip label="남은 금액 설명" hint={`목표 − 배정 금액${shorts.length > 0 ? '. 아래에서 끝자리 조정 인원을 고르면 남은 금액이 그 사람에게 더해져 0원이 됩니다' : ''}`} />
              </>
            )}
          </p>
          <button
            type="button"
            aria-expanded={shown}
            aria-controls={shown ? 'review-bar-years' : undefined}
            disabled={!plan}
            title={plan ? YEAR_COST_TITLE : '배정이 있을 때 볼 수 있음'}
            className="font-semibold whitespace-nowrap text-brand-800 hover:underline disabled:text-slate-400 disabled:no-underline"
            onClick={() => onToggle(!open)}
          >
            {shown ? '연차별 접기 ▾' : '연차별 보기 ▴'}
          </button>
          <span className="ml-auto flex items-center gap-2">
            <button type="button" className={cx(btn.base, btn.secondary, 'whitespace-nowrap')} onClick={onSave}>
              {saveLabel}
            </button>
            <button type="button" className={cx(btn.base, ready ? btn.primary : btn.secondary, 'whitespace-nowrap')} disabled={!result || result.fixedErrors !== undefined} title={result?.fixedErrors ? FIXED_ERROR_TEXT : undefined} onClick={onCreate}>
              이 구성으로 과제 만들기
            </button>
          </span>
          {(errors.length > 0 || message) && (
            <div className="w-full">
              <ErrorList errors={errors} />
              {message && (
                <p role="status" className="text-[13px] text-brand-800">
                  {message}
                </p>
              )}
            </div>
          )}
          {result && tail && shorts.length > 0 && (
            <div className="order-1 flex w-full flex-wrap items-center gap-x-4 gap-y-1 border-t border-sage-200 pt-2" data-testid="bar-tail">
              <span className="inline-flex items-center gap-1 font-semibold text-brand-900">
                {TAIL_TITLE} <InfoTip label="끝자리 조정 설명" hint={`${TAIL_HINT}\n고르면 바로 위 금액에 반영되고, 과제를 만들 때도 같은 금액`} />
              </span>
              {shorts.map((t) => (
                <TailRow key={t.kind} compact state={tail} tail={t} people={result.persons} onChange={(id) => onTail(t.kind, id)} />
              ))}
            </div>
          )}
          {plan?.amended && (
            // 신청 계획과 섞이지 않게 한 줄을 따로 (D92)
            <p className="flex w-full flex-wrap items-center gap-x-2" data-testid="bar-amended">
              <span className="font-semibold text-slate-700">{AMEND_PLAN}</span>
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
