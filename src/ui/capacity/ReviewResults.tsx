/**
 * 신규 과제 검토의 결과 (D100): 한 문장 답 → 목표 / 회사 여유 / 주의 인원 → 사람별 표(배정된 사람 · 더 넣을 수 있는 사람 · 제외).
 * 표의 숫자는 세 낱말만 쓴다: 지금 참여율 / 더 넣을 수 있음 / 이번 배정. 종료 시점·근거는 이름(더 넣을 수 있는 사람은 이름 앞 화살표)을 누르면 펼쳐진다.
 * 더 넣을 수 있는 사람의 줄이나 [+ 배정]을 누르면 배정된 사람으로 올라간다 (D104).
 * 계산은 모두 엔진 값(engine/projectReview.ts), 문구는 review.ts. 배정 금액 합계와 남은 금액, 저장·과제 만들기는 하단 바(ReviewBar)에 있다.
 */
import { Fragment, useRef, useState, type ReactNode } from 'react';
import type { CapacityScenario } from '../../domain/types';
import { monthRange, ymOf } from '../../domain/yearMonth';
import type { FundKind } from '../../engine/fundKind';
import type { ReviewPerson, ReviewPlan, ReviewResult } from '../../engine/projectReview';
import { resolvePreset } from '../../rules';
import { useApp } from '../../store';
import { ExportButton } from '../components/ExportDialog';
import { FUND_TONE, FundChip, fundSelectCls, FundWords } from '../components/Fund';
import { HintText, InfoTip } from '../components/HintTag';
import { LimitCount, LimitTip } from '../components/LimitCount';
import { PercentInput } from '../components/inputs';
import { PERSON_AMOUNT_NOTE, RevealAllButton, Secret, SecretGroup, SecretScope } from '../components/Secret';
import { navStore } from '../nav';
import { btn, cx, fmtWon, inputCls, RATE_TONE_TEXT, rateTone } from '../util';
import { fmtBp } from './model';
import { AmendTag, PersonYears } from './ReviewPlanFields';
import {
  AMEND_WHEN, amendParts, APPLY_PLAN, autoWhy, canCashText, FIXED_ERROR_TEXT, fixedErrorText, fundWhy, goalLines, GROUP_LABEL, groupOf, headcount, headline, judgeChip, KIND_LABEL, LATER_TITLE, laterText, limitText,
  maxCostHint, maxHint, METHOD_LABEL, minRateText, MORE_LABEL, moreBasis, namesText, NOW_LABEL, ORDER_LABEL, outText, PICK_LABEL, pickRate, reserveText, salaryText, sortReview, SPECIALIST_CAUTION, tallyText, USABLE_HINT,
  type ReviewGroup,
} from './review';

/** '더 넣을 수 있는 사람'은 이만큼만 먼저 보임 (직접 넣은 사람은 늘 보임) */
const MORE_ROWS = 8;
const COLUMNS = 8;

interface ResultsProps {
  scenario: CapacityScenario;
  result: ReviewResult;
  onFund: (personId: string, fund: FundKind) => void;
  onFixed: (personId: string, rate: number | undefined) => void;
  /** [+ 배정] / [빼기] (D104) */
  onInclude: (personId: string, on: boolean) => void;
}

export function Results({ scenario, result: r, onFund, onFixed, onInclude }: ResultsProps) {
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
      <div className="space-y-3 rounded-xl border border-sage-200 bg-white p-4" data-testid="review-answer">
        {r.fixedErrors && (
          <p role="alert" data-testid="fixed-errors" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            <span className="font-semibold">{FIXED_ERROR_TEXT}</span> {r.fixedErrors.map((e) => `${nameOf(e.personId)} ${fmtBp(e.rateBp)} (${fixedErrorText(e)})`).join(', ')} · 고치면 다시 배정함
          </p>
        )}
        {answer && (
          <div>
            <p data-testid="review-verdict" className={cx('text-xl font-bold tabular-nums', answer.ok ? 'text-brand-800' : 'text-orange-700')}>
              {answer.text}
            </p>
            {plan && (
              <p className="text-[13px] text-slate-500">
                {plan.amended && `${APPLY_PLAN} · `}
                {METHOD_LABEL[plan.method]}
                {plan.method === 'target' && plan.targets.length > 0 && ` · ${ORDER_LABEL[scenario.plan?.order ?? 'room']}`}
              </p>
            )}
          </div>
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
        {plan && (
          <dl className="grid grid-cols-1 gap-2 text-sm md:grid-cols-3" aria-label="결과 요약">
            <Box label="목표" testId="plan-targets">
              {goals.length === 0 ? <span className="text-slate-600">목표 금액 없음</span> : goals.map((g) => <Goal key={g.kind} {...g} />)}
            </Box>
            <Box label="회사 여유 (배정 전 → 후)" testId="after-left" hint="사업기간에 재직하는 전원의 남은 참여율 합 · 300% = 3명분">
              <Spare after={plan.after} />
            </Box>
            <Box label="주의 인원 (배정 후)" testId="review-watch">
              <Watch label="참여율 95% 이상" testId="after-busy" tally={plan.after.busy} nameOf={nameOf} />
              <Watch label="동시수행 상한" testId="after-full" tally={plan.after.full} nameOf={nameOf} />
            </Box>
          </dl>
        )}
        {plan?.toCash && <ToCash toCash={plan.toCash} nameOf={nameOf} />}
        {notes.length > 0 && (
          <p className="text-[13px] text-slate-600 tabular-nums" data-testid="plan-notes">
            {notes.join(' · ')}
          </p>
        )}
        {r.persons.some((p) => p.specialist) && (
          <p className="text-[13px] text-orange-700" data-testid="review-specialist">
            {SPECIALIST_CAUTION}
          </p>
        )}
        <Limits scenario={scenario} result={r} />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <ExportButton />
        <span className="flex items-center gap-1.5">
          <RevealAllButton />
          <InfoTip label="연봉 가리기 설명" hint={PERSON_AMOUNT_NOTE} />
        </span>
      </div>
      <PeopleTable scenario={scenario} result={r} onFund={onFund} onFixed={onFixed} onInclude={onInclude} />
    </>
  );
}

function Box({ label, testId, hint, children }: { label: string; testId: string; hint?: string; children: ReactNode }) {
  return (
    <div className="rounded-lg bg-sage-50 p-3">
      <dt className="mb-1 flex items-center gap-1 text-[13px] text-slate-600">
        {label} {hint && <InfoTip label={`${label} 설명`} hint={hint} />}
      </dt>
      <dd className="space-y-1.5 tabular-nums" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

function Goal({ kind, target, percent, ok, why }: ReturnType<typeof goalLines>[number]) {
  return (
    <div data-testid={`goal-${kind}`}>
      <div className="flex items-center gap-2">
        <FundChip kind={kind} /> <span className={cx('text-base font-semibold', !ok && 'text-orange-700')}>{percent}%</span> <span className="ml-auto text-[13px] text-slate-600">목표 {fmtWon(target)}</span>
      </div>
      <span aria-hidden className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-sage-200">
        <span className={cx('block h-full rounded-full', ok ? 'bg-brand-600' : 'bg-orange-500')} style={{ width: `${Math.min(100, percent)}%` }} />
      </span>
      {why.map((x) => (
        <p key={x} className="mt-0.5 text-[13px] text-slate-600">
          {x}
        </p>
      ))}
    </div>
  );
}

function Spare({ after }: { after: ReviewPlan['after'] }) {
  const reserve = reserveText(after);
  return (
    <>
      <p className="text-base font-semibold">
        {fmtBp(after.beforeBp)} → {fmtBp(after.leftBp)}
      </p>
      <p className="text-[13px] text-slate-600">
        {headcount(after.beforeBp)} → {headcount(after.leftBp)}
      </p>
      {after.blockedBp > 0 && <p className="text-[13px] text-slate-600">그중 {fmtBp(after.blockedBp)}는 3책5공 상한이라 새 과제에 못 씀</p>}
      {reserve && <p className={cx('text-[13px]', after.reserveShortBp > 0 ? 'text-orange-700' : 'text-slate-600')}>{reserve}</p>}
    </>
  );
}

function Watch({ label, testId, tally, nameOf }: { label: string; testId: string; tally: ReviewPlan['after']['busy']; nameOf: (id: string) => string }) {
  return (
    <p className="text-[13px] text-slate-600">
      {label}{' '}
      <span className={cx('font-semibold', tally.people > 0 ? 'text-orange-700' : 'text-slate-700')} data-testid={testId}>
        {tallyText(tally)}
      </span>
      {tally.people > 0 && <span className="block">{namesText(tally.ids, nameOf)}</span>}
    </p>
  );
}

function ToCash({ toCash, nameOf }: { toCash: NonNullable<ReviewPlan['toCash']>; nameOf: (id: string) => string }) {
  return (
    <p className="text-[13px] text-slate-600" data-testid="plan-to-cash">
      참고: {toCash.personIds.map(nameOf).join(', ')} {toCash.personIds.length}명을 현물에서 현금으로 바꾸면 현금{' '}
      {toCash.personIds.length === 1 ? <Secret kind="personAmount" text={fmtWon(toCash.gain)} label={`${nameOf(toCash.personIds[0]!)} 현금 전환 금액`} /> : fmtWon(toCash.gain)} 더 채움 ·{' '}
      {toCash.short > 0 ? `그래도 ${fmtWon(toCash.short)} 부족` : '부족 해소'}
      {toCash.inKindLoss > 0 && ` · 현물 배정은 ${fmtWon(toCash.inKindLoss)} 줄어듦`}
    </p>
  );
}

/** 이번 배정 결과가 아니라 '전부 넣으면 어디까지'인 숫자라 접어 둠 */
function Limits({ scenario, result: r }: { scenario: CapacityScenario; result: ReviewResult }) {
  const s = r.summary;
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
      <summary className="w-fit cursor-pointer text-[13px] text-brand-700 hover:underline">남은 참여율을 전부 넣으면 최대 얼마까지? (참고)</summary>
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

// ───────── 사람별 표 ─────────

/** '1차 20% · 2차 30%': 항목 가운데에서는 줄이 넘어가지 않게 */
const Unbroken = ({ text }: { text: string }) =>
  text.split(' · ').map((x, i) => (
    <Fragment key={i}>
      {i > 0 && ' · '}
      <span className="whitespace-nowrap">{x}</span>
    </Fragment>
  ));

// 표 상자가 좁으면(860px 미만) 줄마다 12칸 격자로 접고 칸 위에 열 이름을 적음 (D95·D100)
const TH = 'px-2 py-1.5 font-medium whitespace-nowrap';
const TD = 'px-2 py-2 align-top @max-[860px]:py-1 @max-[860px]:text-left @max-[860px]:before:block @max-[860px]:before:text-xs @max-[860px]:before:font-normal @max-[860px]:before:text-slate-500 @max-[860px]:before:content-[attr(data-label)]';
const WIDE = '@max-[860px]:col-span-3 @max-[860px]:w-auto';

/** 묶음마다 다른 모양 (D104): 배정된 사람은 진한 녹색 제목 + 왼쪽 녹색 줄, 나머지는 흰 바탕에 회색 제목 */
const GROUP_HEAD: Record<ReviewGroup, string> = { picked: 'bg-brand-700 text-white', more: 'border-t-8 border-t-sage-100 bg-slate-100 text-slate-700', out: 'border-t-8 border-t-sage-100 bg-slate-100 text-slate-500' };
const GROUP_NOTE: Partial<Record<ReviewGroup, string>> = { more: '줄을 누르면 배정에 넣음' };

function PeopleTable({ scenario, result: r, onFund, onFixed, onInclude }: ResultsProps) {
  const presets = useApp((x) => x.dataset.presets);
  const limitBp = resolvePreset(presets, scenario.rulePresetId).maxTotalRate * 100;
  /** 자세히 펼친 사람 */
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const flip = (id: string) => setOpened((now) => new Set(now.has(id) ? [...now].filter((x) => x !== id) : [...now, id]));
  /** 사용자가 직접 펼치거나 접은 묶음. 없으면 제외만 접음 */
  const [folded, setFolded] = useState<Partial<Record<ReviewGroup, boolean>>>({});
  const [all, setAll] = useState(false);
  /** 참여율을 넣는 동안에는 줄이 다른 묶음으로 옮겨 가지 않게 묶음을 붙잡아 둠. 칸을 벗어나면 다시 묶음 */
  const [held, setHeld] = useState<ReadonlyMap<string, ReviewGroup>>();

  const lead = scenario.staffing?.kind === 'roles' && scenario.staffing.pi ? scenario.piPersonId : undefined;
  const now = new Map(r.persons.map((p) => [p.personId, groupOf(p, r, scenario)]));
  const people = sortReview(r.persons).sort((a, b) => Number(b.personId === lead) - Number(a.personId === lead));
  const inGroup = (g: ReviewGroup) => people.filter((p) => (held?.get(p.personId) ?? now.get(p.personId)) === g);
  const typed = (p: ReviewPerson) => scenario.fixedRates?.[p.personId] !== undefined;

  return (
    // relative: 표 안의 낭독용 글자(absolute)가 상자 밖으로 나가 페이지에 가로 스크롤을 만들지 않게
    <div className="@container relative overflow-x-auto rounded-xl border border-sage-200 bg-white" data-review-table>
      <table className="w-full text-sm @max-[860px]:block" aria-label="사람별 검토 결과">
        <thead className="bg-sage-50 text-left text-[13px] text-slate-600 @max-[860px]:block">
          <tr className="@max-[860px]:hidden">
            <th className={TH}>
              이름 <LimitTip presets={presets} />
            </th>
            <th className={cx(TH, 'text-right')}>{NOW_LABEL}</th>
            <th className={cx(TH, 'text-right')}>
              {MORE_LABEL} <InfoTip label={`${MORE_LABEL} 설명`} hint={USABLE_HINT} />
              <span className="block text-xs font-normal text-slate-500" data-testid="more-basis">
                {moreBasis(scenario)}
              </span>
            </th>
            <th className={cx(TH, 'text-right')}>{PICK_LABEL}</th>
            <th className={cx(TH, 'text-right')}>합계</th>
            <th className={cx(TH, 'text-right')}>금액</th>
            <th className={TH}>지급구분</th>
            <th className={TH}>
              직접 입력 <InfoTip label="배정 참여율 설명" hint={['직접 넣으면 그 값 그대로 고정하고 나머지 사람만 배정 방식대로 배정\n비우면 자동 · 0이면 이 과제에 넣지 않음', minRateText(scenario)].filter(Boolean).join('\n')} />
            </th>
          </tr>
        </thead>
        <tbody
          className="@max-[860px]:block"
          onFocus={(e) => {
            if (e.target instanceof HTMLInputElement) setHeld((h) => h ?? now);
          }}
          onBlur={(e) => {
            if (!(e.relatedTarget instanceof HTMLInputElement && e.currentTarget.contains(e.relatedTarget))) setHeld(undefined);
          }}
        >
          {(['picked', 'more', 'out'] as const).flatMap((g) => {
            const list = inGroup(g);
            if (list.length === 0) return [];
            // 접은 묶음에 직접 넣은 값이 있으면 그 줄은 보임 (오류를 고칠 수 있게)
            const shut = folded[g] ?? g === 'out';
            const rows = shut ? list.filter(typed) : g === 'more' && !all && list.length > MORE_ROWS ? list.filter((p, i) => i < MORE_ROWS || typed(p)) : list;
            const rest = shut ? 0 : list.length - rows.length;
            return [
              <tr key={`group-${g}`} data-testid={`group-${g}`} className={cx('@max-[860px]:block', GROUP_HEAD[g])}>
                <th scope="colgroup" colSpan={COLUMNS} className="px-2 py-1.5 text-left font-normal @max-[860px]:block">
                  <button type="button" aria-expanded={!shut} className="font-semibold hover:underline" onClick={() => setFolded({ ...folded, [g]: !shut })}>
                    <span aria-hidden>{shut ? '▸' : '▾'}</span> {GROUP_LABEL[g]} {list.length}명
                  </button>
                  {!shut && GROUP_NOTE[g] && <span className="ml-2 text-[13px] text-slate-600">{GROUP_NOTE[g]}</span>}
                  {g === 'out' && <span className="ml-2 text-[13px] text-slate-600">{outText(list)}</span>}
                </th>
              </tr>,
              ...rows.map((p) => (
                <PersonRow key={p.personId} person={p} scenario={scenario} result={r} limitBp={limitBp} isLead={p.personId === lead} open={opened.has(p.personId)} onFlip={() => flip(p.personId)} group={g} onFund={onFund} onFixed={onFixed} onInclude={onInclude} />
              )),
              ...(rest > 0
                ? [
                    <tr key={`rest-${g}`} className="border-t border-sage-100 @max-[860px]:block">
                      <td colSpan={COLUMNS} className="px-2 py-1.5 @max-[860px]:block">
                        <button type="button" className={btn.link} onClick={() => setAll(true)}>
                          나머지 {rest}명 보기
                        </button>
                      </td>
                    </tr>,
                  ]
                : []),
            ];
          })}
          {r.persons.length === 0 && (
            <tr>
              <td colSpan={COLUMNS} className="px-2 py-3 text-slate-500">
                대상 인원 없음
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const CHIP_TONE = { muted: 'bg-slate-100 text-slate-600', orange: 'bg-orange-50 text-orange-800' } as const;
const openPerson = (id: string) => navStore.getState().openPanel({ kind: 'person', id, section: 'salary' });

function PersonRow(props: Pick<ResultsProps, 'scenario' | 'onFund' | 'onFixed' | 'onInclude'> & { result: ReviewResult; person: ReviewPerson; group: ReviewGroup; limitBp: number; isLead: boolean; open: boolean; onFlip: () => void }) {
  const { scenario, result: r, person: p, limitBp, isLead, open } = props;
  const id = p.personId;
  const { plan } = r;
  const pick = r.proposal?.find((x) => x.personId === id);
  const fixed = scenario.fixedRates?.[id];
  const error = r.fixedErrors?.find((x) => x.personId === id);
  const after = plan?.people[id];
  const amended = amendParts(plan, id);
  const chip = judgeChip(p, scenario, pick !== undefined);
  const byYear = scenario.plan?.method === 'target' && scenario.targetByYear !== undefined;
  const years = byYear && new Set(p.byYear.map((y) => y.assignBp)).size > 1;
  const nowBp = p.maxWhy?.usedBp;
  const totalBp = after?.totalBp ?? nowBp;
  const muted = !pick && 'text-slate-400';
  const picked = props.group === 'picked';
  /** 줄이나 [+ 배정]을 눌러 배정에 넣을 수 있음 */
  const addable = props.group === 'more' && !pick && p.canMember;
  /** 참여율을 넣던 칸을 벗어나려고 누른 것이면 배정에 넣지 않음 */
  const leaving = useRef(false);
  return (
    <SecretScope>
      <tr
        data-testid={`review-${id}`}
        title={addable ? '누르면 배정에 넣음' : undefined}
        className={cx('border-t border-sage-100 @max-[860px]:grid @max-[860px]:grid-cols-12 @max-[860px]:py-1', p.reason && !pick && 'text-slate-500', picked && 'border-l-4 border-l-brand-700 bg-brand-50/60', addable && 'cursor-pointer hover:bg-sage-50')}
        onMouseDown={() => {
          leaving.current = document.activeElement instanceof HTMLInputElement;
        }}
        onClick={(e) => {
          if (addable && !leaving.current && !(e.target as Element).closest('button, select, input')) props.onInclude(id, true);
        }}
      >
        <td className={cx(TD, '@max-[860px]:col-span-3 @max-[860px]:before:hidden')}>
          <button type="button" data-expand aria-expanded={open} aria-label={`${p.name} 자세히 ${open ? '접기' : '펼치기'}`} title="연봉 · 기존 과제 종료 시점 · 연차별 배정" className="font-medium whitespace-nowrap text-slate-900 hover:underline" onClick={props.onFlip}>
            <span aria-hidden className={cx('mr-1 text-slate-500', addable && 'rounded px-1 hover:bg-sage-200')}>
              {open ? '▾' : '▸'}
            </span>
            {!addable && p.name}
          </button>
          {addable && <span className="font-medium whitespace-nowrap text-slate-700">{p.name}</span>}{' '}
          {p.position && <span className="text-[13px] break-keep text-slate-500">{p.position}</span>}
          {pick && isLead && (
            <span className="ml-1 inline-block rounded bg-brand-50 px-1 text-xs whitespace-nowrap text-brand-900" data-testid={`lead-${id}`}>
              연구책임자
            </span>
          )}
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
        </td>
        <td data-label={NOW_LABEL} className={cx(TD, WIDE, 'text-right whitespace-nowrap tabular-nums')} data-testid={`now-${id}`}>
          {nowBp === undefined ? '-' : fmtBp(nowBp)}
          {p.undecided && <span className="block text-xs text-slate-500">미정 포함</span>}
        </td>
        <td data-label={`${MORE_LABEL} (${moreBasis(scenario)})`} className={cx(TD, WIDE, 'text-right tabular-nums')}>
          <HintText hint={maxHint(p, byYear)} testId={`max-${id}`} className="underline decoration-dotted underline-offset-2">
            {years ? <Unbroken text={p.byYear.map((y) => `${y.year}차 ${fmtBp(y.assignBp)}`).join(' · ')} /> : fmtBp(p.assignBp)}
          </HintText>
          {p.later.length > 0 && (
            <span className="block text-xs text-slate-500" data-testid={`later-${id}`}>
              {AMEND_WHEN}
              {p.later.map((x) => (
                <span key={x.from} className="block whitespace-nowrap">
                  {x.from}~ {fmtBp(x.bp)}
                </span>
              ))}
            </span>
          )}
        </td>
        <td data-label={PICK_LABEL} className={cx(TD, WIDE, 'text-right tabular-nums')}>
          <span data-testid={`pick-${id}`}>
            {fixed !== undefined && !error && plan && <span className="mr-1 rounded bg-slate-200 px-1 text-xs text-slate-700">직접</span>}
            {pick ? <span className={cx('font-bold text-brand-800', !pick.years && 'text-base')}>{pick.years ? <Unbroken text={pickRate(pick)} /> : pickRate(pick)}</span> : fixed === 0 && plan ? '0%' : <span className="text-slate-400">-</span>}
          </span>
          {addable && (
            <button type="button" aria-label={`${p.name} 배정에 넣기`} className="mt-0.5 ml-auto block rounded-md border border-brand-600 bg-white px-2 py-0.5 text-[13px] font-medium whitespace-nowrap text-brand-800 hover:bg-brand-50 @max-[860px]:ml-0" onClick={() => props.onInclude(id, true)}>
              + 배정
            </button>
          )}
          {picked && !isLead && (
            <button type="button" aria-label={`${p.name} 배정에서 빼기`} className="mt-0.5 ml-auto block text-xs whitespace-nowrap text-slate-600 hover:underline @max-[860px]:ml-0" onClick={() => props.onInclude(id, false)}>
              빼기
            </button>
          )}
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
        <td data-label="합계" className={cx(TD, WIDE, 'text-right tabular-nums')} data-testid={`total-${id}`}>
          {totalBp === undefined ? <span className="text-slate-400">-</span> : <Total nowBp={nowBp ?? 0} totalBp={totalBp} limitBp={limitBp} />}
        </td>
        <td data-label="금액" className={cx(TD, WIDE, 'text-right whitespace-nowrap tabular-nums')}>
          <span data-testid={`amount-${id}`} className={cx(picked && 'font-semibold', muted)}>
          {p.salaries.length === 0 ? (
            <button type="button" data-testid={`salary-${id}`} className="text-[13px] text-brand-700 hover:underline" aria-label={`${p.name} 연봉 미입력 · 인력 정보 수정`} onClick={() => openPerson(id)}>
              연봉 미입력
            </button>
          ) : after?.amount === undefined || !pick ? (
            '-'
          ) : (
            <Secret kind="personAmount" text={fmtWon(after.amount)} label={`${p.name} 이번 배정 금액`} />
          )}
          </span>
          {p.salaries.length > 0 && (
            // 배정 금액이 있으면 그 눈 버튼이 연봉도 함께 보임 (한 사람은 SecretScope 하나)
            <span className="block text-xs whitespace-pre-line text-slate-600" data-testid={`annual-${id}`}>
              <SecretGroup label={`${p.name} 연봉`}>
                {(money, eye) => (
                  <>
                    연봉 {money(salaryText(p))} {!pick && eye}
                  </>
                )}
              </SecretGroup>
            </span>
          )}
        </td>
        <td data-label="지급구분" className={cx(TD, WIDE)}>
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            {p.canCash && !p.reason ? (
              <select aria-label={`${p.name} 지급구분`} className={cx(inputCls, 'h-7 py-0', fundSelectCls(p.fund))} value={p.fund} onChange={(e) => props.onFund(id, e.target.value as FundKind)}>
                {(['cash', 'inKind'] as const).map((k) => (
                  <option key={k} value={k} className={FUND_TONE[k]}>
                    {KIND_LABEL[k]}
                    {k === p.suggested?.kind ? ' (제안)' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <FundChip kind={p.fund} />
            )}
          </span>
        </td>
        <td data-label="직접 입력" className={cx(TD, WIDE, 'whitespace-nowrap')}>
          <PercentInput ariaLabel={`${p.name} 배정 참여율`} className="h-7 w-16 py-0" placeholder="자동" max={1000} invalid={error !== undefined} value={fixed} onChange={(v) => props.onFixed(id, v)} /> %
          {error && (
            <span className="block max-w-32 text-[13px] whitespace-normal text-red-700" data-testid={`fixed-error-${id}`}>
              {error.kind === 'under' ? (
                <HintText hint={minRateText(scenario, isLead ? 'PI' : 'member')} className="underline decoration-dotted underline-offset-2">
                  {fixedErrorText(error)}
                </HintText>
              ) : (
                fixedErrorText(error)
              )}
            </span>
          )}
        </td>
      </tr>
      {open && (
        <tr className="bg-sage-50/60 @max-[860px]:block" data-testid={`detail-${id}`}>
          <td colSpan={COLUMNS} className="space-y-3 px-6 pt-1 pb-3 @max-[860px]:block @max-[860px]:overflow-x-auto @max-[860px]:px-2">
            <Details person={p} why={maxHint(p, byYear)} leftBp={after?.leftBp} />
            {plan && (pick || amended.length > 0) && <PersonYears plan={plan} person={p} />}
          </td>
        </tr>
      )}
    </SecretScope>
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
      <span aria-hidden className="mt-1 ml-auto flex h-1.5 w-16 overflow-hidden rounded-full bg-sage-200 @max-[860px]:ml-0">
        <span className="h-full bg-slate-400" style={{ width: width(nowBp) }} />
        <span className="h-full bg-brand-600" style={{ width: width(Math.max(0, totalBp - nowBp)) }} />
      </span>
    </>
  );
}

/** 이름을 누르면 펼쳐지는 내용: 연봉·최대 인건비, 기존 과제 종료 시점, 근거 */
function Details({ person: p, why, leftBp }: { person: ReviewPerson; why: string; leftBp: number | undefined }) {
  const row = (label: string, value: ReactNode) => (
    <>
      <dt className="whitespace-nowrap text-slate-500">{label}</dt>
      <dd className="whitespace-pre-line text-slate-800 tabular-nums">{value}</dd>
    </>
  );
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]" aria-label={`${p.name} 자세히`}>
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
