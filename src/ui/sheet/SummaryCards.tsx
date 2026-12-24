/** 참여율 현황 표 위의 요약 카드 4개 (D82). 누르면 해당 인원만, 다시 누르면 전체. 값은 engine/rateStatus.ts 그대로 */
import type { ReactNode } from 'react';
import type { RateStatus, RateSummary } from '../../engine/rateStatus';
import { headcount } from '../capacity/review';
import { bpToPct } from '../cards/model';
import { navStore, useNav } from '../nav';
import { cx, fmtWon } from '../util';
import { isLow, LOW_LEFT_BP, type SheetFilter } from './order';

export const FILTER_LABEL: Record<SheetFilter, string> = { left: '잔여가 있는 인원', amount: '추가 가능 인건비가 있는 인원', low: `잔여 ${LOW_LEFT_BP / 100}% 이하`, noSalary: '연봉 미입력' };

function Card({ filter, label, note, warn, children }: { filter: SheetFilter; label: string; note?: string; warn?: boolean; children: ReactNode }) {
  const on = useNav((s) => s.sheet.filter === filter);
  return (
    <button
      type="button"
      data-testid={`card-${filter}`}
      aria-pressed={on}
      title={on ? '다시 누르면 전체 보기' : '누르면 해당 인원만 보기'}
      className={cx('rounded-xl border bg-white px-4 py-2.5 text-left hover:bg-sage-50', on ? 'border-brand-700 ring-1 ring-brand-700' : 'border-sage-200')}
      onClick={() => navStore.getState().setSheet({ filter: on ? undefined : filter })}
    >
      <span className="block text-[13px] text-slate-600">{label}</span>
      <span className={cx('block text-xl font-bold tabular-nums', warn ? 'text-orange-700' : 'text-slate-900')}>{children}</span>
      <span className="block min-h-5 text-[13px] text-slate-500">{note}</span>
    </button>
  );
}

export function SheetCards({ summary: s, status }: { summary: RateSummary; status: Iterable<RateStatus> }) {
  const low = [...status].filter(isLow);
  const over = low.filter((x) => x.remainingBp < 0).length;
  return (
    <div role="group" aria-label="요약" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Card filter="left" label="잔여 합" note={s.limited.people > 0 ? `동시수행 상한 ${s.limited.people}명의 ${bpToPct(s.limited.remainingBp)} 포함 (새 과제 불가)` : `재직 ${s.people}명 기준`}>
        {bpToPct(s.remainingBp)} <span className="text-sm font-medium text-slate-600">{headcount(s.remainingBp)}</span>
      </Card>
      <Card filter="amount" label="추가 가능 인건비 (연간)" note={`연봉 있는 ${s.withSalary}명 기준`}>
        {fmtWon(s.amount)}
      </Card>
      <Card filter="low" label={`잔여 ${LOW_LEFT_BP / 100}% 이하 인원`} note={over > 0 ? `상한 초과 ${over}명 포함` : undefined} warn={low.length > 0}>
        {low.length}명
      </Card>
      <Card filter="noSalary" label="연봉 미입력 인원" note={s.noSalary > 0 ? `잔여 ${bpToPct(s.noSalaryBp)}는 금액에서 제외` : undefined} warn={s.noSalary > 0}>
        {s.noSalary}명
      </Card>
    </div>
  );
}
