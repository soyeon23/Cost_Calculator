/**
 * 신규 과제 검토의 사람 목록 (D108): 왼쪽 '더 넣을 수 있는 사람', 오른쪽 '배정된 사람'. 두 칸이 각각 안에서만 스크롤되어 늘 함께 보인다.
 * 왼쪽은 고를 때 필요한 것(더 넣을 수 있음·3책5공·연봉)만 보이고, 참여율과 지급구분은 배정한 뒤 오른쪽에서 고친다(배정 전에 정하려면 이름 앞 화살표).
 * 한 사람은 두 줄(D109): 참여율 숫자가 곧 입력칸이고, 연봉은 보기를 켰을 때만, 최대·협약변경 시점은 펼치면 보인다.
 * 넣거나 빼면 그 줄을 잠깐 강조하고, 함께 바뀐 사람과 [되돌리기]를 오른쪽 칸 위에 보인다.
 * 나란히 놓기에 좁으면(상자 폭 980px 미만) 배정된 사람만 보이고 [+ 사람 넣기]로 왼쪽 칸이 옆에서 열린다.
 */
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import type { CapacityScenario, ReviewPick } from '../../domain/types';
import type { FundKind } from '../../engine/fundKind';
import { directMinRate } from '../../engine/minRate';
import type { ReviewPerson, ReviewResult } from '../../engine/projectReview';
import { resolvePreset } from '../../rules';
import { useApp } from '../../store';
import { FUND_TONE, FundChip, fundSelectCls } from '../components/Fund';
import { HintText, InfoTip } from '../components/HintTag';
import { LimitCount, LimitTip } from '../components/LimitCount';
import { Secret, SecretGroup, SecretScope } from '../components/Secret';
import { navStore } from '../nav';
import { btn, cx, fmtWon, inputCls, RATE_TONE_TEXT, rateTone } from '../util';
import { fmtBp } from './model';
import { AmendTag, PersonYears } from './ReviewPlanFields';
import {
  amendParts, canCashText, changesText, findPeople, fixedErrorText, fundWhy, GROUP_LABEL, groupOf, judgeChip, KIND_LABEL, LATER_TITLE, laterText, limitText,
  maxHint, minRateText, MORE_LABEL, moreBasis, outText, PICK_LABEL, pickedBy, pickRate, planChanges, salaryText, sortReview, USABLE_HINT,
  type ReviewGroup,
} from './review';

/** 방금 넣거나 뺀 일. no = 몇 번째인지(같은 사람을 다시 넣어도 다시 강조). toCash = 한꺼번에 현금으로 바꾼 사람들, fewest = 최소 인원으로 바꿈(명) */
export interface IncludeChange {
  no: number;
  personId?: string;
  toCash?: readonly string[];
  fewest?: number;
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
const TD = 'px-2 py-1 align-top';
const TH = 'sticky top-0 z-[1] bg-sage-50 px-2 py-1.5 font-medium whitespace-nowrap';
const FILTERS = [['all', '전체'], ['cash', '현금'], ['inKind', '현물']] as const;
const RATE_TIP = '숫자를 지우고 새로 넣으면 그 값으로 고정하고, 나머지 사람만 배정 방식대로 다시 배정\n모두 지우고 칸을 벗어나면 다시 자동 · 0이면 이 과제에 넣지 않음';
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
  const changes = change ? planChanges(change.before, r.proposal, change.personId ?? '', nameOf) : [];
  const changed = new Set(changes.map((x) => x.personId));

  const changeNo = change?.no;
  const actor = change?.personId;
  useEffect(() => {
    if (changeNo === undefined) return;
    // 옮겨 간 줄이 칸 안에서 보이게. 페이지는 움직이지 않음
    const row = actor === undefined ? undefined : root.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(actor)}"]`);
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
          {change.fewest ? `최소 인원 ${change.fewest}명으로 바꿈` : change.toCash ? `${change.toCash.length}명 현금으로 바꿈` :`${nameOf(change.personId!)} ${change.on ? `넣음${actorPick ? ` (${pickRate(actorPick)})` : ''}` : '뺌'}`}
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
          <div className="flex flex-wrap items-center gap-2 border-b border-sage-200 bg-slate-50 px-3 py-1.5">
            <div className="flex w-full items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-800" data-testid="group-more">
                {GROUP_LABEL.more} {more.length}명
              </h3>
              <LimitTip presets={presets} />
              <span className="ml-auto text-xs text-slate-500" data-testid="more-basis">
                {moreBasis(scenario)}
              </span>
              {drawer && (
                <button type="button" className={cx(btn.link, '@min-[980px]:hidden')} onClick={closeDrawer}>
                  닫기
                </button>
              )}
            </div>
            <div className="flex w-full flex-wrap items-center gap-2">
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

        <section aria-label={GROUP_LABEL.picked} data-pane="picked" className={cx(PANE, PANE_HEIGHT, 'border-brand-500')}>
          {/* 합계 금액은 하단 바에만 (D109) */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-brand-200 bg-brand-50 px-3 py-1.5 text-brand-900">
            <h3 className="text-sm font-semibold tabular-nums" data-testid="group-picked">
              {GROUP_LABEL.picked} {picked.length}명
            </h3>
            {/* 두 칸을 나란히 놓을 수 있으면 숨김 */}
            <button ref={opener} type="button" aria-expanded={drawer} className="ml-auto rounded-md border border-brand-600 bg-white px-3 py-1 text-sm font-semibold text-brand-800 hover:bg-brand-100 @min-[980px]:hidden" onClick={openDrawer}>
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

/** 줄마다 있는 버튼이라 채우지 않음. 채운 진녹색은 '과제 만들기'에만 (D109) */
const ACTION = 'h-7 w-[4.5rem] rounded-md border bg-white text-sm font-semibold whitespace-nowrap';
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
          <NameCell {...props} nameButton={false}>
            {removed && <span className="rounded bg-slate-200 px-1 whitespace-nowrap text-slate-700">직접 뺌</span>}
            <Annual person={p} />
          </NameCell>
        </td>
        <td className={cx(TD, 'text-right tabular-nums')}>
          <span className="text-base leading-7 font-semibold">
            <MaxRate person={p} byYear={byYearOf(scenario)} />
          </span>
          <span className="block text-xs text-slate-500">
            <span className="whitespace-nowrap">
              지금{' '}
              <span data-testid={`now-${id}`} data-tone={tone} className={RATE_TONE_TEXT[tone]}>
                {nowBp === undefined ? '-' : fmtBp(nowBp)}
              </span>
              {p.undecided && ' · 미정 포함'}
            </span>{' '}
            <FundChip kind={p.fund} />
          </span>
        </td>
        <td className={cx(TD, 'w-px text-right')}>
          {addable && (
            <button type="button" aria-label={`${p.name} 배정에 넣기`} className={cx(ACTION, 'border-brand-600 text-brand-800 hover:bg-brand-100')} onClick={() => props.onInclude(id, true)}>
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

/** 오른쪽 칸의 한 줄: 이번 배정(숫자가 곧 입력칸. 자동 값은 자리표시라 비우면 다시 자동), 금액, 지급구분, [✕ 빼기] */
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
          <NameCell {...props} nameButton>
            {pick && isLead ? (
              <span className="rounded bg-brand-50 px-1 whitespace-nowrap text-brand-900" data-testid={`lead-${id}`}>
                연구책임자
              </span>
            ) : (
              // 자동이 보통이라 직접 넣은 사람만 표시 (D109)
              pickedBy(scenario, id) === BY_HAND && (
                <span data-testid={`by-${id}`} title="직접 고르거나 참여율을 넣음" className="rounded bg-brand-100 px-1 whitespace-nowrap text-brand-900">
                  {BY_HAND}
                </span>
              )
            )}
          </NameCell>
        </td>
        <td className={cx(TD, 'text-right tabular-nums')}>
          <span className="relative inline-block whitespace-nowrap">
            <DirectRate {...props} error={error} auto={fixed === undefined && pick && !pick.years ? pickRate(pick).replace('%', '') : undefined} />
            {/* 함께 바뀐 줄 강조. 입력칸을 다시 만들지 않게 위에 겹침 */}
            {props.changed > 0 && <span key={props.changed} aria-hidden className="flash pointer-events-none absolute inset-0 rounded-md mix-blend-multiply" />}
          </span>
          <span className="block text-xs text-slate-500">
            {fixed === undefined && pick && '자동 '}
            <span data-testid={`pick-${id}`}>
              {fixed !== undefined && !error && plan && <span className="rounded bg-slate-200 px-1 text-slate-700">직접</span>}
              {/* 숫자는 바로 위 입력칸에 보이므로 낭독기에만. 연차마다 다르면 글자로 보임 */}
              {pick?.years ? (
                <span className="text-[13px] font-semibold text-brand-800">
                  <Unbroken text={pickRate(pick)} />
                </span>
              ) : pick ? (
                <span className="sr-only">{pickRate(pick)}</span>
              ) : fixed === 0 && plan ? (
                <span className="sr-only">0%</span>
              ) : (
                '-'
              )}
            </span>
          </span>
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
        <td className={cx(TD, 'text-right leading-7 whitespace-nowrap tabular-nums')}>
          <span className="text-slate-500">
            <span data-testid={`now-${id}`}>{nowBp === undefined ? '-' : fmtBp(nowBp)}</span> →{' '}
          </span>
          <span data-testid={`total-${id}`}>{totalBp === undefined ? <span className="text-slate-400">-</span> : <Total nowBp={nowBp ?? 0} totalBp={totalBp} limitBp={limitBp} />}</span>
          {p.undecided && <span className="block text-xs text-slate-500">미정 포함</span>}
        </td>
        <td className={cx(TD, 'text-right whitespace-nowrap tabular-nums')}>
          {p.salaries.length > 0 && (
            <span data-testid={`amount-${id}`} className="leading-7 font-semibold">
              {after?.amount === undefined || !pick ? '-' : <Secret kind="personAmount" text={fmtWon(after.amount)} label={`${p.name} 이번 배정 금액`} />}
            </span>
          )}
          {/* 금액의 눈 버튼이 연봉도 함께 보임 (한 사람은 SecretScope 하나) */}
          <span className="block">
            <Annual person={p} />
          </span>
        </td>
        <td className={cx(TD, 'whitespace-nowrap')}>
          <FundPick {...props} />
        </td>
        <td className={cx(TD, 'w-px text-right')}>
          {!isLead && (
            <button type="button" aria-label={`${p.name} 배정에서 빼기`} className={cx(ACTION, 'border-slate-300 text-slate-700 hover:border-red-600 hover:bg-red-50 hover:text-red-700 focus-visible:border-red-600 focus-visible:text-red-700')} onClick={() => props.onInclude(id, false)}>
              ✕ 빼기
            </button>
          )}
        </td>
      </tr>
      {open && (
        <DetailRow {...props} colSpan={6} leftBp={after?.leftBp} max>
          {plan && (pick || amended.length > 0) && <PersonYears plan={plan} person={p} />}
        </DetailRow>
      )}
    </SecretScope>
  );
}

const BY_HAND = '직접 넣음';

/** 첫 줄 이름·직급, 둘째 줄 3책5공·참여 기간·판정·이름표(children). 왼쪽 칸에서는 이름을 눌러도 배정에 넣도록 화살표만 펼치기 버튼 */
function NameCell({ scenario, result: r, person: p, open, onFlip, nameButton, children }: RowProps & { nameButton: boolean; children: ReactNode }) {
  const id = p.personId;
  const chip = judgeChip(p, scenario, r.proposal?.some((x) => x.personId === id));
  return (
    <>
      <button type="button" data-expand aria-expanded={open} aria-label={`${p.name} 자세히 ${open ? '접기' : '펼치기'}`} title="연봉 · 최대 참여율 · 기존 과제 종료 시점 · 연차별 배정" className="leading-7 font-medium whitespace-nowrap text-slate-900 hover:underline" onClick={onFlip}>
        <span aria-hidden className={cx('mr-1 text-slate-500', !nameButton && 'rounded px-1 hover:bg-sage-200')}>
          {open ? '▾' : '▸'}
        </span>
        {nameButton && p.name}
      </button>
      {!nameButton && <span className="font-medium whitespace-nowrap text-slate-900">{p.name}</span>}{' '}
      {p.position && <span className="text-[13px] break-keep text-slate-500">{p.position}</span>}
      <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 tabular-nums">
        <span className="whitespace-nowrap" data-testid={`limit-${id}`} title={`3책5공 ${limitText(p)}`}>
          <LimitCount s={p} />
        </span>
        {p.span && (
          <span>
            참여 <span className="whitespace-nowrap">{p.span.start}~</span>
            <wbr />
            <span className="whitespace-nowrap">{p.span.end}</span>
          </span>
        )}
        {chip && (
          <span data-testid={`judge-${id}`} className={cx('max-w-56 rounded-md px-1.5 break-keep', CHIP_TONE[chip.tone])}>
            {chip.text}
          </span>
        )}
        {children}
      </span>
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

/** 둘째 줄의 연봉. 가린 동안에는 자리를 차지하지 않음 (펼치면 가린 채로 보이고 눈 버튼이 있음) */
function Annual({ person: p }: { person: ReviewPerson }) {
  const id = p.personId;
  if (p.salaries.length === 0)
    return (
      <button type="button" data-testid={`salary-${id}`} className="text-xs text-brand-700 hover:underline" aria-label={`${p.name} 연봉 미입력 · 인력 정보 수정`} onClick={() => openPerson(id)}>
        연봉 미입력
      </button>
    );
  return (
    <SecretGroup label={`${p.name} 연봉`}>
      {(money, _eye, shown) =>
        shown && (
          <span className="text-xs whitespace-pre-line text-slate-600 tabular-nums" data-testid={`annual-${id}`}>
            연봉 {money(salaryText(p))}
          </span>
        )
      }
    </SecretGroup>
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

/**
 * 배정 참여율 입력칸 (D110). 자동으로 정한 값(auto)도 진짜 글자라 한 자리씩 지우고 고칠 수 있음.
 * 넣는 대로 다시 배정하되, 지우는 중에 거치는 값(글자가 줄어드는 동안, 0, 최소 참여율 미만)은 칸을 벗어나거나 Enter를 누를 때 반영: 고치는 동안 오류가 뜨거나 다른 사람 배정이 사라지지 않게
 */
function RateInput({ value, auto, min, onChange, ...props }: { value: number | undefined; auto: string | undefined; min: number; onChange: (v: number | undefined) => void; ariaLabel: string; invalid: boolean }) {
  /** 입력 중인 글자. value = 그때 반영한 값. 되돌리기 등으로 값이 바뀌면 글자는 버림 */
  const [typing, setTyping] = useState<{ text: string; value: number | undefined }>();
  const live = typing && typing.value === value ? typing : undefined;
  const shown = live ? live.text : value !== undefined ? String(value) : (auto ?? '');
  const read = (t: string) => {
    const n = Math.floor(Math.round(Number(t) * 1e6) / 1e4) / 100; // 소수 둘째 자리까지
    return t === '' || !Number.isFinite(n) ? undefined : Math.min(1000, n);
  };
  const commit = () => {
    if (!live) return;
    const n = read(live.text);
    setTyping(undefined);
    if (n !== value) onChange(n);
  };
  return (
    <input
      inputMode="decimal"
      aria-label={props.ariaLabel}
      placeholder="자동"
      aria-invalid={props.invalid || undefined}
      className={cx(inputCls, 'h-7 w-16 py-0 text-right font-bold text-brand-800 tabular-nums', props.invalid && 'border-red-500!')}
      value={shown}
      onChange={(e) => {
        const text = e.target.value.replace(/[^\d.]/g, '');
        const n = read(text);
        const now = n !== undefined && n > 0 && n >= min && text.length >= shown.length;
        setTyping({ text, value: now ? n : value });
        if (now && n !== value) onChange(n);
      }}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
}

/** auto = 자동으로 정한 값 */
function DirectRate({ person: p, scenario, isLead, onFixed, error, auto }: RowProps & { error: NonNullable<ReviewResult['fixedErrors']>[number] | undefined; auto?: string | undefined }) {
  return (
    <>
      <RateInput ariaLabel={`${p.name} 배정 참여율`} auto={auto} min={directMinRate(scenario, isLead ? 'PI' : 'member')} invalid={error !== undefined} value={scenario.fixedRates?.[p.personId]} onChange={(v) => onFixed(p.personId, v)} /> %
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
      <span aria-hidden className="mt-0.5 ml-auto flex h-1.5 w-16 overflow-hidden rounded-full bg-sage-200">
        <span className="h-full bg-slate-400" style={{ width: width(nowBp) }} />
        <span className="h-full bg-brand-600" style={{ width: width(Math.max(0, totalBp - nowBp)) }} />
      </span>
    </>
  );
}

/** max = 줄에 없는 '더 넣을 수 있음' 값도 보임 (배정된 사람) */
function DetailRow({ scenario, person: p, colSpan, leftBp, max, children }: RowProps & { colSpan: number; leftBp?: number | undefined; max?: boolean; children: ReactNode }) {
  return (
    <tr className="bg-sage-50/60" data-testid={`detail-${p.personId}`}>
      <td colSpan={colSpan} className="space-y-3 px-4 pt-1 pb-3">
        {children}
        <Details person={p} why={maxHint(p, byYearOf(scenario))} leftBp={leftBp} max={max && <MaxRate person={p} byYear={byYearOf(scenario)} />} />
      </td>
    </tr>
  );
}

/** 펼치면 보이는 내용: 연봉·최대 인건비, 기존 과제 종료 시점, 근거 */
function Details({ person: p, why, leftBp, max }: { person: ReviewPerson; why: string; leftBp: number | undefined; max: ReactNode }) {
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
      {max && row(MORE_LABEL, max)}
      {row(`${MORE_LABEL} 근거`, why)}
      {p.later.length > 0 && row(LATER_TITLE, <span data-testid={`later-full-${p.personId}`}>{laterText(p)}</span>)}
      {leftBp !== undefined && row('배정 후 잔여', fmtBp(leftBp))}
      {row('지급구분 이유', <span data-testid={`fund-why-${p.personId}`}>{[fundWhy(p), ...(p.fundReason ? [canCashText(p), p.fundReason] : [])].join('\n')}</span>)}
    </dl>
  );
}
