/** 참여율 현황 표 위의 요약 카드 4개 (D82). '잔여 합'을 뺀 3개는 누르면 해당 인원만, 다시 누르면 전체. 값은 engine/rateStatus.ts 그대로 */
import type { ReactNode } from 'react';
import type { RateStatus, RateSummary } from '../../engine/rateStatus';
import { headcount } from '../capacity/review';
import { bpToPct } from '../cards/model';
import { navStore, useNav } from '../nav';
import { cx, fmtWon } from '../util';
import { isLow, LOW_LEFT_BP, type SheetFilter } from './order';

export const FILTER_LABEL: Record<SheetFilter, string> = { amount: '추가 가능 인건비가 있는 인원', low: `잔여 ${LOW_LEFT_BP / 100}% 이하`, noSalary: '연봉 미입력' };

/** 연봉 인상 시 협약변경으로 확보 가능한 참여율의 안내 (D93) */
export const GAIN_NOTE = '연봉 인상분만큼 기존 과제 참여율을 낮추는 협약변경을 하면 확보되는 참여율';

interface CardProps {
  label: string;
  note?: string;
  /** 주의(주황). 빨강은 100% 초과에만 씀 */
  warn?: boolean;
  children: ReactNode;
}
const BOX = 'min-w-0 rounded-xl border bg-white px-3 py-1.5 text-left';

/** 두 줄: 이름과 설명 / 값. 표에 더 많은 사람이 보이게 낮게 둠 (D101) */
const Body = ({ label, note, warn, children }: CardProps) => (
  <>
    <span className="block truncate text-[13px] text-slate-500" title={note}>
      <span className="text-slate-700">{label}</span>
      {note && ` · ${note}`}
    </span>
    <span className={cx('block text-lg leading-6 font-bold tabular-nums', warn ? 'text-orange-700' : 'text-slate-900')}>{children}</span>
  </>
);

/** 앞으로 줄어든 뒤의 값 (주의라 주황) */
const Later = ({ title, children }: { title: string; children: ReactNode }) => (
  <span className="ml-1 text-sm font-semibold whitespace-nowrap text-orange-700" title={title}>
    → 앞으로 {children}
  </span>
);

function FilterCard({ filter, ...body }: CardProps & { filter: SheetFilter }) {
  const on = useNav((s) => s.sheet.filter === filter);
  return (
    <button
      type="button"
      data-testid={`card-${filter}`}
      aria-pressed={on}
      title={on ? '다시 누르면 전체 보기' : '누르면 해당 인원만 보기'}
      className={cx(BOX, 'grid grid-cols-1 content-start hover:bg-sage-50', on ? 'border-brand-700 ring-1 ring-brand-700' : 'border-sage-200')}
      onClick={() => navStore.getState().setSheet({ filter: on ? undefined : filter })}
    >
      <Body {...body} />
    </button>
  );
}

/** status는 배열로 받는다: Map의 values()는 한 번 읽으면 비어서, 두 번 그리면(StrictMode) 0명이 된다 */
export function SheetCards({ summary: s, status, gainBp }: { summary: RateSummary; status: readonly RateStatus[]; /** 협약변경 시 추가 확보 가능 합. 0이면 카드 없음 (참고값, D93) */ gainBp: number }) {
  const low = status.filter(isLow);
  const over = low.filter((x) => x.remainingBp < 0).length;
  const laterWhy = `이미 넣은 과제 때문에 잔여가 줄어드는 ${s.later.people}명은 가장 낮은 때의 값으로 더함`;
  return (
    <div role="group" aria-label="요약" className={cx('grid grid-cols-2 gap-3', gainBp > 0 ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
      <div data-testid="card-left" className={cx(BOX, 'border-sage-200')}>
        <Body label="잔여 합" note={s.limited.people > 0 ? `동시수행 상한 ${s.limited.people}명의 ${bpToPct(s.limited.remainingBp)} 포함 (새 과제 불가)` : `재직 ${s.people}명 기준`}>
          {headcount(s.remainingBp)} <span className="text-sm font-medium text-slate-600">{bpToPct(s.remainingBp)}</span>
          {s.later.people > 0 && <Later title={laterWhy}>{headcount(s.later.remainingBp)}</Later>}
        </Body>
      </div>
      <FilterCard filter="amount" label="추가 가능 인건비 (연간)" note={`연봉 있는 ${s.withSalary}명 기준`}>
        {fmtWon(s.amount)}
        {s.later.amount < s.amount && <Later title={laterWhy}>{fmtWon(s.later.amount)}</Later>}
      </FilterCard>
      <FilterCard filter="low" label={`잔여 ${LOW_LEFT_BP / 100}% 이하 인원`} note={over > 0 ? `상한 초과 ${over}명 포함` : undefined} warn={low.length > 0}>
        {low.length}명
      </FilterCard>
      <FilterCard filter="noSalary" label="연봉 미입력 인원" note={s.noSalary > 0 ? `잔여 ${bpToPct(s.noSalaryBp)}는 금액에서 제외` : undefined} warn={s.noSalary > 0}>
        {s.noSalary}명
      </FilterCard>
      {gainBp > 0 && (
        <div data-testid="card-gain" className={cx(BOX, 'border-dashed border-sage-300')} title={GAIN_NOTE}>
          <Body label="협약변경 시 추가 확보 가능 합" note="참고 · 잔여 합·금액에 넣지 않음">
            {bpToPct(gainBp)}
          </Body>
        </div>
      )}
    </div>
  );
}
