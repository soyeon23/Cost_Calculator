/**
 * 신규 과제 검토 (개편 4차 G3, D68): 왼쪽 입력, 오른쪽 결과. 입력을 바꾸면 바로 다시 계산하고 실제 과제·배정은 바꾸지 않는다.
 * 저장은 가상 과제(capacityScenarios)를 그대로 쓴다. 급여 정산 기능을 켜면 월별 금액·필요 인상률을 보는 '월별 상세'로 바꿔 볼 수 있다.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { CapacityScenario, Dataset } from '../../domain/types';
import { assumedScenarios, assumptionProblems, withAssumptions, type AssumedScenario } from '../../engine/assumptions';
import { fewestPeople } from '../../engine/fewest';
import type { FundKind } from '../../engine/fundKind';
import { scenarioMinRate } from '../../engine/minRate';
import { computeReview, type ReviewResult } from '../../engine/projectReview';
import { reviewWithTail, type TailState } from '../../engine/reviewTail';
import { appStore, useApp, useSettlement } from '../../store';
import { newDraft, periodError, savedAtOf, scenarioErrors, takeCapsNotice, tidyTargets } from '../capacity/model';
import { ANNOUNCE_HINT, ANNOUNCE_LABEL, announceEmpty, assumeBlock, assumedText, fundNote, MARGIN_TITLE, marginText, MIN_RATE_HINT, MIN_RATE_LABEL, MIN_RATE_RULE, minRateText, MORE_LABEL, picksText, PLAN_NOTICE, problemText, readStaffing, REVIEW_NOTICE, staffingForm, type StaffingForm } from '../capacity/review';
import { hasTarget, TO_KIND, withFixed, withIncluded } from '../capacity/review';
import { ReviewCreateDialog } from '../capacity/ReviewCreateDialog';
import { ReviewBar } from '../capacity/ReviewBar';
import { LeadPicker, MarginFields, PlanFields } from '../capacity/ReviewPlanFields';
import type { IncludeChange } from '../capacity/ReviewPeople';
import { Results } from '../capacity/ReviewResults';
import { InfoTip } from '../components/HintTag';
import { DateTextInput, ErrorList, Field, PercentInput, YmInput } from '../components/inputs';
import { btn, cx, inputCls, newId, todayDate } from '../util';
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
  const [draft, setDraft] = useState<CapacityScenario>(() => newDraft(newId('cs'), appStore.getState().settings));
  const [form, setForm] = useState<StaffingForm>(() => staffingForm(undefined));
  const [errors, setErrors] = useState<string[]>([]);
  const [msg, setMsg] = useState<string>();
  /** 이전 버전의 사람별 상한을 지웠다는 안내. 그 검토안을 처음 열 때 한 번 (D84) */
  const [notice, setNotice] = useState<string>();
  const [creating, setCreating] = useState(false);
  /** 지급구분을 바꿀 때 앱이 직접 값으로 남긴 사람. 다시 바꾸면 자동으로 되돌림. 저장하지 않음 (D104) */
  const kept = useRef(new Set<string>());
  /** 방금 넣거나 뺀 일: 바뀐 내용과 [되돌리기]에 씀. 다른 입력을 고치면 사라지고 저장하지 않음 (D108) */
  const [change, setChange] = useState<IncludeChange & { draft: CapacityScenario; kept: string[]; dataset: Dataset }>();
  const changeNo = useRef(0);
  /** 하단 바의 연차별 표를 펼쳤는지. 저장하지 않고 이 화면을 떠나면 접힘 (D89) */
  const [barOpen, setBarOpen] = useState(false);
  /** 왼쪽 입력을 접었는지. 저장하지 않음. 접어도 입력 중인 값과 펼친 칸이 남도록 지우지 않고 숨김 (D95) */
  const [folded, setFolded] = useState(false);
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
  /** 저장한 검토안의 선택 상자. 하나를 열면 닫음 */
  const picker = useRef<HTMLDetailsElement>(null);
  const recheck = [...states.values()].filter((x) => (x.problems?.length ?? 0) > 0).length;
  const personName = (id: string) => dataset.persons.find((p) => p.id === id)?.name;

  const need = useMemo(() => readStaffing(form), [form]);
  // 필요 인력은 입력칸 글자에서 읽은 값을 씀
  const scenario = useMemo(() => {
    const next = { ...draft };
    delete next.staffing;
    return need.staffing ? { ...next, staffing: need.staffing } : next;
  }, [draft, need]);
  const pe = periodError(draft);
  // 끝자리 조정까지 반영한 금액을 화면 전체가 함께 씀 (D98)
  const { result, tail } = useMemo((): { result?: ReviewResult; tail?: TailState } => (pe ? {} : reviewWithTail(dataset, scenario, computeReview(basis, scenario, today))), [dataset, basis, scenario, pe, today]);
  /** 목표를 채우는 최소 인원 (D110) */
  const fewest = useMemo(() => (pe ? undefined : fewestPeople(basis, scenario, today)), [basis, scenario, pe, today]);

  const edit = (fn: (s: CapacityScenario) => CapacityScenario) => {
    setErrors([]);
    setDraft(fn);
    setMsg(undefined);
    setChange(undefined);
  };
  const open = (stored: CapacityScenario) => {
    const { scenario: s, notice: removed } = takeCapsNotice(stored);
    if (removed) appStore.getState().upsertScenario(s);
    setNotice(removed);
    if (picker.current) picker.current.open = false;
    kept.current.clear();
    setDraft(s);
    setForm(staffingForm(s.staffing));
    setErrors([]);
    setMsg(undefined);
    setChange(undefined);
  };
  const save = () => {
    const errs = [...scenarioErrors(scenario).map(nameErrorText), ...need.errors];
    setErrors(errs);
    if (errs.length > 0) return;
    const s = { ...tidyTargets(scenario), name: scenario.name.trim(), savedAt: savedAtOf() };
    appStore.getState().upsertScenario(s);
    setDraft(s);
    setChange(undefined);
    setMsg(`저장함: ${s.name} · 실제 과제·배정은 그대로`);
  };
  const remove = (s: CapacityScenario) => {
    if (!window.confirm(`검토안 '${s.name}'을(를) 삭제할까요?\n\n- 실제 과제·배정에는 영향 없음${s.assumed ? '\n- 가정으로 포함한 것도 함께 빠짐' : ''}`)) return;
    appStore.getState().deleteScenario(s.id);
    if (draft.id === s.id) open(newDraft(newId('cs'), appStore.getState().settings));
  };

  /** 배정 참여율 직접 넣기 (D84). 비우면 자동 배정으로 */
  const setFixed = (id: string, v: number | undefined) => {
    kept.current.delete(id);
    edit((s) => withFixed(s, id, v));
  };
  /** [+ 넣기] / [✕ 빼기] (D104). 넣을 때는 지금 자동으로 배정된 사람도 함께 기억해, 한 명을 넣었다고 다른 사람이 빠지지 않게 함. 빼기는 직접 0%와 같아서 자동 배정이 다시 넣지 않음 */
  const setIncluded = (id: string, on: boolean) => {
    const keptBefore = [...kept.current];
    kept.current.delete(id);
    const others = on ? (result?.proposal ?? []).filter((x) => x.role !== 'PI' && scenario.fixedRates?.[x.personId] === undefined).map((x) => x.personId) : [];
    edit((s) => withIncluded(others.reduce((n, x) => withIncluded(n, x, true, true), withFixed(s, id, on ? undefined : 0)), id, on));
    changeNo.current += 1;
    setChange({ no: changeNo.current, personId: id, on, before: result?.proposal, draft, kept: keptBefore, dataset });
  };
  /** 현금이 모자랄 때 [n명 현금으로 바꾸기] (D109). 넣기·빼기와 같은 자리에서 되돌림 */
  const setToCash = (ids: readonly string[]) => {
    const keptBefore = [...kept.current];
    edit((s) => ({ ...s, funds: { ...s.funds, ...Object.fromEntries(ids.map((id) => [id, 'cash' as const])) } }));
    changeNo.current += 1;
    setChange({ no: changeNo.current, toCash: ids, on: true, before: result?.proposal, draft, kept: keptBefore, dataset });
  };
  /** [최소 인원으로 바꾸기] (D110): 직접 넣은 값과 [+ 넣기]를 지우고 '인원 가장 적게'로. 같은 자리에서 되돌림 */
  const setFewest = () => {
    if (!fewest) return;
    const keptBefore = [...kept.current];
    kept.current.clear();
    edit(() => fewest.scenario);
    changeNo.current += 1;
    setChange({ no: changeNo.current, fewest: fewest.picks.length, on: true, before: result?.proposal, draft, kept: keptBefore, dataset });
  };
  const undoIncluded = () => {
    if (!change) return;
    kept.current = new Set(change.kept);
    edit(() => change.draft);
  };
  /** 지급구분 바꾸기. 바꾼 재원의 목표가 없거나 다 차서 배정에서 빠지면, 바꾸기 전 참여율을 직접 넣은 값으로 남김 (D104) */
  const setFund = (id: string, fund: FundKind) => {
    const wasKept = kept.current.delete(id); // 지난번에 남긴 값이면 풀고 다시 자동으로 계산해 봄
    const change = (s: CapacityScenario): CapacityScenario => ({ ...(wasKept ? withFixed(s, id, undefined) : s), funds: { ...s.funds, [id]: fund } });
    edit(change);
    const next = change(scenario);
    const now = result?.proposal?.find((x) => x.personId === id);
    if (!now || next.fixedRates?.[id] !== undefined || next.plan?.method !== 'target') return;
    const then = computeReview(basis, next, today).proposal?.find((x) => x.personId === id);
    if (then && (then.rate === now.rate || hasTarget(next, fund))) return;
    const rate = now.years ? Math.min(...Object.values(now.years)) : now.rate;
    edit((s) => withFixed(s, id, rate));
    kept.current.add(id);
    setMsg(`${personName(id)}: ${TO_KIND[fund]} 바꿈 · 참여율 ${rate}%는 직접 입력으로 유지(비우면 자동)`);
  };

  return (
    // 내용이 짧아도 요약 바가 화면 아래에 닿도록 높이를 채움 (상단 4rem + main 위 여백, 아래 여백은 -mb로 상쇄)
    <div className="mx-auto -mb-6 flex min-h-[calc(100vh-4.75rem)] max-w-[1520px] flex-col">
    <div className={cx('grid grid-cols-1 gap-4', folded ? 'min-[1100px]:grid-cols-[56px_minmax(0,1fr)]' : 'min-[1100px]:grid-cols-[340px_minmax(0,1fr)]')}>
      {folded && <FoldedInput onOpen={() => setFolded(false)} />}
      <section aria-label="검토 입력" className="min-w-0 space-y-3" hidden={folded}>
        <div className="flex justify-between">
          <button type="button" className={btn.link} onClick={() => open(newDraft(newId('cs'), appStore.getState().settings))}>
            + 새 검토안
          </button>
          <button type="button" aria-expanded className={btn.link} onClick={() => setFolded(true)}>
            « 입력 접기
          </button>
        </div>
        {/* 저장한 검토안은 선택 상자 하나로 접어 두고, 누르면 목록이 열림 (D109) */}
        <details ref={picker} data-testid="saved-reviews" className="rounded-xl border border-sage-200 bg-white">
          <summary className="cursor-pointer px-3 py-2 text-sm">
            <span className="font-semibold">{saved.find((s) => s.id === draft.id)?.name ?? '새 검토안 (저장 전)'}</span>
            <span className="ml-2 text-[13px] whitespace-nowrap text-slate-500">저장한 검토안 {saved.length}개</span>
            {recheck > 0 && <span className="block text-[13px] text-orange-700">가정으로 포함한 검토안 {recheck}개 다시 확인 필요</span>}
          </summary>
          {saved.length === 0 ? (
            <p className="border-t border-sage-200 px-3 py-2 text-[13px] text-slate-500">없음 · 저장하면 다시 열 수 있음</p>
          ) : (
            <ul className="max-h-80 divide-y divide-sage-100 overflow-auto border-t border-sage-200 px-3 py-1" aria-label="저장한 검토안 목록">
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
        </details>
        <ReviewForm dataset={dataset} draft={draft} result={result} staffing={need.staffing} edit={edit} form={form} setForm={(f) => { setForm(f); setMsg(undefined); setErrors([]); setChange(undefined); }} />
        {/* 저장을 눌렀으면 같은 오류가 하단 바에 다른 오류와 함께 나옴 */}
        {errors.length === 0 && <ErrorList errors={need.errors} />}
      </section>

      <section aria-label="검토 결과" className="min-w-0 space-y-3">
        {/* 접은 동안에도 입력 쪽의 오류를 볼 수 있게 */}
        {folded && errors.length === 0 && <ErrorList errors={need.errors} />}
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
          <StartSteps note={draft.start || draft.end ? nameErrorText(pe!) : undefined} />
        ) : (
          <Results scenario={scenario} result={result} onFund={setFund} onFixed={setFixed} onInclude={setIncluded} onToCash={setToCash} fewest={fewest} onFewest={setFewest} change={change?.dataset === dataset ? change : undefined} onUndo={undoIncluded} />
        )}
        <p role="note" data-testid="plan-notice" className="text-[13px] font-medium text-slate-700">
          {PLAN_NOTICE}
        </p>
        <p role="note" className="flex items-center gap-1 text-[13px] text-slate-600">
          '{MORE_LABEL}'은 남은 참여율을 모두 쓴다고 가정한 상한
          <InfoTip label="참여율과 지급구분 기준" hint={`${REVIEW_NOTICE}\n${fundNote(dataset.company)}`} />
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
    <ReviewBar
      key={draft.id}
      result={result}
      tail={tail}
      open={barOpen}
      folded={folded}
      saveLabel={saved.some((x) => x.id === draft.id) ? '변경 저장' : '검토안 저장'}
      message={msg}
      errors={errors}
      onToggle={setBarOpen}
      onTail={(kind, id) => edit((s) => ({ ...s, tailPersons: { ...s.tailPersons, [kind]: id } }))}
      onSave={save}
      onCreate={() => setCreating(true)}
    />
    </div>
  );
}

const STEP_TITLES = ['과제 정보', '배정 방식과 목표 금액', '필요 인력 (선택)', `${MARGIN_TITLE} (선택)`] as const;

/** 사업기간을 넣기 전의 결과 자리: 시작 순서 (D109) */
function StartSteps({ note }: { note: string | undefined }) {
  const steps = [
    ['사업기간 넣기', '① 과제 정보 · 공고일을 넣으면 그 날짜 기준으로 계산'],
    ['현금·현물 목표 금액 넣기', '② 배정 방식과 목표 금액 · 금액에 맞춰 사람과 참여율을 자동으로 제안'],
    ['결과를 보고 조정', '사람을 넣거나 빼고 참여율을 고친 뒤 [이 구성으로 과제 만들기]'],
  ] as const;
  return (
    <div className="space-y-3 rounded-xl border border-sage-200 bg-white p-6" data-testid="review-start">
      <h2 className="font-semibold">신규 과제 검토 순서</h2>
      <ol className="space-y-3">
        {steps.map(([title, text], i) => (
          <li key={title} className="flex gap-3">
            <StepNumber n={i + 1} />
            <span>
              <span className="block text-sm font-medium">{title}</span>
              <span className="block text-[13px] text-slate-600">{text}</span>
            </span>
          </li>
        ))}
      </ol>
      {note && <p className="text-sm text-orange-700">{note}</p>}
    </div>
  );
}

/** 접은 입력 (D95): 단계 번호만 보이는 얇은 막대. 1100px 미만에서는 표 위에 가로로 */
function FoldedInput({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-sage-200 bg-white p-2 min-[1100px]:flex-col min-[1100px]:self-start min-[1100px]:px-1 min-[1100px]:py-3" data-testid="folded-input">
      <button type="button" aria-expanded={false} className={cx(btn.link, 'text-center text-[13px]')} onClick={onOpen}>
        입력 <span className="whitespace-nowrap">펼치기 »</span>
      </button>
      {STEP_TITLES.map((title, i) => (
        <button key={title} type="button" title={title} aria-label={`${i + 1}단계 ${title} 펼치기`} className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-[13px] font-semibold text-brand-900 hover:bg-brand-200" onClick={onOpen}>
          {i + 1}
        </button>
      ))}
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
      <Step n={1} title={STEP_TITLES[0]}>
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
      <Field label={MIN_RATE_LABEL}>
        <span className="flex items-center gap-1 text-sm">
          <PercentInput
            ariaLabel={MIN_RATE_LABEL}
            placeholder="없음"
            value={draft.minRate}
            onChange={(v) =>
              edit((s) => {
                const { minRate: _old, ...rest } = s;
                return v === undefined ? rest : { ...rest, minRate: v };
              })
            }
          />
          % <InfoTip label="최소 참여율 설명" hint={`${MIN_RATE_HINT}\n${MIN_RATE_RULE}\n③ 필요 인력의 'n% 이상'이 더 크면 그 값이 우선\n과제를 만들면 이 값이 과제 정보에 저장됨`} />
        </span>
      </Field>
      <Field label={ANNOUNCE_LABEL}>
        <span className="flex flex-wrap items-center gap-1.5">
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
        <InfoTip label="공고일 설명" hint={`${ANNOUNCE_HINT}\n${dataset.company.specialistRegistered ? '전문연구사업자 신고: 공고일이 없어도 전원 현금 가능' : "공고일 6개월 전 이후 입사자를 '현금 가능'으로 표시"}`} />
        {!draft.announceDate && (
          <span className="text-xs text-slate-600" data-testid="announce-empty">
            {announceEmpty(todayDate())}
          </span>
        )}
        </span>
      </Field>
      </Step>

      <Step n={2} title={STEP_TITLES[1]}>
        <PlanFields draft={draft} edit={edit} withLead={lead} staffed={staffing !== undefined} />
      </Step>

      <Step n={3} title={STEP_TITLES[2]}>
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
                <LeadPicker draft={draft} edit={edit} persons={result.persons} minRate={scenarioMinRate({ ...draft, staffing }, 'PI')} />
              ) : (
                <p className="text-[13px] text-slate-500">사업기간을 넣으면 연구책임자를 고를 수 있음</p>
              ))}
          </>
        ) : (
          <div>{num('total', '총 필요 참여율(%)', '% (300% = 3명분)', true)}</div>
        )}
        {!!draft.minRate && (
          <p className="text-xs text-slate-500" data-testid="min-rate-note">
            {[...new Set([...(lead ? [minRateText({ ...draft, staffing }, 'PI')] : []), minRateText({ ...draft, staffing })])].join(' · ')}
          </p>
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

      <details className="rounded-xl border border-sage-200 bg-white p-3">
        <summary className="cursor-pointer text-sm">
          <StepTitle n={4} title={STEP_TITLES[3]} /> <span className="block pl-7 text-[13px] text-slate-600 tabular-nums" data-testid="margin-summary">{marginText(draft.margin)}</span>
        </summary>
        <div className="mt-3">
          <MarginFields draft={draft} edit={edit} />
        </div>
      </details>
    </>
  );
}

const StepNumber = ({ n }: { n: number }) => <span className="mr-1.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-900">{n}</span>;

const StepTitle = ({ n, title }: { n: number; title: string }) => (
  <span className="font-semibold">
    <StepNumber n={n} />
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

