/** 참여율 현황 표 위의 요약 카드 4개 (D82). '잔여 합'을 뺀 3개는 누르면 해당 인원만, 다시 누르면 전체. 값은 engine/rateStatus.ts 그대로 */
import type { ReactNode } from 'react';
import type { RateStatus, RateSummary } from '../../engine/rateStatus';
import { headcount } from '../capacity/review';
import { bpToPct } from '../cards/model';
import { InfoTip } from '../components/HintTag';
import { navStore, useNav } from '../nav';
import { cx, fmtWon } from '../util';
import { isLow, LOW_LEFT_BP, type SheetFilter } from './order';

export const FILTER_LABEL: Record<SheetFilter, string> = { amount: '추가 가능 인건비가 있는 인원', low: `잔여 ${LOW_LEFT_BP / 100}% 이하`, noSalary: '연봉 미입력' };

/** 연봉 인상 시 협약변경으로 확보 가능한 참여율의 안내 (D93) */
export const GAIN_NOTE = '연봉 인상분만큼 기존 과제 참여율을 낮추는 협약변경을 하면 확보되는 참여율';

interface CardProps {
  label: ReactNode;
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

/** 이미 넣은 과제 때문에 줄어든 뒤의 값 (주의라 주황, D102) */
const Tightest = ({ children }: { children: ReactNode }) => (
  <span className="ml-1 inline-flex items-center gap-1 align-text-bottom text-sm font-semibold whitespace-nowrap text-orange-700">
    가장 빠듯할 때 {children}
    <InfoTip label="가장 빠듯할 때 설명" hint="사람마다 잔여가 가장 낮아지는 때를 더한 보수적인 값" />
  </span>
);

/** 카드 어디를 눌러도 거름. 안에 (?)가 있어 카드 자체는 단추가 아니고, 이름이 단추(키보드·낭독용)라 누름이 카드로 올라온다 */
function FilterCard({ filter, label, ...body }: CardProps & { filter: SheetFilter }) {
  const on = useNav((s) => s.sheet.filter === filter);
  return (
    <div
      data-testid={`card-${filter}`}
      className={cx(BOX, 'cursor-pointer hover:bg-sage-50', on ? 'border-brand-700 ring-1 ring-brand-700' : 'border-sage-200')}
      onClick={() => navStore.getState().setSheet({ filter: on ? undefined : filter })}
    >
      <Body
        {...body}
        label={
          <button type="button" aria-pressed={on} title={on ? '다시 누르면 전체 보기' : '누르면 해당 인원만 보기'}>
            {label}
          </button>
        }
      />
    </div>
  );
}

/** status는 배열로 받는다: Map의 values()는 한 번 읽으면 비어서, 두 번 그리면(StrictMode) 0명이 된다 */
export function SheetCards({ summary: s, status, gainBp }: { summary: RateSummary; status: readonly RateStatus[]; /** 협약변경 시 추가 확보 가능 합. 0이면 카드 없음 (참고값, D93) */ gainBp: number }) {
  const low = status.filter(isLow);
  const over = low.filter((x) => x.remainingBp < 0).length;
  return (
    <div role="group" aria-label="요약" className={cx('grid grid-cols-2 gap-3', gainBp > 0 ? 'lg:grid-cols-[7fr_8fr_5fr_6fr_5fr]' : 'lg:grid-cols-[7fr_8fr_5fr_7fr]')}>
      <div data-testid="card-left" className={cx(BOX, 'border-sage-200')}>
        <Body label="잔여 합" note={s.limited.people > 0 ? `동시수행 상한 ${s.limited.people}명의 ${bpToPct(s.limited.remainingBp)} 포함 (새 과제 불가)` : `재직 ${s.people}명 기준`}>
          {headcount(s.remainingBp)} <span className="text-sm font-medium text-slate-600">{bpToPct(s.remainingBp)}</span>
          {s.later.people > 0 && <Tightest>{headcount(s.later.remainingBp)}</Tightest>}
        </Body>
      </div>
      <FilterCard filter="amount" label="추가 가능 인건비 (연간)" note={`연봉 있는 ${s.withSalary}명 기준`}>
        {fmtWon(s.amount)}
        {s.later.amount < s.amount && <Tightest>{fmtWon(s.later.amount)}</Tightest>}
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
