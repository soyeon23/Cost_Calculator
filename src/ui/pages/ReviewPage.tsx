/**
 * 신규 과제 검토 (개편 4차 G3, D68): 왼쪽 입력, 오른쪽 결과. 입력을 바꾸면 바로 다시 계산하고 실제 과제·배정은 바꾸지 않는다.
 * 저장은 가상 과제(capacityScenarios)를 그대로 쓴다. 급여 정산 기능을 켜면 월별 금액·필요 인상률을 보는 '월별 상세'로 바꿔 볼 수 있다.
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { CapacityScenario, Dataset } from '../../domain/types';
import { monthRange, ymOf } from '../../domain/yearMonth';
import { resolvePreset } from '../../rules';
import { assumedScenarios, assumptionProblems, withAssumptions, type AssumedScenario } from '../../engine/assumptions';
import type { FundKind } from '../../engine/fundKind';
import { computeReview, type ReviewResult } from '../../engine/projectReview';
import { appStore, useApp, useSettlement } from '../../store';
import { fmtBp, newScenario, periodError, savedAtOf, scenarioErrors, takeCapsNotice, tidyTargets } from '../capacity/model';
import { amendParts,ANNOUNCE_HINT, ANNOUNCE_LABEL, announceEmpty, LATER_MAX, assumeBlock, assumedText,canCashText, FIXED_ERROR_TEXT, fixedErrorText, fundNote, fundWhy, headcount, judgeText, KIND_LABEL, LATER_HINT, LATER_TITLE, laterName, limitText, MARGIN_TITLE, marginText, maxCostHint, maxHint, pickRate, picksText, PLAN_NOTICE, problemText, proposalText, readStaffing, REVIEW_NOTICE, salaryText, sortReview, SPECIALIST_CAUTION, staffingForm, verdictText, type StaffingForm } from '../capacity/review';
import { ReviewCreateDialog } from '../capacity/ReviewCreateDialog';
import { ReviewBar } from '../capacity/ReviewBar';
import { AfterCell, AmendTag, LeadPicker, MarginFields, PersonYears, PlanFields, PlanResult } from '../capacity/ReviewPlanFields';
import { ExportButton } from '../components/ExportDialog';
import { FUND_TONE, FundChip, fundSelectCls, FundWords } from '../components/Fund';
import { HintText, InfoTip } from '../components/HintTag';
import { LimitCount, LimitTip } from '../components/LimitCount';
import { DateTextInput, ErrorList, Field, PercentInput, YmInput } from '../components/inputs';
import { PERSON_AMOUNT_NOTE, RevealAllButton, Secret, SecretScope } from '../components/Secret';
import { navStore } from '../nav';
import { btn, cx, fmtWon, inputCls, newId, todayDate } from '../util';
import { CapacityPage } from './CapacityPage';

export function ReviewPage() {
  const settlement = useSettlement();
  const [detail, setDetail] = useState(false);
  const assumed = useApp((s) => assumedScenarios(s.dataset).length > 0);
  if (!settlement) return <Review />;
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="검토 보기" className="mx-auto flex max-w-[1240px] gap-1">
        {(
          [
            [false, '참여율·인원 검토'],
            [true, '월별 금액·필요 인상률'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={detail === v}
            className={cx('rounded-full border border-sage-200 px-4 py-1 text-sm font-medium', detail === v ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 hover:bg-sage-100')}
            onClick={() => setDetail(v)}
          >
            {label}
          </button>
        ))}
      </div>
      {detail && assumed && <p className="mx-auto max-w-[1240px] text-[13px] text-slate-600">'가정으로 포함'한 검토안은 이 보기에 반영하지 않음</p>}
      {detail ? <CapacityPage /> : <Review />}
    </div>
  );
}

const nameErrorText = (e: string) => e.replace('가상 과제명', '과제명').replace('과제 기간', '사업기간');

function Review() {
  const dataset = useApp((s) => s.dataset);
  const saved = dataset.capacityScenarios ?? [];
  const [draft, setDraft] = useState<CapacityScenario>(() => newScenario(newId('cs')));
  const [form, setForm] = useState<StaffingForm>(() => staffingForm(undefined));
  const [errors, setErrors] = useState<string[]>([]);
  const [msg, setMsg] = useState<string>();
  /** 이전 버전의 사람별 상한을 지웠다는 안내. 그 검토안을 처음 열 때 한 번 (D84) */
  const [notice, setNotice] = useState<string>();
  const [creating, setCreating] = useState(false);
  /** 하단 바의 연차별 표를 펼쳤는지. 저장하지 않고 이 화면을 떠나면 접힘 (D89) */
  const [barOpen, setBarOpen] = useState(false);
  /** 가정으로 켜려는 검토안 (확인 창) */
  const [assuming, setAssuming] = useState<{ scenario: CapacityScenario; result: ReviewResult }>();
  // 지금 보는 검토안을 뺀 나머지 가정을 더한 데이터 (계산에만 씀, D80)
  /** 공고일이 비었을 때의 신청 기준일 (D92) */
  const today = todayDate();
  const others = assumedScenarios(dataset, draft.id);
  const basis = useMemo(() => withAssumptions(dataset, draft.id), [dataset, draft.id]);
  /** 저장한 검토안마다: 켜져 있으면 맞지 않게 된 점, 꺼져 있으면 저장한 값의 검토 결과 */
  const states = useMemo(
    () => new Map((dataset.capacityScenarios ?? []).map((s) => [s.id, s.assumed ? { problems: assumptionProblems(dataset, s as AssumedScenario, today) } : { result: computeReview(withAssumptions(dataset, s.id), s, today) }])),
    [dataset, today],
  );
  const personName = (id: string) => dataset.persons.find((p) => p.id === id)?.name;

  const need = useMemo(() => readStaffing(form), [form]);
  // 필요 인력은 입력칸 글자에서 읽은 값을 씀
  const scenario = useMemo(() => {
    const next = { ...draft };
    delete next.staffing;
    return need.staffing ? { ...next, staffing: need.staffing } : next;
  }, [draft, need]);
  const pe = periodError(draft);
  const result = useMemo(() => (pe ? undefined : computeReview(basis, scenario, today)), [basis, scenario, pe, today]);

  const edit = (fn: (s: CapacityScenario) => CapacityScenario) => {
    setDraft(fn);
    setMsg(undefined);
  };
  const open = (stored: CapacityScenario) => {
    const { scenario: s, notice: removed } = takeCapsNotice(stored);
    if (removed) appStore.getState().upsertScenario(s);
    setNotice(removed);
    setDraft(s);
    setForm(staffingForm(s.staffing));
    setErrors([]);
    setMsg(undefined);
  };
  const save = () => {
    const errs = [...scenarioErrors(scenario).map(nameErrorText), ...need.errors];
    setErrors(errs);
    if (errs.length > 0) return;
    const s = { ...tidyTargets(scenario), name: scenario.name.trim(), savedAt: savedAtOf() };
    appStore.getState().upsertScenario(s);
    setDraft(s);
    setMsg(`저장함: ${s.name} · 실제 과제·배정은 그대로`);
  };
  const remove = (s: CapacityScenario) => {
    if (!window.confirm(`검토안 '${s.name}'을(를) 삭제할까요?\n\n- 실제 과제·배정에는 영향 없음${s.assumed ? '\n- 가정으로 포함한 것도 함께 빠짐' : ''}`)) return;
    appStore.getState().deleteScenario(s.id);
    if (draft.id === s.id) open(newScenario(newId('cs')));
  };

  /** 배정 참여율 직접 넣기 (D84). 비우면 자동 배정으로 */
  const setFixed = (id: string, v: number | undefined) =>
    edit((s) => {
      const { fixedRates, ...rest } = s;
      const next = Object.fromEntries(Object.entries(fixedRates ?? {}).filter(([k]) => k !== id));
      if (v !== undefined) next[id] = v;
      return Object.keys(next).length > 0 ? { ...rest, fixedRates: next } : rest;
    });

  return (
    // 내용이 짧아도 요약 바가 화면 아래에 닿도록 높이를 채움 (상단 4rem + main 위 여백, 아래 여백은 -mb로 상쇄)
    <div className="mx-auto -mb-6 flex min-h-[calc(100vh-4.75rem)] max-w-[1520px] flex-col">
    <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
      <section aria-label="검토 입력" className="space-y-3">
        <div className="rounded-xl border border-sage-200 bg-white p-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">저장한 검토안</h2>
            <button type="button" className={btn.link} onClick={() => open(newScenario(newId('cs')))}>
              + 새 검토안
            </button>
          </div>
          {saved.length === 0 ? (
            <p className="mt-1 text-[13px] text-slate-500">없음 · 저장하면 다시 열 수 있음</p>
          ) : (
            <ul className="mt-1 divide-y divide-sage-100" aria-label="저장한 검토안 목록">
              {saved.map((s) => (
                <li key={s.id} className={cx('py-1 text-sm', s.id === draft.id && 'font-semibold')}>
                  <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" title={s.name}>
                      {s.name}
                    </span>
                    <span className="block text-[13px] font-normal text-slate-500">
                      {s.start}~{s.end}
                    </span>
                  </span>
                  <button type="button" className={btn.link} onClick={() => open(s)} aria-label={`${s.name} 열기`}>
                    열기
                  </button>
                  <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => remove(s)} aria-label={`${s.name} 삭제`}>
                    삭제
                  </button>
                  </div>
                  <AssumeSwitch
                    scenario={s}
                    block={states.get(s.id)?.result && assumeBlock(states.get(s.id)!.result!)}
                    problems={problemText(states.get(s.id)?.problems ?? [], personName)}
                    picks={picksText(s.assumed ?? [], (id) => personName(id) ?? '지운 사람')}
                    onChange={(on) => {
                      setMsg(undefined);
                      if (on) setAssuming({ scenario: s, result: states.get(s.id)!.result! });
                      else appStore.getState().setAssumed(s.id, undefined);
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        <ReviewForm dataset={dataset} draft={draft} result={result} staffing={need.staffing} edit={edit} form={form} setForm={(f) => { setForm(f); setMsg(undefined); }} />
        <ErrorList errors={errors.length > 0 ? errors : need.errors} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={cx(btn.base, btn.primary)} onClick={save}>
            {saved.some((x) => x.id === draft.id) ? '변경 저장' : '검토안 저장'}
          </button>
          <ExportButton />
          {msg && (
            <span role="status" className="text-[13px] text-slate-600">
              {msg}
            </span>
          )}
        </div>
      </section>

      <section aria-label="검토 결과" className="min-w-0 space-y-3">
        {notice && (
          <p role="status" data-testid="caps-removed" className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900">
            {notice}
          </p>
        )}
        {others.length > 0 && (
          <p data-testid="review-assumed" className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
            <span className="font-semibold">가정 포함:</span> {assumedText(others)} <span className="text-[13px] text-slate-600">· 선정됐다고 보고 참여율과 3책5공에 더함</span>
          </p>
        )}
        {!result ? (
          <p className="rounded-xl border border-sage-200 bg-white p-4 text-sm text-slate-600">{nameErrorText(pe!)}</p>
        ) : (
          <Results scenario={scenario} result={result} onCreate={() => setCreating(true)} onFund={(id, fund) => edit((s) => ({ ...s, funds: { ...s.funds, [id]: fund } }))} onFixed={setFixed} />
        )}
        <p role="note" data-testid="plan-notice" className="text-[13px] font-medium text-slate-700">
          {PLAN_NOTICE}
        </p>
        <p role="note" className="flex items-center gap-1 text-[13px] text-slate-600">
          투입 가능 참여율은 남은 참여율을 모두 쓴다고 가정한 상한
          <InfoTip label="투입 가능 참여율과 지급구분 기준" hint={`${REVIEW_NOTICE}\n${fundNote(dataset.company)}`} />
        </p>
      </section>
      {assuming && (
        <ReviewCreateDialog
          mode="assume"
          dataset={dataset}
          {...assuming}
          onClose={() => setAssuming(undefined)}
          onCreated={(text) => {
            setAssuming(undefined);
            setMsg(text);
          }}
        />
      )}
      {creating && result && (
        <ReviewCreateDialog
          dataset={dataset}
          scenario={scenario}
          result={result}
          onClose={() => setCreating(false)}
          onCreated={(text) => {
            setCreating(false);
            setMsg(text);
          }}
        />
      )}
    </div>
    {result && <ReviewBar key={draft.id} result={result} open={barOpen} onToggle={setBarOpen} />}
    </div>
  );
}

/** 저장한 검토안의 '가정으로 포함' 스위치 (D80). 제안이 없거나 필요 인력이 모자라면 켤 수 없고 이유를 보임 */
function AssumeSwitch({ scenario: s, block, problems, picks, onChange }: { scenario: CapacityScenario; block: string | undefined; problems: string; picks: string; onChange: (on: boolean) => void }) {
  const on = s.assumed !== undefined;
  return (
    <div className="text-[13px] font-normal text-slate-600">
      <label className={cx('inline-flex items-center gap-1.5', block && 'text-slate-400')}>
        <input type="checkbox" role="switch" aria-label={`${s.name} 가정으로 포함`} checked={on} disabled={block !== undefined} onChange={(e) => onChange(e.target.checked)} />
        가정으로 포함
      </label>
      {block && <span className="block text-xs text-slate-500">포함할 수 없음 · {block}</span>}
      {on && <span className="block text-xs text-slate-500">{picks}</span>}
      {on && problems && <span className="block text-xs text-orange-700">다시 확인 필요 · {problems}</span>}
    </div>
  );
}

interface ReviewFormProps {
  dataset: Dataset;
  draft: CapacityScenario;
  /** 책임자 후보에 씀. 사업기간이 없으면 undefined */
  result: ReviewResult | undefined;
  staffing: CapacityScenario['staffing'];
  edit: (fn: (s: CapacityScenario) => CapacityScenario) => void;
  form: StaffingForm;
  setForm: (f: StaffingForm) => void;
}

function ReviewForm({ dataset, draft, result, staffing, edit, form, setForm }: ReviewFormProps) {
  const lead = form.kind === 'roles' && form.pi;
  const persons = dataset.persons;
  const chosen = new Set(draft.personIds ?? persons.map((p) => p.id));
  const count = persons.filter((p) => chosen.has(p.id)).length;
  const setPersons = (ids: string[] | undefined) =>
    edit((s) => {
      const next = { ...s };
      delete next.personIds;
      return ids ? { ...next, personIds: ids } : next;
    });
  const num = (key: Exclude<keyof StaffingForm, 'kind' | 'pi'>, label: string, unit: string, wide?: boolean) => (
    <span className="inline-flex items-center gap-1">
      <input
        aria-label={label}
        inputMode="decimal"
        className={cx(inputCls, wide ? 'w-20' : 'w-14', 'text-right tabular-nums')}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value.replace(/[^\d.]/g, '') })}
      />
      {unit}
    </span>
  );
  return (
    <>
      <Step n={1} title="과제 정보">
      <Field label="과제명">
        <input aria-label="과제명" className={cx(inputCls, 'w-full')} placeholder="예: 2027 신규 과제(검토)" value={draft.name} onChange={(e) => edit((s) => ({ ...s, name: e.target.value }))} />
      </Field>
      <div>
        <span className="text-xs font-medium text-slate-600">사업기간</span>
        <div className="flex items-center gap-2">
          <YmInput allowDate ariaLabel="사업기간 시작" value={draft.start} onChange={(v) => edit((s) => ({ ...s, start: v }))} />
          <span className="text-slate-500">~</span>
          <YmInput allowDate ariaLabel="사업기간 종료" value={draft.end} onChange={(v) => edit((s) => ({ ...s, end: v }))} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={draft.countsTowardLimit} onChange={(e) => edit((s) => ({ ...s, countsTowardLimit: e.target.checked }))} />
        3책5공 산입
      </label>
      <div className="space-y-0.5">
      <Field label={ANNOUNCE_LABEL} hint={ANNOUNCE_HINT}>
        <DateTextInput
          ariaLabel="공고일"
          placeholder="YYYY-MM-DD"
          value={draft.announceDate ?? ''}
          onChange={(v) =>
            edit((s) => {
              const next = { ...s };
              delete next.announceDate;
              return v === '' ? next : { ...next, announceDate: v };
            })
          }
        />
      </Field>
      {!draft.announceDate && (
        <p className="text-xs text-orange-700" data-testid="announce-empty">
          {announceEmpty(todayDate())}
        </p>
      )}
      <p className="text-xs text-slate-500">{dataset.company.specialistRegistered ? '전문연구사업자 신고: 공고일이 없어도 전원 현금 가능' : "공고일 6개월 전 이후 입사자를 '현금 가능'으로 표시"}</p>
      </div>
      </Step>

      <Step n={2} title="필요 인력 (선택)">
      <fieldset className="space-y-1.5 text-sm">
        <legend className="sr-only">필요 인력 (선택)</legend>
        <div className="flex gap-4">
          {(
            [
              ['roles', '역할별 인원'],
              ['total', '총 필요 참여율'],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="flex items-center gap-1">
              <input type="radio" name="staffing-kind" checked={form.kind === k} onChange={() => setForm({ ...form, kind: k })} />
              {label}
            </label>
          ))}
        </div>
        {form.kind === 'roles' ? (
          <>
            <div className="grid grid-cols-[auto_auto_auto] items-center justify-start gap-x-2 gap-y-1">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" aria-label="연구책임자 필요" checked={form.pi} onChange={(e) => setForm({ ...form, pi: e.target.checked })} />
                연구책임자
              </label>
              <span>1명 ×</span>
              {form.pi ? num('piRate', '연구책임자 최소 참여율', '% 이상') : <span className="text-slate-500">필요하면 체크</span>}
              <span>참여연구원</span>
              {num('memberCount', '참여연구원 인원', '명 ×')}
              {num('memberRate', '참여연구원 최소 참여율', '% 이상')}
            </div>
            {lead &&
              (result ? (
                <LeadPicker draft={draft} edit={edit} persons={result.persons} minRate={staffing?.kind === 'roles' ? (staffing.pi?.minRate ?? 0) : 0} />
              ) : (
                <p className="text-[13px] text-slate-500">사업기간을 넣으면 연구책임자를 고를 수 있음</p>
              ))}
          </>
        ) : (
          <div>{num('total', '총 필요 참여율(%)', '% (300% = 3명분)', true)}</div>
        )}
      </fieldset>

      <details className="rounded-lg border border-sage-200">
        <summary className="cursor-pointer px-2 py-1.5 text-sm font-medium">
          대상 인원 <span className="font-normal text-slate-600">{draft.personIds ? `${count}명 / 전체 ${persons.length}명` : `전체 ${persons.length}명`}</span>
        </summary>
        <div className="space-y-1 border-t border-sage-200 p-2">
          <div className="flex gap-3 text-[13px]">
            <button type="button" className={btn.link} onClick={() => setPersons(undefined)}>
              모두 선택
            </button>
            <button type="button" className={btn.link} onClick={() => setPersons([])}>
              모두 해제
            </button>
          </div>
          <ul className="max-h-56 space-y-0.5 overflow-auto">
            {persons.map((p) => (
              <li key={p.id}>
                <label className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    aria-label={`${p.name} 대상`}
                    checked={chosen.has(p.id)}
                    onChange={(e) => {
                      const next = persons.map((x) => x.id).filter((x) => (x === p.id ? e.target.checked : chosen.has(x)));
                      setPersons(next.length === persons.length ? undefined : next);
                    }}
                  />
                  {p.name}
                  {p.position && <span className="text-[13px] text-slate-500">{p.position}</span>}
                </label>
              </li>
            ))}
          </ul>
        </div>
      </details>
      </Step>

      <Step n={3} title="배정 방식과 목표 금액">
        <PlanFields draft={draft} edit={edit} withLead={lead} staffed={staffing !== undefined} />
      </Step>

      <details className="rounded-xl border border-sage-200 bg-white p-3">
        <summary className="cursor-pointer text-sm">
          <StepTitle n={4} title={`${MARGIN_TITLE} (선택)`} /> <span className="block pl-7 text-[13px] text-slate-600 tabular-nums" data-testid="margin-summary">{marginText(draft.margin)}</span>
        </summary>
        <div className="mt-3">
          <MarginFields draft={draft} edit={edit} />
        </div>
      </details>
    </>
  );
}

const StepTitle = ({ n, title }: { n: number; title: string }) => (
  <span className="font-semibold">
    <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand-700 text-xs text-white">{n}</span>
    {title}
  </span>
);

/** 번호가 붙은 입력 단계 (D83) */
function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-xl border border-sage-200 bg-white p-3">
      <h2 className="text-sm">
        <StepTitle n={n} title={title} />
      </h2>
      {children}
    </section>
  );
}

function Stat({ label, testId, hint, children }: { label: string; testId: string; hint?: string; children: ReactNode }) {
  return (
    <div className="rounded-lg bg-sage-50 p-2">
      <dt className="text-[13px] text-slate-600">
        <FundWords text={label} /> {hint && <InfoTip label={`${label} 설명`} hint={hint} />}
      </dt>
      <dd className="text-lg font-semibold tabular-nums" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

/** 연봉 칸 (D87): 사업기간에 적용되는 연봉과 연필(인력 정보 수정). 미입력이면 글자를 눌러 수정 창으로 */
function SalaryCell({ person: p }: { person: ReviewResult['persons'][number] }) {
  const edit = () => navStore.getState().openPanel({ kind: 'person', id: p.personId, section: 'salary' });
  if (p.salaries.length === 0)
    return (
      <button type="button" className="text-[13px] whitespace-nowrap text-brand-700 hover:underline" aria-label={`${p.name} 연봉 미입력 · 인력 정보 수정`} onClick={edit}>
        연봉 미입력
      </button>
    );
  return (
    <span className="inline-flex items-center gap-0.5">
      <Secret text={salaryText(p)} label={`${p.name} 연봉`} />
      <button type="button" title="인력 정보 수정" aria-label={`${p.name} 인력 정보 수정`} className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-sage-100 hover:text-slate-700" onClick={edit}>
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z" />
        </svg>
      </button>
    </span>
  );
}

/** 기존 과제 종료 시점 칸 (D88): 시점마다 한 줄, 날짜·참여율·과제 이름의 열을 맞춤. 긴 이름은 줄이고 전체 이름은 설명으로 */
function LaterCell({ person: p }: { person: ReviewResult['persons'][number] }) {
  if (p.later.length === 0) return null;
  return (
    <ul className="grid w-max grid-cols-[auto_auto_auto_auto] items-baseline gap-x-1 text-[13px]" aria-label={`${p.name} ${LATER_TITLE}`}>
      {p.later.map((x) => (
        <li key={x.from} className="contents">
          <span className="whitespace-nowrap">{x.from}~ </span>
          <span className="whitespace-nowrap text-slate-600">{LATER_MAX} </span>
          <span className="min-w-9 text-right whitespace-nowrap">{fmtBp(x.bp)} </span>
          <HintText hint={x.projects.map(laterName).join('\n')} className="flex text-left whitespace-nowrap text-slate-600">
            (
            {x.projects.map((y, i) => (
              <span key={i} className="flex">
                {i > 0 && '·'}
                <span className="max-w-24 truncate">{laterName(y)}</span>
              </span>
            ))}
            )
          </HintText>
        </li>
      ))}
    </ul>
  );
}

interface ResultsProps {
  scenario: CapacityScenario;
  result: ReviewResult;
  onCreate: () => void;
  onFund: (personId: string, fund: FundKind) => void;
  onFixed: (personId: string, rate: number | undefined) => void;
}

function Results({ scenario, result: r, onCreate, onFund, onFixed }: ResultsProps) {
  const s = r.summary;
  const nameOf = (id: string) => r.persons.find((p) => p.personId === id)?.name ?? id;
  const pickOf = (id: string) => r.proposal?.find((x) => x.personId === id);
  const presets = useApp((x) => x.dataset.presets);
  const limitBp = resolvePreset(presets, scenario.rulePresetId).maxTotalRate * 100;
  const maxCost = maxCostHint(monthRange(ymOf(scenario.start), ymOf(scenario.end)).length);
  const errorOf = (id: string) => r.fixedErrors?.find((x) => x.personId === id);
  const byYear = scenario.plan?.method === 'target' && scenario.targetByYear !== undefined;
  /** 연차별 참여율·금액을 펼친 사람 (D86) */
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const flip = (id: string) => setOpened((now) => new Set(now.has(id) ? [...now].filter((x) => x !== id) : [...now, id]));
  const direct = r.persons.some((p) => (scenario.fixedRates?.[p.personId] ?? 0) > 0);
  const th = 'px-2 py-1.5 font-medium whitespace-nowrap';
  const td = 'px-2 py-1.5 align-top';
  return (
    <>
      {r.fixedErrors && (
        <p role="alert" data-testid="fixed-errors" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <span className="font-semibold">{FIXED_ERROR_TEXT}</span> {r.fixedErrors.map((e) => `${nameOf(e.personId)} ${fmtBp(e.rateBp)} (${fixedErrorText(e)})`).join(', ')} · 고치면 다시 배정함
        </p>
      )}
      <div className="rounded-xl border border-sage-200 bg-white p-3">
        {r.verdict && !r.fixedErrors && (
          <p data-testid="review-verdict" className={cx('mb-2 text-lg font-bold', r.verdict.ok ? 'text-brand-800' : 'text-orange-700')}>
            {verdictText(r.verdict)}
          </p>
        )}
        <dl className="grid grid-cols-2 gap-2 md:grid-cols-4" aria-label="검토 요약">
          <Stat label="투입 가능 참여율 합" testId="review-usable">
            {fmtBp(s.usableBp)} <span className="text-sm font-medium text-slate-600">({headcount(s.usableBp)})</span>
          </Stat>
          <Stat label={scenario.staffing?.kind === 'roles' ? '최소 참여율을 만족하는 인원' : '참여할 수 있는 인원'} testId="review-people">
            {s.people}명
          </Stat>
          <Stat label="최대 인건비 · 현물" hint={maxCost} testId="review-inKind">
            {fmtWon(s.inKind)}
          </Stat>
          <Stat label="최대 인건비 · 현금" hint={maxCost} testId="review-cash">
            {fmtWon(s.cash)}
          </Stat>
        </dl>
        {r.persons.some((p) => p.specialist) && (
          <p className="mt-2 text-[13px] text-orange-700" data-testid="review-specialist">
            {SPECIALIST_CAUTION}
          </p>
        )}
        {(s.noSalary > 0 || s.undecided > 0) && (
          <p className="mt-2 text-[13px] text-slate-600" data-testid="review-notes">
            {[s.noSalary > 0 ? `연봉 미입력 ${s.noSalary}명은 인건비에서 빠짐` : '', s.undecided > 0 ? `참여율 미정 ${s.undecided}명은 미정을 0%로 보고 계산` : ''].filter(Boolean).join(' · ')}
          </p>
        )}
        {scenario.minRate !== undefined && <p className="mt-2 text-[13px] text-orange-700">'월별 금액·필요 인상률'에서 정한 최소 참여율은 여기에 반영하지 않음</p>}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-sage-100 pt-3 text-sm">
          {r.proposal && (
            <p data-testid="review-proposal">
              <span className="font-semibold">배정 제안</span> <FundWords text={proposalText(r.proposal, scenario, nameOf)} />
            </p>
          )}
          <button type="button" className={cx(btn.base, btn.secondary, 'ml-auto')} disabled={r.fixedErrors !== undefined} title={r.fixedErrors ? FIXED_ERROR_TEXT : undefined} onClick={onCreate}>
            이 구성으로 과제 만들기
          </button>
        </div>
      </div>

      {r.plan && <PlanResult scenario={scenario} plan={r.plan} nameOf={nameOf} />}

      {/* 표 바로 위 한 줄: 목표 안내(목표를 넣기 전만) + 오른쪽 끝 '연봉 모두 보기' */}
      <div className="flex flex-wrap items-center gap-2">
        {scenario.plan?.method === 'target' && !scenario.targetCash && !scenario.targetInKind && !direct && (
          <p data-testid="review-no-target" className="flex-1 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
            목표 금액을 넣으면 사람별 배정이 채워집니다
          </p>
        )}
        <span className="ml-auto flex items-center gap-1.5">
          <RevealAllButton />
          <InfoTip label="연봉 가리기 설명" hint={PERSON_AMOUNT_NOTE} />
        </span>
      </div>

      {/* relative: 표 안의 낭독용 글자(absolute)가 상자 밖으로 나가 페이지에 가로 스크롤을 만들지 않게 */}
      <div className="relative overflow-x-auto rounded-xl border border-sage-200 bg-white">
        <table className="w-full text-sm" aria-label="사람별 검토 결과">
          <thead className="bg-sage-50 text-left text-[13px] text-slate-600">
            <tr>
              <th className={th}>이름</th>
              <th className={cx(th, 'text-right')}>연봉</th>
              <th className={cx(th, 'text-right')}>투입 가능</th>
              <th className={th}>
                {LATER_TITLE} <InfoTip label={`${LATER_TITLE} 설명`} hint={LATER_HINT} />
              </th>
              <th className={th}>
                3책5공 <LimitTip presets={presets} />
              </th>
              <th className={cx(th, 'text-right')}>
                최대 인건비 <InfoTip label="최대 인건비 설명" hint={maxCost} />
              </th>
              <th className={th}>지급구분</th>
              <th className={th}>판정</th>
              <th className={th}>
                배정 참여율 <InfoTip label="배정 참여율 설명" hint={'직접 넣으면 그 값 그대로 고정하고 나머지 사람만 배정 방식대로 배정\n비우면 자동 · 0이면 이 과제에 넣지 않음'} />
              </th>
              <th className={cx(th, 'text-right')}>이번 배정</th>
              <th className={cx(th, 'text-right')}>
                배정 후 합계 <InfoTip label="배정 후 합계 설명" hint={'기존 참여율 + 이번 배정 · 신청 계획 기준\n기존 참여율은 공고일과 사업기간 중 더 높은 쪽이라, 그 뒤 기존 과제가 끝나면 실제 합계는 더 낮음'} />
              </th>
            </tr>
          </thead>
          <tbody>
            {sortReview(r.persons).map((p) => {
              const pick = pickOf(p.personId);
              const fixed = scenario.fixedRates?.[p.personId];
              const error = errorOf(p.personId);
              const amount = r.plan?.people[p.personId]?.amount;
              const amended = amendParts(r.plan, p.personId);
              const canOpen = pick !== undefined || amended.length > 0;
              const open = canOpen && opened.has(p.personId);
              return (
              <SecretScope key={p.personId}>
              <tr data-testid={`review-${p.personId}`} className={cx('border-t border-sage-100', p.reason && !pick && 'bg-slate-50 text-slate-500')}>
                <td className={cx(td, 'whitespace-nowrap')}>
                  {canOpen && (
                    <button type="button" aria-expanded={open} aria-label={`${p.name} 연차별 배정 ${open ? '접기' : '펼치기'}`} title="연차별 참여율과 금액" className="mr-1 text-slate-500 hover:text-slate-800" onClick={() => flip(p.personId)}>
                      {open ? '▾' : '▸'}
                    </button>
                  )}
                  <span className="font-medium">{p.name}</span> {p.position && <span className="text-[13px] text-slate-500">{p.position}</span>}
                  {p.span && (
                    <span className="block text-[13px] text-slate-500">
                      참여 {p.span.start}~{p.span.end}
                    </span>
                  )}
                </td>
                <td className={cx(td, 'text-right whitespace-pre tabular-nums')} data-testid={`salary-${p.personId}`}>
                  <SalaryCell person={p} />
                </td>
                <td className={cx(td, 'text-right font-semibold whitespace-nowrap tabular-nums')}>
                  {fmtBp(p.usableBp)}
                  {p.undecided && <span className="block text-xs font-normal text-slate-500">미정 포함</span>}
                </td>
                <td className={cx(td, 'tabular-nums')} data-testid={`later-${p.personId}`}>
                  <LaterCell person={p} />
                </td>
                <td className={cx(td, 'text-[13px] whitespace-nowrap text-slate-500 tabular-nums')} title={limitText(p)}>
                  <LimitCount s={p} />
                </td>
                <td className={cx(td, 'text-right whitespace-nowrap tabular-nums')}>
                  {p.amount === undefined ? <span className="text-[13px] text-slate-500">연봉 미입력</span> : <Secret kind="personAmount" text={fmtWon(p.amount)} label={`${p.name} 최대 인건비`} />}
                </td>
                <td className={td}>
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                  {p.canCash && !p.reason ? (
                    <select aria-label={`${p.name} 지급구분`} className={cx(inputCls, 'h-7 py-0', fundSelectCls(p.fund))} value={p.fund} onChange={(e) => onFund(p.personId, e.target.value as FundKind)}>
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
                  <InfoTip label={`${p.name} 지급구분 이유`} hint={[fundWhy(p), ...(p.fundReason ? [canCashText(p), p.fundReason] : [])].join('\n')} />
                  </span>
                </td>
                <td className={cx(td, 'min-w-20')}>{judgeText(p, scenario, pick !== undefined)}</td>
                <td className={cx(td, 'whitespace-nowrap')}>
                  <PercentInput ariaLabel={`${p.name} 배정 참여율`} className="h-7 w-16 py-0" placeholder="자동" max={1000} invalid={error !== undefined} value={fixed} onChange={(v) => onFixed(p.personId, v)} /> %
                  {error && (
                    <span className="block max-w-32 text-[13px] whitespace-normal text-red-700" data-testid={`fixed-error-${p.personId}`}>
                      {fixedErrorText(error)}
                    </span>
                  )}
                </td>
                <td className={cx(td, 'min-w-28 text-right tabular-nums')}>
                  <span data-testid={`pick-${p.personId}`}>
                    {fixed !== undefined && !error && r.plan && <span className="mr-1 rounded bg-slate-200 px-1 text-xs text-slate-700">직접</span>}
                    {pick ? <span className="font-semibold text-brand-800">{pickRate(pick)}</span> : fixed === 0 && r.plan ? '0%' : <span className="text-slate-400">-</span>}
                    {pick && ' '}
                    {pick && (amount === undefined ? <span className="text-[13px] text-slate-500">· 연봉 미입력</span> : <span className="whitespace-nowrap"><Secret kind="personAmount" text={`· ${fmtWon(amount)}`} maskedText="" label={`${p.name} 이번 배정 금액`} /></span>)}
                  </span>
                  {amended.length > 0 && (
                    <span className="block text-[13px]" data-testid={`amend-${p.personId}`}>
                      <AmendTag />
                      {amended.map((x) => (
                        <span key={x} className="block whitespace-nowrap">
                          {x}
                        </span>
                      ))}
                    </span>
                  )}
                  <span className="block text-[13px]">
                    <HintText hint={maxHint(p, byYear)} testId={`max-${p.personId}`} className="text-slate-500 underline decoration-dotted underline-offset-2">
                      최대 {byYear && new Set(p.byYear.map((y) => y.assignBp)).size > 1 ? p.byYear.map((y) => `${y.year}차 ${fmtBp(y.assignBp)}`).join(' · ') : fmtBp(p.assignBp)}
                    </HintText>
                  </span>
                </td>
                <td className={cx(td, 'text-right whitespace-nowrap tabular-nums')}>
                  <AfterCell plan={r.plan} person={p} limitBp={limitBp} />
                </td>
              </tr>
              {open && r.plan && (
                <tr className="bg-sage-50/60">
                  <td colSpan={11} className="px-6 pb-2">
                    <PersonYears plan={r.plan} person={p} />
                  </td>
                </tr>
              )}
              </SecretScope>
              );
            })}
            {r.persons.length === 0 && (
              <tr>
                <td colSpan={11} className="px-2 py-3 text-slate-500">
                  대상 인원 없음
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
