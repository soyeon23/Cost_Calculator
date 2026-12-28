/**
 * 끝자리 조정 인원 고르기 (D96·D97). 하단 요약 바(고른 값은 검토안에 저장)와 과제 만들기 창이 함께 쓴다.
 * 계산은 engine/reviewTail.ts
 */
import type { Tail } from '../../engine/fundAdjust';
import type { ReviewPerson } from '../../engine/projectReview';
import type { TailState } from '../../engine/reviewTail';
import { FundChip } from '../components/Fund';
import { cx, fmtWon, inputCls } from '../util';
import { fmtBp } from './model';
import { KIND_LABEL } from './review';

export const TAIL_TITLE = '끝자리 조정 인원';
export const TAIL_HINT = '고른 사람의 금액에 남은 금액을 더해 목표와 정확히 맞춤\n배정 참여율은 그대로 두고 금액과 최종 참여율만 바뀜\n기간 전체 목표면 그 사람의 마지막 연차, 연차별 목표면 모자란 연차에 더함';

/** 재원 하나: 남은 금액 + 사람 고르기 + 결과. compact = 하단 요약 바의 한 줄 */
export function TailRow(props: { state: TailState; tail: Tail; people: readonly ReviewPerson[]; compact?: boolean; onChange: (personId: string) => void }) {
  const { state, tail: t, people, compact } = props;
  const changes = state.result.changes.filter((c) => c.kind === t.kind);
  const over = t.goals.filter((g) => g.gap < 0);
  const left = state.result.left[t.kind];
  const chosen = state.chosen[t.kind];
  // 최종 참여율이 그 연차에 더 넣을 수 있는 참여율을 넘으면 알림 (월 참여율 점검은 실제 참여율로 하므로 막지는 않음)
  const beyond = changes.filter((c) => c.toBp > (people.find((p) => p.personId === c.personId)?.byYear.find((y) => y.year === c.year)?.usableBp ?? Infinity));
  const warn = [
    chosen && left > 0 ? `이 사람으로는 ${fmtWon(left)}이 모자란 채 남음 (연봉의 100%까지 · 배정된 연차만)` : '',
    t.short > 0 && !t.small ? '끝자리보다 큰 부족 · 참여율이나 인원을 먼저 고치기를 권장' : '',
    beyond.length > 0 ? `${beyond.map((c) => `${c.year}차`).join('·')} 최종 참여율이 더 넣을 수 있는 참여율을 넘음 · 다른 사람 권장` : '',
    !compact && over.length > 0 ? `${over.map((g) => `${g.year ? `${g.year}차 ` : ''}목표를 ${fmtWon(-g.gap)} 넘음`).join(' · ')} · 넘은 금액은 조정하지 않음` : '',
  ].filter(Boolean);
  return (
    <div data-testid={`${compact ? 'bar-tail' : 'tail'}-${t.kind}`} className={cx(compact && 'flex flex-wrap items-center gap-x-2')}>
      <div className="flex flex-wrap items-center gap-2">
        <FundChip kind={t.kind} />
        {t.short > 0 ? <span className="tabular-nums">{compact ? `${fmtWon(t.short)}을` : `목표까지 ${fmtWon(t.short)} 남음`}</span> : <span className="text-slate-600">{over.length > 0 ? '조정할 금액 없음' : '목표와 같음 · 조정할 금액 없음'}</span>}
        {t.short > 0 && (
          <select aria-label={`${KIND_LABEL[t.kind]} ${TAIL_TITLE}`} className={inputCls} value={chosen ?? ''} onChange={(e) => props.onChange(e.target.value)}>
            <option value="">조정 안 함</option>
            {t.personIds.map((id) => (
              <option key={id} value={id}>
                {people.find((p) => p.personId === id)?.name ?? ''}
              </option>
            ))}
          </select>
        )}
        {changes.length > 0 && left === 0 && (
          <span className="text-brand-800">
            {compact && `${changes.map((c) => `${c.year}차`).join('·')} 금액에 더해 `}
            {over.length > 0 ? '모자란 연차를 목표와 같게 맞춤' : compact ? '목표와 맞춤' : '목표와 같음'}
          </span>
        )}
      </div>
      {!compact &&
        changes.map((c) => (
          <p key={c.year} className="text-[13px] text-slate-600 tabular-nums">
            {c.year}차 금액에 +{fmtWon(c.added)} · 최종 참여율 {fmtBp(c.fromBp)}
            {c.toBp !== c.fromBp && ` → ${fmtBp(c.toBp)}`} (배정 참여율은 그대로)
          </p>
        ))}
      {warn.map((w) => (
        <p key={w} className="text-[13px] text-orange-700">
          {w}
        </p>
      ))}
    </div>
  );
}
