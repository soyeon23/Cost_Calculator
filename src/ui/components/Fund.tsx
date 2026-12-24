/**
 * 지급구분 표시 (D82): 현금과 현물은 같은 모양의 채운 칩, 색만 다름(현금 파랑 · 현물 주황 바탕). 표·드롭다운·요약 카드·툴팁이 모두 이 색을 쓴다.
 * 초록은 앱 기본색이라 쓰지 않는다. 상태의 주의(주황 글씨)와는 채운 바탕 + 진한 글씨로 구분한다.
 */
import type { FundKind } from '../../engine/fundKind';
import { cx } from '../util';

const LABEL: Record<FundKind, string> = { cash: '현금', inKind: '현물' };
export const FUND_TONE: Record<FundKind, string> = { cash: 'bg-blue-100 text-blue-800', inKind: 'bg-orange-200 text-orange-950' };

export function FundChip({ kind, title, className }: { kind: FundKind; title?: string; className?: string }) {
  return (
    <span title={title} data-fund={kind} className={cx('inline-block shrink-0 rounded px-1.5 text-xs leading-5 font-medium whitespace-nowrap', FUND_TONE[kind], className)}>
      {LABEL[kind]}
    </span>
  );
}

/** 문장 속의 '현금'·'현물'에 같은 색을 입힘. 글자는 그대로 */
export function FundWords({ text }: { text: string }) {
  return (
    <>
      {text.split(/(현금|현물)/).map((t, i) =>
        t === LABEL.cash || t === LABEL.inKind ? (
          <span key={i} className={cx('rounded px-1', FUND_TONE[t === LABEL.cash ? 'cash' : 'inKind'])}>
            {t}
          </span>
        ) : (
          t
        ),
      )}
    </>
  );
}

/** 지급구분을 고르는 칸(select): 고른 값의 색. 다르게 섞여 있으면 색 없음 */
export const fundSelectCls = (kind: FundKind | undefined) => (kind === 'cash' ? 'bg-blue-100! text-blue-800! border-blue-200!' : kind === 'inKind' ? 'bg-orange-200! text-orange-950! border-orange-300!' : undefined);
