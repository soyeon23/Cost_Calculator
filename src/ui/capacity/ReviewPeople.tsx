/**
 * 신규 과제 검토의 사람 목록 (D108): 왼쪽 '더 넣을 수 있는 사람', 오른쪽 '배정된 사람'. 두 칸이 각각 안에서만 스크롤되어 늘 함께 보인다.
 * 왼쪽은 고를 때 필요한 것(더 넣을 수 있음·3책5공·연봉)만 보이고, 참여율과 지급구분은 배정한 뒤 오른쪽에서 고친다(배정 전에 정하려면 이름 앞 화살표).
 * 넣거나 빼면 그 줄을 잠깐 강조하고, 함께 바뀐 사람과 [되돌리기]를 오른쪽 칸 위에 보인다.
 * 나란히 놓기에 좁으면(상자 폭 980px 미만) 배정된 사람만 보이고 [+ 사람 넣기]로 왼쪽 칸이 옆에서 열린다.
 */
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import type { CapacityScenario, ReviewPick } from '../../domain/types';
import type { FundKind } from '../../engine/fundKind';
import type { ReviewPerson, ReviewResult } from '../../engine/projectReview';
import { resolvePreset } from '../../rules';
import { useApp } from '../../store';
import { FUND_TONE, FundChip, fundSelectCls } from '../components/Fund';
import { HintText, InfoTip } from '../components/HintTag';
import { LimitCount, LimitTip } from '../components/LimitCount';
import { PercentInput } from '../components/inputs';
import { Secret, SecretGroup, SecretScope } from '../components/Secret';
import { navStore } from '../nav';
import { btn, cx, fmtWon, inputCls, RATE_TONE_TEXT, rateTone } from '../util';
import { fmtBp } from './model';
import { AmendTag, PersonYears } from './ReviewPlanFields';
import {
  AMEND_WHEN, amendParts, canCashText, changesText, findPeople, fixedErrorText, fundWhy, GROUP_LABEL, groupOf, judgeChip, KIND_LABEL, LATER_TITLE, laterText, limitText,
  maxHint, minRateText, MORE_LABEL, moreBasis, outText, PICK_LABEL, pickedBy, pickRate, planChanges, salaryText, sortReview, USABLE_HINT,
  type ReviewGroup,
} from './review';

/** 방금 넣거나 뺀 일. no = 몇 번째인지(같은 사람을 다시 넣어도 다시 강조) */
export interface IncludeChange {
  no: number;
  personId: string;
  on: boolean;
  before: ReviewPick[] | undefined;
}

export interface PeopleProps {
  scenario: CapacityScenario;
  result: ReviewResult;
  onFund: (personId: string, fund: FundKind) => void;
  onFixed: (personId: string, rate: number | undefined) => void;
  /** [+ 넣기] / [✕ 빼기] */
  onInclude: (personId: string, on: boolean) => void;
  change: IncludeChange | undefined;
  onUndo: () => void;
}

/** 두 칸의 높이: 상단 탭과 하단 요약 바(끝자리 조정 줄까지 약 9.5rem)를 뺀 화면 높이. 칸 안에서만 스크롤 */
const PANE_HEIGHT = 'max-h-[max(20rem,calc(100vh-16.5rem))]';
const PANE = 'flex min-w-0 flex-col overflow-hidden rounded-xl border bg-white';
const TD = 'px-2 py-2 align-top';
const TH = 'sticky top-0 z-[1] bg-sage-50 px-2 py-1.5 font-medium whitespace-nowrap';
const FILTERS = [['all', '전체'], ['cash', '현금'], ['inKind', '현물']] as const;
const RATE_TIP = '직접 넣으면 그 값 그대로 고정하고 나머지 사람만 배정 방식대로 배정\n비우면 자동 · 0이면 이 과제에 넣지 않음';
const openPerson = (id: string) => navStore.getState().openPanel({ kind: 'person', id, section: 'salary' });
/** 참여율 칸인지 (이름 찾기 칸은 아님) */
const isRateInput = (el: EventTarget | null) => el instanceof HTMLInputElement && el.type !== 'search';

export function ReviewPeople(props: PeopleProps) {
  const { scenario, result: r, onInclude, change, onUndo } = props;
  const presets = useApp((x) => x.dataset.presets);
  const limitBp = resolvePreset(presets, scenario.rulePresetId).maxTotalRate * 100;
  /** 자세히 펼친 사람 */
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const flip = (id: string) => setOpened((now) => new Set(now.has(id) ? [...now].filter((x) => x !== id) : [...now, id]));
  const [outOpen, setOutOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [fund, setFund] = useState<(typeof FILTERS)[number][0]>('all');
  /** 좁은 화면에서 왼쪽 칸을 열었는지 */
  const [drawer, setDrawer] = useState(false);
  /** 참여율을 넣는 동안에는 줄이 다른 칸으로 옮겨 가지 않게 묶음을 붙잡아 둠. 칸을 벗어나면 다시 묶음 */
  const [held, setHeld] = useState<ReadonlyMap<string, ReviewGroup>>();
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const undo = useRef<HTMLButtonElement>(null);

  const lead = scenario.staffing?.kind === 'roles' && scenario.staffing.pi ? scenario.piPersonId : undefined;
  const now = new Map(r.persons.map((p) => [p.personId, groupOf(p, r, scenario)]));
  const people = sortReview(r.persons).sort((a, b) => Number(b.personId === lead) - Number(a.personId === lead));
  const inGroup = (g: ReviewGroup) => people.filter((p) => (held?.get(p.personId) ?? now.get(p.personId)) === g);
  const [picked, more, out] = [inGroup('picked'), inGroup('more'), inGroup('out')];
  const filtering = query.trim() !== '' || fund !== 'all';
  const [moreShown, outFound] = [findPeople(more, query, fund), findPeople(out, query, fund)];
  // 접어도 직접 넣은 값이 있는 줄은 보임 (오류를 고칠 수 있게). 이름을 찾는 중이면 제외된 사람도 보임
  const outShut = !outOpen && query.trim() === '';
  const outShown = outShut ? outFound.filter((p) => scenario.fixedRates?.[p.personId] !== undefined) : outFound;

  const nameOf = (id: string) => r.persons.find((p) => p.personId === id)?.name ?? id;
  const changes = change ? planChanges(change.before, r.proposal, change.personId, nameOf) : [];
  const changed = new Set(changes.map((x) => x.personId));

  const changeNo = change?.no;
  const actor = change?.personId;
  useEffect(() => {
    if (changeNo === undefined) return;
    // 옮겨 간 줄이 칸 안에서 보이게. 페이지는 움직이지 않음
    const row = root.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(actor!)}"]`);
    const box = row?.closest<HTMLElement>('[data-scroll]');
    if (row && box) {
      const [a, b] = [row.getBoundingClientRect(), box.getBoundingClientRect()];
      if (a.top < b.top + 40 || a.bottom > b.bottom) box.scrollTop += a.top - b.top - 48;
    }
    // 누른 버튼이 사라져 키보드 위치를 잃지 않게
    if (document.activeElement === document.body) undo.current?.focus({ preventScroll: true });
  }, [changeNo, actor]);

  const openDrawer = () => {
    setDrawer(true);
    requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
  };
  const closeDrawer = () => {
    setDrawer(false);
    requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
  };

  const actorPick = r.proposal?.find((x) => x.personId === actor);
  const notice = change && (
    <div role="status" data-testid="include-change" className="flex items-start gap-2 border-b border-brand-200 bg-brand-50 px-3 py-2 text-[13px] text-brand-900 tabular-nums">
      <p className="min-w-0 flex-1 break-keep">
        <span className="font-semibold">
          {nameOf(change.personId)} {change.on ? `넣음${actorPick ? ` (${pickRate(actorPick)})` : ''}` : '뺌'}
        </span>
        {change.before && r.proposal && ` · ${changesText(changes)}`}
      </p>
      <button ref={undo} type="button" className={cx(btn.link, 'shrink-0 font-semibold whitespace-nowrap')} onClick={onUndo}>
        되돌리기
      </button>
    </div>
  );
  const row = (p: ReviewPerson) => ({ ...props, person: p, limitBp, isLead: p.personId === lead, open: opened.has(p.personId), onFlip: () => flip(p.personId), flash: p.personId === actor });

  return (
    <div className="@container">
      <div
        ref={root}
        role="group"
        aria-label="사람별 검토 결과"
        data-review-people
        className={cx('relative grid grid-cols-1 items-start gap-3 @min-[980px]:grid-cols-[minmax(0,36fr)_minmax(0,64fr)]', drawer && '@max-[980px]:min-h-[26rem]')}
        onFocus={(e) => {
          if (isRateInput(e.target)) setHeld((h) => h ?? now);
        }}
        onBlur={(e) => {
          if (!(isRateInput(e.relatedTarget) && e.currentTarget.contains(e.relatedTarget))) setHeld(undefined);
        }}
      >
        <section
          aria-label={GROUP_LABEL.more}
          data-pane="more"
          className={cx(PANE, PANE_HEIGHT, 'border-sage-300', drawer ? '@max-[980px]:absolute @max-[980px]:top-0 @max-[980px]:left-0 @max-[980px]:z-10 @max-[980px]:w-[min(26rem,100%)] @max-[980px]:shadow-xl' : '@max-[980px]:hidden')}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && drawer) closeDrawer();
          }}
        >
          <div className="space-y-2 border-b border-sage-200 bg-slate-100 px-3 py-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-800" data-testid="group-more">
                {GROUP_LABEL.more} {more.length}명
              </h3>
              <LimitTip presets={presets} />
              {drawer && (
                <button type="button" className={cx(btn.link, 'ml-auto @min-[980px]:hidden')} onClick={closeDrawer}>
                  닫기
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input ref={search} type="search" aria-label="넣을 사람 찾기" placeholder="이름·직급 찾기" className={cx(inputCls, 'h-8 min-w-28 flex-1 py-0')} value={query} onChange={(e) => setQuery(e.target.value)} />
              <span role="group" aria-label="지급구분으로 거르기" className="flex overflow-hidden rounded-md border border-sage-300 bg-white text-[13px]">
                {FILTERS.map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={fund === key} className={cx('px-2 py-1', fund === key ? 'bg-slate-700 font-medium text-white' : 'text-slate-600 hover:bg-sage-100')} onClick={() => setFund(key)}>
                    {label}
                  </button>
                ))}
              </span>
            </div>
          </div>
          {drawer && notice}
          <div className="relative min-h-0 flex-1 overflow-y-auto" data-scroll>
            <table className="w-full text-sm" aria-label={GROUP_LABEL.more}>
              <thead className="text-left text-[13px] text-slate-600">
                <tr>
                  <th className={TH}>이름</th>
                  <th className={cx(TH, 'text-right')}>
                    {MORE_LABEL} <InfoTip label={`${MORE_LABEL} 설명`} hint={USABLE_HINT} />
                    <span className="block text-xs font-normal text-slate-500" data-testid="more-basis">
                      {moreBasis(scenario)}
                    </span>
                  </th>
                  <th className={TH}>
                    <span className="sr-only">넣기</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {moreShown.map((p) => (
                  <MoreRow key={p.personId} {...row(p)} addable={p.canMember} />
                ))}
                {moreShown.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-3 py-3 text-slate-500">
                      {r.persons.length === 0 ? '대상 인원 없음' : filtering && more.length > 0 ? '찾는 조건에 맞는 사람 없음' : '더 넣을 수 있는 사람 없음'}
                    </td>
                  </tr>
                )}
                {out.length > 0 && (
                  <tr data-testid="group-out" className="border-t border-sage-200 bg-slate-100 text-slate-600">
                    <th scope="colgroup" colSpan={3} className="px-2 py-1.5 text-left font-normal">
                      <button type="button" aria-expanded={!outShut} className="font-semibold hover:underline" onClick={() => setOutOpen(!outOpen)}>
                        <span aria-hidden>{outShut ? '▸' : '▾'}</span> {GROUP_LABEL.out} {out.length}명
                      </button>
                      <span className="ml-2 text-[13px]">{outText(out)}</span>
                    </th>
                  </tr>
                )}
                {outShown.map((p) => (
                  <MoreRow key={p.personId} {...row(p)} addable={false} />
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-label={GROUP_LABEL.picked} data-pane="picked" className={cx(PANE, PANE_HEIGHT, 'border-brand-700')}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-brand-700 px-3 py-2 text-white">
            <h3 className="text-sm font-semibold tabular-nums" data-testid="group-picked">
              {GROUP_LABEL.picked} {picked.length}명{r.plan && picked.length > 0 && ` · ${fmtWon(r.plan.cash + r.plan.inKind)}`}
            </h3>
            {/* 두 칸을 나란히 놓을 수 있으면 숨김 */}
            <button ref={opener} type="button" aria-expanded={drawer} className="ml-auto rounded-md bg-white px-3 py-1 text-sm font-semibold text-brand-800 hover:bg-brand-50 @min-[980px]:hidden" onClick={openDrawer}>
              + 사람 넣기
            </button>
          </div>
          {!drawer && notice}
          <div className="relative min-h-0 flex-1 overflow-auto" data-scroll>
            {picked.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-slate-500">아직 없음 · [+ 넣기]로 고르면 여기에 나타남</p>
            ) : (
              <table className="w-full text-sm" aria-label={GROUP_LABEL.picked}>
                <thead className="text-left text-[13px] text-slate-600">
                  <tr>
                    <th className={TH}>이름</th>
                    <th className={cx(TH, 'text-right')}>
                      {PICK_LABEL} <InfoTip label="배정 참여율 설명" hint={[RATE_TIP, minRateText(scenario)].filter(Boolean).join('\n')} />
                    </th>
                    <th className={cx(TH, 'text-right')}>지금 → 합계</th>
                    <th className={cx(TH, 'text-right')}>금액</th>
                    <th className={TH}>지급구분</th>
                    <th className={TH}>
                      <span className="sr-only">빼기</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {picked.map((p) => (
                    <PickedRow key={p.personId} {...row(p)} changed={changed.has(p.personId) ? change!.no : 0} />
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

// ───────── 줄 ─────────
type RowProps = Pick<PeopleProps, 'scenario' | 'result' | 'onFund' | 'onFixed' | 'onInclude'> & { person: ReviewPerson; limitBp: number; isLead: boolean; open: boolean; onFlip: () => void; flash: boolean };

const ACTION = 'h-8 w-[4.5rem] rounded-md border text-sm font-semibold whitespace-nowrap';
const CHIP_TONE = { muted: 'bg-slate-100 text-slate-600', orange: 'bg-orange-50 text-orange-800' } as const;
const byYearOf = (s: CapacityScenario) => s.plan?.method === 'target' && s.targetByYear !== undefined;

/** '1차 20% · 2차 30%': 항목 가운데에서는 줄이 넘어가지 않게 */
const Unbroken = ({ text }: { text: string }) =>
  text.split(' · ').map((x, i) => (
    <Fragment key={i}>
      {i > 0 && ' · '}
      <span className="whitespace-nowrap">{x}</span>
    </Fragment>
  ));

/** 왼쪽 칸의 한 줄: 고를 때 필요한 것만. 줄이나 [+ 넣기]를 누르면 배정에 넣음 */
function MoreRow(props: RowProps & { addable: boolean }) {
  const { scenario, result: r, person: p, open, addable, limitBp } = props;
  const id = p.personId;
  /** 참여율을 넣던 칸을 벗어나려고 누른 것이면 배정에 넣지 않음 */
  const leaving = useRef(false);
  const nowBp = p.maxWhy?.usedBp;
  const tone = rateTone(nowBp ?? 0, limitBp);
  const removed = scenario.fixedRates?.[id] === 0;
  return (
    <SecretScope>
      <tr
        data-testid={`review-${id}`}
        data-row={id}
        title={addable ? '누르면 배정에 넣음' : undefined}
        className={cx('border-t border-sage-100', props.flash && 'flash', p.reason && 'text-slate-500', addable && 'cursor-pointer hover:bg-brand-50')}
        onMouseDown={() => {
          leaving.current = isRateInput(document.activeElement);
        }}
        onClick={(e) => {
          if (addable && !leaving.current && !(e.target as Element).closest('button, select, input')) props.onInclude(id, true);
        }}
      >
        <td className={TD}>
          <NameCell {...props} nameButton={false} />
          {removed && <span className="block w-fit rounded bg-slate-200 px-1 text-xs whitespace-nowrap text-slate-700">직접 뺌</span>}
          <Annual person={p} eye />
        </td>
        <td className={cx(TD, 'text-right tabular-nums')}>
          <span className="text-base font-semibold">
            <MaxRate person={p} byYear={byYearOf(scenario)} />
          </span>
          <Later person={p} />
          <span className="block text-xs whitespace-nowrap text-slate-500">
            지금{' '}
            <span data-testid={`now-${id}`} data-tone={tone} className={RATE_TONE_TEXT[tone]}>
              {nowBp === undefined ? '-' : fmtBp(nowBp)}
            </span>
            {p.undecided && ' · 미정 포함'}
          </span>
          <FundChip kind={p.fund} />
        </td>
        <td className={cx(TD, 'w-px text-right')}>
          {addable && (
            <button type="button" aria-label={`${p.name} 배정에 넣기`} className={cx(ACTION, 'border-brand-700 bg-brand-700 text-white hover:bg-brand-800')} onClick={() => props.onInclude(id, true)}>
              + 넣기
            </button>
          )}
        </td>
      </tr>
      {open && (
        <DetailRow {...props} colSpan={3}>
          <div className="flex flex-wrap items-start gap-x-4 gap-y-2 text-[13px]">
            <span className="flex items-center gap-1.5">
              지급구분 <FundPick {...props} />
            </span>
            <span>
              참여율 직접 입력 <DirectRate {...props} error={r.fixedErrors?.find((x) => x.personId === id)} />
            </span>
          </div>
        </DetailRow>
      )}
    </SecretScope>
  );
}

/** 오른쪽 칸의 한 줄: 이번 배정과 직접 입력, 금액, 지급구분, [✕ 빼기] */
function PickedRow(props: RowProps & { changed: number }) {
  const { scenario, result: r, person: p, limitBp, isLead, open } = props;
  const id = p.personId;
  const { plan } = r;
  const pick = r.proposal?.find((x) => x.personId === id);
  const fixed = scenario.fixedRates?.[id];
  const error = r.fixedErrors?.find((x) => x.personId === id);
  const after = plan?.people[id];
  const amended = amendParts(plan, id);
  const nowBp = p.maxWhy?.usedBp;
  const totalBp = after?.totalBp ?? nowBp;
  return (
    <SecretScope>
      <tr data-testid={`review-${id}`} data-row={id} className={cx('border-t border-sage-100', props.flash && 'flash')}>
        <td className={TD}>
          <NameCell {...props} nameButton />
          <span className="block">
            {pick && isLead ? (
              <span className="inline-block rounded bg-brand-50 px-1 text-xs whitespace-nowrap text-brand-900" data-testid={`lead-${id}`}>
                연구책임자
              </span>
            ) : (
              <By text={pickedBy(scenario, id)} id={id} />
            )}
          </span>
        </td>
        <td className={cx(TD, 'text-right tabular-nums')}>
          <span key={props.changed} data-testid={`pick-${id}`} className={cx(props.changed > 0 && 'flash')}>
            {fixed !== undefined && !error && plan && <span className="mr-1 rounded bg-slate-200 px-1 text-xs text-slate-700">직접</span>}
            {pick ? <span className={cx('font-bold text-brand-800', !pick.years && 'text-base')}>{pick.years ? <Unbroken text={pickRate(pick)} /> : pickRate(pick)}</span> : fixed === 0 && plan ? '0%' : <span className="text-slate-400">-</span>}
          </span>
          <span className="mt-0.5 block whitespace-nowrap">
            <DirectRate {...props} error={error} />
          </span>
          <span className="mt-0.5 block text-xs text-slate-500">
            최대 <MaxRate person={p} byYear={byYearOf(scenario)} />
          </span>
          <Later person={p} />
          {amended.length > 0 && (
            <span className="block text-[13px]" data-testid={`amend-${id}`}>
              <AmendTag />
              {amended.map((x) => (
                <span key={x} className="block whitespace-nowrap">
                  {x}
                </span>
              ))}
            </span>
          )}
        </td>
        <td className={cx(TD, 'text-right whitespace-nowrap tabular-nums')}>
          <span className="text-slate-500">
            <span data-testid={`now-${id}`}>{nowBp === undefined ? '-' : fmtBp(nowBp)}</span> →{' '}
          </span>
          <span data-testid={`total-${id}`}>{totalBp === undefined ? <span className="text-slate-400">-</span> : <Total nowBp={nowBp ?? 0} totalBp={totalBp} limitBp={limitBp} />}</span>
          {p.undecided && <span className="block text-xs text-slate-500">미정 포함</span>}
        </td>
        <td className={cx(TD, 'text-right whitespace-nowrap tabular-nums')}>
          {p.salaries.length > 0 && (
            <span data-testid={`amount-${id}`} className="font-semibold">
              {after?.amount === undefined || !pick ? '-' : <Secret kind="personAmount" text={fmtWon(after.amount)} label={`${p.name} 이번 배정 금액`} />}
            </span>
          )}
          {/* 배정 금액이 있으면 그 눈 버튼이 연봉도 함께 보임 (한 사람은 SecretScope 하나) */}
          <Annual person={p} eye={!pick} />
        </td>
        <td className={cx(TD, 'whitespace-nowrap')}>
          <FundPick {...props} />
        </td>
        <td className={cx(TD, 'w-px text-right')}>
          {!isLead && (
            <button type="button" aria-label={`${p.name} 배정에서 빼기`} className={cx(ACTION, 'border-red-600 bg-white text-red-700 hover:bg-red-50')} onClick={() => props.onInclude(id, false)}>
              ✕ 빼기
            </button>
          )}
        </td>
      </tr>
      {open && (
        <DetailRow {...props} colSpan={6} leftBp={after?.leftBp}>
          {plan && (pick || amended.length > 0) && <PersonYears plan={plan} person={p} />}
        </DetailRow>
      )}
    </SecretScope>
  );
}

const By = ({ text, id }: { text: ReturnType<typeof pickedBy>; id: string }) => (
  <span data-testid={`by-${id}`} title={text === '자동 추가' ? '목표 금액·필요 인력에 맞춰 앱이 넣음' : '직접 고르거나 참여율을 넣음'} className={cx('inline-block rounded px-1 text-xs whitespace-nowrap', text === '자동 추가' ? 'bg-slate-100 text-slate-600' : 'bg-brand-100 text-brand-900')}>
    {text}
  </span>
);

/** 이름·직급·3책5공·참여 기간·판정. 왼쪽 칸에서는 이름을 눌러도 배정에 넣도록 화살표만 펼치기 버튼 */
function NameCell({ scenario, result: r, person: p, open, onFlip, nameButton }: RowProps & { nameButton: boolean }) {
  const id = p.personId;
  const chip = judgeChip(p, scenario, r.proposal?.some((x) => x.personId === id));
  return (
    <>
      <button type="button" data-expand aria-expanded={open} aria-label={`${p.name} 자세히 ${open ? '접기' : '펼치기'}`} title="연봉 · 기존 과제 종료 시점 · 연차별 배정" className="font-medium whitespace-nowrap text-slate-900 hover:underline" onClick={onFlip}>
        <span aria-hidden className={cx('mr-1 text-slate-500', !nameButton && 'rounded px-1 hover:bg-sage-200')}>
          {open ? '▾' : '▸'}
        </span>
        {nameButton && p.name}
      </button>
      {!nameButton && <span className="font-medium whitespace-nowrap text-slate-900">{p.name}</span>}{' '}
      {p.position && <span className="text-[13px] break-keep text-slate-500">{p.position}</span>}
      <span className="block text-xs text-slate-500 tabular-nums" data-testid={`limit-${id}`} title={`3책5공 ${limitText(p)}`}>
        <LimitCount s={p} />
      </span>
      {p.span && (
        <span className="block text-xs text-slate-500">
          참여 <span className="whitespace-nowrap">{p.span.start}~</span>
          <wbr />
          <span className="whitespace-nowrap">{p.span.end}</span>
        </span>
      )}
      {chip && (
        <span data-testid={`judge-${id}`} className={cx('inline-block max-w-56 rounded-md px-1.5 text-xs break-keep', CHIP_TONE[chip.tone])}>
          {chip.text}
        </span>
      )}
    </>
  );
}

function MaxRate({ person: p, byYear }: { person: ReviewPerson; byYear: boolean }) {
  const years = byYear && new Set(p.byYear.map((y) => y.assignBp)).size > 1;
  return (
    <HintText hint={maxHint(p, byYear)} testId={`max-${p.personId}`} className="underline decoration-dotted underline-offset-2">
      {years ? <Unbroken text={p.byYear.map((y) => `${y.year}차 ${fmtBp(y.assignBp)}`).join(' · ')} /> : fmtBp(p.assignBp)}
    </HintText>
  );
}

const Later = ({ person: p }: { person: ReviewPerson }) =>
  p.later.length > 0 && (
    <span className="block text-xs text-slate-500" data-testid={`later-${p.personId}`}>
      {AMEND_WHEN}
      {p.later.map((x) => (
        <span key={x.from} className="block whitespace-nowrap">
          {x.from}~ {fmtBp(x.bp)}
        </span>
      ))}
    </span>
  );

function Annual({ person: p, eye: withEye }: { person: ReviewPerson; eye: boolean }) {
  const id = p.personId;
  if (p.salaries.length === 0)
    return (
      <button type="button" data-testid={`salary-${id}`} className="text-[13px] text-brand-700 hover:underline" aria-label={`${p.name} 연봉 미입력 · 인력 정보 수정`} onClick={() => openPerson(id)}>
        연봉 미입력
      </button>
    );
  return (
    // 연봉이 하나면 눈 버튼까지 한 줄에, 기간 중에 바뀌면(여러 줄) 좁은 칸에서 줄이 넘어가게
    <span className={cx('block text-xs text-slate-600 tabular-nums', salaryText(p).includes('\n') ? 'whitespace-pre-line' : 'whitespace-pre')} data-testid={`annual-${id}`}>
      <SecretGroup label={`${p.name} 연봉`}>
        {(money, eye) => (
          <>
            연봉 {money(salaryText(p))} {withEye && eye}
          </>
        )}
      </SecretGroup>
    </span>
  );
}

function FundPick({ person: p, onFund }: RowProps) {
  if (!p.canCash || p.reason) return <FundChip kind={p.fund} />;
  return (
    <select aria-label={`${p.name} 지급구분`} className={cx(inputCls, 'h-7 py-0', fundSelectCls(p.fund))} value={p.fund} onChange={(e) => onFund(p.personId, e.target.value as FundKind)}>
      {(['cash', 'inKind'] as const).map((k) => (
        <option key={k} value={k} className={FUND_TONE[k]}>
          {KIND_LABEL[k]}
          {k === p.suggested?.kind ? ' (제안)' : ''}
        </option>
      ))}
    </select>
  );
}

function DirectRate({ person: p, scenario, isLead, onFixed, error }: RowProps & { error: NonNullable<ReviewResult['fixedErrors']>[number] | undefined }) {
  return (
    <>
      <PercentInput ariaLabel={`${p.name} 배정 참여율`} className="h-7 w-16 py-0" placeholder="자동" max={1000} invalid={error !== undefined} value={scenario.fixedRates?.[p.personId]} onChange={(v) => onFixed(p.personId, v)} /> %
      {error && (
        <span className="block text-[13px] whitespace-normal text-red-700" data-testid={`fixed-error-${p.personId}`}>
          {error.kind === 'under' ? (
            <HintText hint={minRateText(scenario, isLead ? 'PI' : 'member')} className="underline decoration-dotted underline-offset-2">
              {fixedErrorText(error)}
            </HintText>
          ) : (
            fixedErrorText(error)
          )}
        </span>
      )}
    </>
  );
}

/** 배정 후 합계: 숫자 + 막대(회색 = 지금, 녹색 = 이번 배정) */
function Total({ nowBp, totalBp, limitBp }: { nowBp: number; totalBp: number; limitBp: number }) {
  const tone = rateTone(totalBp, limitBp);
  const width = (bp: number) => `${Math.min(100, (bp * 100) / limitBp)}%`;
  return (
    <>
      <span className={RATE_TONE_TEXT[tone]} data-tone={tone}>
        {fmtBp(totalBp)}
      </span>
      <span aria-hidden className="mt-1 ml-auto flex h-1.5 w-16 overflow-hidden rounded-full bg-sage-200">
        <span className="h-full bg-slate-400" style={{ width: width(nowBp) }} />
        <span className="h-full bg-brand-600" style={{ width: width(Math.max(0, totalBp - nowBp)) }} />
      </span>
    </>
  );
}

function DetailRow({ scenario, person: p, colSpan, leftBp, children }: RowProps & { colSpan: number; leftBp?: number | undefined; children: ReactNode }) {
  return (
    <tr className="bg-sage-50/60" data-testid={`detail-${p.personId}`}>
      <td colSpan={colSpan} className="space-y-3 px-4 pt-1 pb-3">
        {children}
        <Details person={p} why={maxHint(p, byYearOf(scenario))} leftBp={leftBp} />
      </td>
    </tr>
  );
}

/** 펼치면 보이는 내용: 연봉·최대 인건비, 기존 과제 종료 시점, 근거 */
function Details({ person: p, why, leftBp }: { person: ReviewPerson; why: string; leftBp: number | undefined }) {
  const row = (label: string, value: ReactNode) => (
    <>
      <dt className="text-slate-500">{label}</dt>
      <dd className="whitespace-pre-line text-slate-800 tabular-nums">{value}</dd>
    </>
  );
  return (
    <dl className="grid grid-cols-[minmax(4.5rem,auto)_1fr] gap-x-4 gap-y-1 text-[13px] break-keep" aria-label={`${p.name} 자세히`}>
      {p.salaries.length > 0 && (
        <SecretGroup label={`${p.name} 연봉·최대 인건비`}>
          {(money, eye) => (
            <>
              {row(
                '연봉',
                <span className="inline-flex items-start gap-1">
                  <span data-testid={`salary-${p.personId}`}>{money(salaryText(p))}</span>
                  {eye}
                  <button type="button" className={btn.link} aria-label={`${p.name} 인력 정보 수정`} onClick={() => openPerson(p.personId)}>
                    수정
                  </button>
                </span>,
              )}
              {row('최대 인건비', <span data-testid={`cost-${p.personId}`}>{p.amount === undefined ? '-' : money(fmtWon(p.amount))}</span>)}
            </>
          )}
        </SecretGroup>
      )}
      {row(`${MORE_LABEL} 근거`, why)}
      {p.later.length > 0 && row(LATER_TITLE, <span data-testid={`later-full-${p.personId}`}>{laterText(p)}</span>)}
      {leftBp !== undefined && row('배정 후 잔여', fmtBp(leftBp))}
      {row('지급구분 이유', <span data-testid={`fund-why-${p.personId}`}>{[fundWhy(p), ...(p.fundReason ? [canCashText(p), p.fundReason] : [])].join('\n')}</span>)}
    </dl>
  );
}
