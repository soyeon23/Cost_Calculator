/**
 * 추가 과제 여력 (fix-batch-2, D44): 왼쪽 입력(가상 과제), 오른쪽 결과.
 * 시뮬레이션이다: 입력을 바꾸면 바로 다시 계산하고, 저장해도 실제 과제·배정은 바뀌지 않는다.
 * 단계 C 원칙: 필수 항목만 먼저, 나머지는 '추가 설정'에 접고 기본값과 다른 항목은 이름표로.
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { CapacityScenario, Dataset, PartialMonthMode, Person, RaiseTarget, RoundingPosition } from '../../domain/types';
import { CAPACITY_DEFAULTS, CAPACITY_NOTICE, CAPACITY_REASON_LABEL, computeCapacity, scenarioToProject, type CapacityResult } from '../../engine/capacity';
import { computeCapacityOptions, RAISE_TARGET_LABEL, RATE_READJUST_NOTICE, type CapacityOptions } from '../../engine/capacityOptions';
import { FUND_SOURCE_LABEL } from '../../engine/suggest';
import { appStore, useApp } from '../../store';
import { TagList } from '../components/Tag';
import { navStore } from '../nav';
import { DateTextInput, ErrorList, Field, OptionalMoneyInput, YmInput } from '../components/inputs';
import { btn, cx, fmtNum, fmtWon, inputCls, newId } from '../util';
import { NeededRaiseCard } from '../capacity/NeededRaiseCard';
import { DECIDED_ONLY_LABEL, diffText, fmtBp, newScenario, periodError, reasonTag, savedAtOf, scenarioErrors, scenarioTags, UNDECIDED_NOTE, UNDECIDED_TAG } from '../capacity/model';

type Patch = { [K in keyof CapacityScenario]?: CapacityScenario[K] | undefined };
/** undefined인 항목은 지워서(선택 항목 없음 = 기본값) 저장 형식을 깔끔하게 */
function applyPatch(s: CapacityScenario, patch: Patch): CapacityScenario {
  const next: Record<string, unknown> = { ...s };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  return next as unknown as CapacityScenario;
}

const PARTIAL_LABEL: Record<PartialMonthMode, string> = { daily: '일할 (새 과제 기본)', half: '반월 (0.5개월)', full: '한 달' };
const ROUNDING_CHOICES: { unit: 1 | 1000; position: RoundingPosition; label: string }[] = [
  { unit: 1000, position: 'row', label: '천 원 · 구간 행별 (새 과제 기본)' },
  { unit: 1000, position: 'cell', label: '천 원 · 사람·연차 셀별' },
  { unit: 1000, position: 'month', label: '천 원 · 월별' },
  { unit: 1, position: 'row', label: '원 · 구간 행별' },
  { unit: 1, position: 'cell', label: '원 · 사람·연차 셀별' },
  { unit: 1, position: 'month', label: '원 · 월별' },
];

/** 소수 둘째 자리까지의 % 입력 (빈칸 = 없음) */
function PercentInput(props: { value: number | undefined; onChange: (v: number | undefined) => void; ariaLabel: string; placeholder?: string }) {
  const [text, setText] = useState(props.value === undefined ? '' : String(props.value));
  // 입력 중인 글자(예: '20.')는 값과 맞으면 그대로, 다른 가상 과제를 열어 값이 바뀌면 그 값으로
  const inSync = text === '' ? props.value === undefined : Number(text) === props.value;
  const shown = inSync ? text : props.value === undefined ? '' : String(props.value);
  return (
    <input
      inputMode="decimal"
      aria-label={props.ariaLabel}
      placeholder={props.placeholder}
      className={cx(inputCls, 'w-20 text-right tabular-nums')}
      value={shown}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.]/g, '');
        setText(t);
        if (t === '') return props.onChange(undefined);
        const n = Math.floor(Number(t) * 100) / 100;
        if (Number.isFinite(n)) props.onChange(Math.min(100, Math.max(0, n)));
      }}
    />
  );
}

export function CapacityPage() {
  const dataset = useApp((s) => s.dataset);
  const saved = dataset.capacityScenarios ?? [];
  const [draft, setDraft] = useState<CapacityScenario>(() => newScenario(newId('cs')));
  const [errors, setErrors] = useState<string[]>([]);
  const [msg, setMsg] = useState<string>();
  const set = (patch: Patch) => {
    setDraft((d) => applyPatch(d, patch));
    setMsg(undefined);
  };

  const pe = periodError(draft);
  const result = useMemo(() => (pe ? undefined : computeCapacity(dataset, draft)), [dataset, draft, pe]);
  const options = useMemo(() => (result ? computeCapacityOptions(dataset, draft, result) : undefined), [dataset, draft, result]);
  const isSaved = saved.some((x) => x.id === draft.id);

  const save = () => {
    const errs = scenarioErrors(draft);
    setErrors(errs);
    if (errs.length > 0) return;
    const s = { ...draft, name: draft.name.trim(), savedAt: savedAtOf() };
    appStore.getState().upsertScenario(s);
    setDraft(s);
    setMsg(`저장함: ${s.name} · 실제 과제·배정은 그대로`);
  };
  const open = (s: CapacityScenario) => {
    setDraft(s);
    setErrors([]);
    setMsg(undefined);
  };
  const remove = (s: CapacityScenario) => {
    if (!window.confirm(`가상 과제 '${s.name}'을(를) 삭제할까요?\n\n- 실제 과제·배정에는 영향 없음`)) return;
    appStore.getState().deleteScenario(s.id);
    if (draft.id === s.id) setDraft(newScenario(newId('cs')));
  };

  return (
    <div className="mx-auto grid max-w-[1240px] gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
      <section aria-label="가상 과제 입력" className="space-y-3">
        <div className="rounded-xl border border-sage-200 bg-white p-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">저장한 가상 과제</h2>
            <button type="button" className={btn.link} onClick={() => open(newScenario(newId('cs')))}>
              + 새 가상 과제
            </button>
          </div>
          {saved.length === 0 ? (
            <p className="mt-1 text-[13px] text-slate-500">없음 · 저장하면 다시 열 수 있음 (실제 계산에는 들어가지 않음)</p>
          ) : (
            <ul className="mt-1 divide-y divide-sage-100" aria-label="저장한 가상 과제 목록">
              {saved.map((s) => (
                <li key={s.id} className={cx('flex items-center gap-2 py-1 text-sm', s.id === draft.id && 'font-semibold')}>
                  <span className="min-w-0 flex-1 truncate">
                    {s.name} <span className="text-[13px] font-normal text-slate-500">{s.start}~{s.end}</span>
                  </span>
                  <button type="button" className={btn.link} onClick={() => open(s)} aria-label={`${s.name} 열기`}>
                    열기
                  </button>
                  <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => remove(s)} aria-label={`${s.name} 삭제`}>
                    삭제
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <ScenarioForm draft={draft} set={set} persons={dataset.persons} />

        <ErrorList errors={errors} />
        <div className="flex items-center gap-2">
          <button type="button" className={cx(btn.base, btn.primary)} onClick={save}>
            {isSaved ? '변경 저장' : '가상 과제 저장'}
          </button>
          {msg && (
            <span role="status" className="text-[13px] text-slate-600">
              {msg}
            </span>
          )}
        </div>
      </section>

      <section aria-label="추가 과제 여력 결과" className="min-w-0 space-y-3">
        <p role="note" className="rounded-xl border border-sage-300 bg-sage-100 p-3 text-[13px] text-slate-700">
          {CAPACITY_NOTICE}
        </p>
        {!result ? (
          <p className="rounded-xl border border-sage-200 bg-white p-4 text-sm text-slate-600">{pe}</p>
        ) : (
          <>
            <Results dataset={dataset} draft={draft} result={result} options={options!} />
            <CreateProject key={draft.id} draft={draft} result={result} />
          </>
        )}
      </section>
    </div>
  );
}

function ScenarioForm({ draft, set, persons }: { draft: CapacityScenario; set: (p: Patch) => void; persons: readonly Person[] }) {
  const tags = scenarioTags(draft, persons);
  const chosen = new Set(draft.personIds ?? persons.map((p) => p.id));
  const positions = [...new Set(persons.map((p) => p.position))];
  const rounding: NonNullable<CapacityScenario['roundingOverride']> = draft.roundingOverride ?? CAPACITY_DEFAULTS.roundingOverride;
  const setRounding = (v: NonNullable<CapacityScenario['roundingOverride']>) => {
    const def = CAPACITY_DEFAULTS.roundingOverride;
    set({ roundingOverride: v.unit === def.unit && v.position === def.position && !v.mode ? undefined : v });
  };
  const togglePerson = (id: string, on: boolean) => {
    const next = persons.map((p) => p.id).filter((x) => (x === id ? on : chosen.has(x)));
    set({ personIds: next.length === persons.length ? undefined : next });
  };
  return (
    <div className="space-y-3 rounded-xl border border-sage-200 bg-white p-3">
      <h2 className="text-sm font-semibold">가상 과제</h2>
      <Field label="가상 과제명">
        <input aria-label="가상 과제명" className={cx(inputCls, 'w-full')} placeholder="예: 2027 신규 제조AI 과제(검토)" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <div>
        <span className="text-xs font-medium text-slate-600">과제 기간</span>
        <div className="flex items-center gap-2">
          <YmInput allowDate ariaLabel="과제 기간 시작" value={draft.start} onChange={(v) => set({ start: v })} />
          <span className="text-slate-500">~</span>
          <YmInput allowDate ariaLabel="과제 기간 종료" value={draft.end} onChange={(v) => set({ end: v })} />
        </div>
        <span className="text-xs text-slate-500">YYYY-MM 또는 YYYY-MM-DD · 연차는 1월~12월 단위로 자동 분할</span>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={draft.countsTowardLimit} onChange={(e) => set({ countsTowardLimit: e.target.checked })} />
        3책5공 산입 (산입하지 않는 사업이면 끔)
      </label>
      <div className="flex flex-wrap gap-3">
        <Field label="목표 인건비: 현금">
          <OptionalMoneyInput ariaLabel="목표 현금" value={draft.targetCash} onChange={(v) => set({ targetCash: v })} />
        </Field>
        <Field label="목표 인건비: 현물">
          <OptionalMoneyInput ariaLabel="목표 현물" value={draft.targetInKind} onChange={(v) => set({ targetInKind: v })} />
        </Field>
      </div>

      <details className="rounded-lg border border-sage-200">
        <summary className="flex cursor-pointer flex-wrap items-center gap-1.5 px-2 py-1.5 text-sm font-medium">
          추가 설정 <TagList tags={tags} label="기본값과 다른 설정" />
        </summary>
        <div className="space-y-3 border-t border-sage-200 p-2">
          <Field label="공고일 (선택)" hint="넣으면 신규채용 현금 판정(제65조④제1호) 적용 · 인정 시작 = 공고일 6개월 전">
            <DateTextInput ariaLabel="공고일" placeholder="YYYY-MM-DD" value={draft.announceDate ?? ''} onChange={(v) => set({ announceDate: v === '' ? undefined : v })} />
          </Field>
          <Field label="월 중 시작·종료 달 계산" hint={draft.partialMonth === 'half' ? '고시 기준이 아닌 기관 관행 — 전문기관 지침 확인' : undefined}>
            <select
              aria-label="월 중 계산 방식"
              className={inputCls}
              value={draft.partialMonth ?? CAPACITY_DEFAULTS.partialMonth}
              onChange={(e) => set({ partialMonth: e.target.value === CAPACITY_DEFAULTS.partialMonth ? undefined : (e.target.value as PartialMonthMode) })}
            >
              {(Object.keys(PARTIAL_LABEL) as PartialMonthMode[]).map((k) => (
                <option key={k} value={k}>
                  {PARTIAL_LABEL[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="금액 반올림 방법">
            <select
              aria-label="금액 반올림 방법"
              className={inputCls}
              value={rounding.mode ?? 'floor'}
              onChange={(e) => setRounding({ unit: rounding.unit, position: rounding.position, ...(e.target.value === 'round' ? { mode: 'round' } : {}) })}
            >
              <option value="floor">버림</option>
              <option value="round">반올림</option>
            </select>
          </Field>
          <Field label="금액 반올림 단위 · 위치" hint="계획서·협약 표는 '천 원 · 구간 행별', 월 집행액은 '원 · 월별'">
            <select
              aria-label="금액 반올림"
              className={inputCls}
              value={`${rounding.unit}|${rounding.position}`}
              onChange={(e) => {
                const [u, pos] = e.target.value.split('|');
                setRounding({ ...rounding, unit: Number(u), position: pos as RoundingPosition });
              }}
            >
              {ROUNDING_CHOICES.map((c) => (
                <option key={`${c.unit}|${c.position}`} value={`${c.unit}|${c.position}`}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>

          <fieldset className="space-y-1">
            <legend className="text-xs font-medium text-slate-600">대상 인력 · 사람별 최대 참여율 (기본 전체 · 100%)</legend>
            <div className="flex flex-wrap items-center gap-1 text-[13px]">
              <button type="button" className={btn.link} onClick={() => set({ personIds: undefined })}>
                전체
              </button>
              {positions.map((pos) => (
                <button key={pos} type="button" className={btn.link} onClick={() => set({ personIds: persons.filter((p) => p.position === pos).map((p) => p.id) })}>
                  · 직급 {pos}만
                </button>
              ))}
            </div>
            <ul className="max-h-56 space-y-0.5 overflow-auto">
              {persons.map((p) => (
                <li key={p.id} className="flex items-center gap-2 text-sm">
                  <label className="flex min-w-0 flex-1 items-center gap-1.5">
                    <input type="checkbox" checked={chosen.has(p.id)} onChange={(e) => togglePerson(p.id, e.target.checked)} aria-label={`${p.name} 대상`} />
                    <span className="truncate">
                      {p.name} <span className="text-[13px] text-slate-500">({p.position})</span>
                    </span>
                  </label>
                  <PercentInput
                    ariaLabel={`${p.name} 최대 참여율`}
                    placeholder="100"
                    value={draft.maxRates?.[p.id]}
                    onChange={(v) => {
                      const next = { ...(draft.maxRates ?? {}) };
                      if (v === undefined) delete next[p.id];
                      else next[p.id] = v;
                      set({ maxRates: Object.keys(next).length > 0 ? next : undefined });
                    }}
                  />
                  <span className="text-[13px] text-slate-500">%</span>
                </li>
              ))}
            </ul>
          </fieldset>

          <div className="flex flex-wrap gap-3">
            <Field label="연구책임자 (선택)" hint="지정하면 책임 과제 상한 적용">
              <select aria-label="연구책임자" className={inputCls} value={draft.piPersonId ?? ''} onChange={(e) => set({ piPersonId: e.target.value === '' ? undefined : e.target.value })}>
                <option value="">지정 안 함</option>
                {persons.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="최소 참여율 (선택)" hint="여유가 이보다 적은 달은 제외">
              <span className="flex items-center gap-1">
                <PercentInput ariaLabel="최소 참여율" value={draft.minRate} onChange={(v) => set({ minRate: v })} />
                <span className="text-[13px] text-slate-500">%</span>
              </span>
            </Field>
          </div>

          <fieldset className="space-y-1 rounded-lg border border-sage-200 p-2">
            <legend className="px-1 text-xs font-medium text-slate-600">가정: 신규 채용 (결과의 '가정 반영' 줄에 따로 표시)</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={!!draft.newHire}
                onChange={(e) => set({ newHire: e.target.checked ? { monthlyPay: 0, hireDate: draft.start, count: 1 } : undefined })}
              />
              신규 채용 가정 넣기
            </label>
            {draft.newHire && (
              <div className="flex flex-wrap gap-2">
                <Field label="월급여">
                  <OptionalMoneyInput ariaLabel="신규 채용 월급여" value={draft.newHire.monthlyPay || undefined} onChange={(v) => set({ newHire: { ...draft.newHire!, monthlyPay: v ?? 0 } })} />
                </Field>
                <Field label="입사일">
                  <DateTextInput ariaLabel="신규 채용 입사일" value={draft.newHire.hireDate} onChange={(v) => set({ newHire: { ...draft.newHire!, hireDate: v } })} />
                </Field>
                <Field label="인원 수">
                  <input
                    aria-label="신규 채용 인원 수"
                    inputMode="numeric"
                    className={cx(inputCls, 'w-14 text-right')}
                    value={draft.newHire.count}
                    onChange={(e) => set({ newHire: { ...draft.newHire!, count: Math.min(100, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1)) } })}
                  />
                </Field>
              </div>
            )}
          </fieldset>

          <fieldset className="space-y-1 rounded-lg border border-sage-200 p-2">
            <legend className="px-1 text-xs font-medium text-slate-600">가정: 연봉 인상 (가상 과제 기간의 급여 이력 모든 항목, 원 미만 버림)</legend>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="인상률">
                <span className="flex items-center gap-1">
                  <PercentInput
                    ariaLabel="연봉 인상률"
                    value={draft.raise?.rate}
                    onChange={(v) => set({ raise: v === undefined ? undefined : { target: 'activeAtStart', ...draft.raise, rate: v } })}
                  />
                  <span className="text-[13px] text-slate-500">%</span>
                </span>
              </Field>
              {draft.raise && (
                <Field label="인상 대상">
                  <select
                    aria-label="인상 대상"
                    className={inputCls}
                    value={draft.raise.target}
                    onChange={(e) => {
                      const target = e.target.value as RaiseTarget;
                      set({ raise: { rate: draft.raise!.rate, target, ...(target === 'selected' ? { personIds: draft.raise!.personIds ?? [] } : {}) } });
                    }}
                  >
                    {(Object.keys(RAISE_TARGET_LABEL) as RaiseTarget[]).map((k) => (
                      <option key={k} value={k}>
                        {RAISE_TARGET_LABEL[k]}
                        {k === 'activeAtStart' ? ' (기본)' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            {draft.raise?.target === 'selected' && (
              <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
                {persons.map((p) => (
                  <li key={p.id}>
                    <label className="flex items-center gap-1 text-sm">
                      <input
                        type="checkbox"
                        aria-label={`${p.name} 인상`}
                        checked={draft.raise!.personIds?.includes(p.id) ?? false}
                        onChange={(e) => {
                          const cur = draft.raise!.personIds ?? [];
                          set({ raise: { ...draft.raise!, personIds: e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id) } });
                        }}
                      />
                      {p.name}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        </div>
      </details>
    </div>
  );
}

/**
 * 실제 과제로 등록 (F6): 미리보기 → 확인창 → 반영. 고른 사람만(처음에는 아무도 고르지 않음), 기본 참여율 0%.
 * '사용 가능 참여율로 채우기'는 따로 눌렀을 때만. 반영 뒤에는 일반 과제처럼 검증되고 과제 패널이 열린다.
 */
function CreateProject({ draft, result }: { draft: CapacityScenario; result: CapacityResult }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const available = result.persons.filter((p) => p.months.some((m) => m.usableBp > 0)).map((p) => p.personId);
  const pickedCount = result.persons.filter((p) => picked.has(p.personId)).length;
  const [fill, setFill] = useState(false);
  const [done, setDone] = useState<string>();
  const nameError = draft.name.trim() === '' ? '가상 과제명을 입력하세요 (과제명으로 씀)' : undefined;
  const preview = useMemo(() => {
    let n = 0;
    return scenarioToProject(draft, result, { projectId: 'preview', personIds: [...picked], fill, newId: () => `preview-${++n}` });
  }, [draft, result, picked, fill]);
  const nameOf = (id: string) => result.persons.find((p) => p.personId === id)?.name ?? id;

  const create = () => {
    if (nameError) return;
    if (
      !window.confirm(
        `실제 과제를 만듭니다.\n\n- 과제: ${draft.name.trim()} (${draft.start}~${draft.end}, 연차 ${result.project.periods.length}개)\n- 배정: ${preview.assignments.length === 0 ? '0건 (과제만 만듦)' : `${preview.assignments.length}건 · ${fill ? '사용 가능 참여율로 채움' : '참여율 0%'}`}\n- 만든 뒤에는 일반 과제처럼 검증됩니다. 과제번호·협약 인건비는 과제 패널에서 입력하세요.\n\n계속할까요?`,
      )
    )
      return;
    const projectId = newId('project');
    const { project, assignments } = scenarioToProject({ ...draft, name: draft.name.trim() }, result, { projectId, personIds: [...picked], fill, newId: () => newId('assignment') });
    const st = appStore.getState();
    st.upsertProject(project);
    for (const a of assignments) st.upsertAssignment(a);
    st.setAssumed(draft.id, undefined); // 실제 과제가 됐으므로 가정에서는 뺌 (D80)
    setDone(`과제를 만들었습니다: ${project.name} · 배정 ${assignments.length}건`);
    setOpen(false);
    navStore.getState().openPanel({ kind: 'project', id: projectId });
  };

  if (!open)
    return (
      <div className="flex items-center gap-2">
        <button type="button" className={cx(btn.base, btn.secondary)} onClick={() => setOpen(true)}>
          이 결과로 과제 만들기
        </button>
        {done && (
          <span role="status" className="text-[13px] text-slate-600">
            {done}
          </span>
        )}
      </div>
    );
  return (
    <Card title="이 결과로 과제 만들기 (미리보기)">
      <p className="text-[13px] text-slate-600">고른 사람만 배정 · 기본 참여율 0% · 참여율은 실제 업무 비중으로 정하세요(고시 제65조②)</p>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" className={cx(btn.base, btn.secondary)} disabled={available.length === 0} onClick={() => setPicked((cur) => new Set([...cur, ...available]))}>
          여유 있는 사람 모두 선택
        </button>
        <span className="text-[13px] tabular-nums text-slate-600" data-testid="picked-count">
          선택 {pickedCount}명 / 전체 {result.persons.length}명
        </span>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1" aria-label="배정할 사람">
        {result.persons.map((p) => (
          <li key={p.personId}>
            <label className="flex items-center gap-1 text-sm">
              <input
                type="checkbox"
                aria-label={`${p.name} 배정`}
                checked={picked.has(p.personId)}
                onChange={(e) =>
                  setPicked((cur) => {
                    const next = new Set(cur);
                    if (e.target.checked) next.add(p.personId);
                    else next.delete(p.personId);
                    return next;
                  })
                }
              />
              {p.name}
              {p.undecided && <UndecidedTag />}
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" className={cx(btn.base, fill ? btn.primary : btn.secondary)} aria-pressed={fill} onClick={() => setFill((f) => !f)}>
          사용 가능 참여율로 채우기
        </button>
        <span className="text-[13px] text-slate-500">{fill ? '켜짐: 같은 참여율 구간마다 배정 1건, 0%인 달은 넣지 않음' : '꺼짐: 재직 달 전체에 참여율 0% 배정'}</span>
      </div>
      <table className="mt-2 w-full text-sm" aria-label="만들 배정 미리보기">
        <thead className="text-[13px] text-slate-500">
          <tr>
            <th className="text-left font-medium">성명</th>
            <th className="text-left font-medium">참여 기간</th>
            <th className="text-right font-medium">참여율</th>
            <th className="text-left font-medium">역할</th>
            <th className="text-left font-medium">재원</th>
          </tr>
        </thead>
        <tbody>
          {preview.assignments.map((a) => (
            <tr key={a.id} className="border-t border-sage-100">
              <td>{nameOf(a.personId)}</td>
              <td className="tabular-nums">
                {a.start}~{a.end}
              </td>
              <td className="text-right tabular-nums">{a.rate}%</td>
              <td>{a.role === 'PI' ? '연구책임자' : '참여연구원'}</td>
              <td>{FUND_SOURCE_LABEL[a.fundSource]}</td>
            </tr>
          ))}
          {preview.assignments.length === 0 && (
            <tr>
              <td colSpan={5} className="text-slate-500">
                배정 없음 (과제만 만듦)
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {nameError && <ErrorList errors={[nameError]} />}
      <div className="mt-2 flex gap-2">
        <button type="button" className={cx(btn.base, btn.primary)} disabled={!!nameError} onClick={create}>
          과제 만들기
        </button>
        <button type="button" className={cx(btn.base, btn.secondary)} onClick={() => setOpen(false)}>
          취소
        </button>
      </div>
    </Card>
  );
}

const UndecidedTag = () => (
  <span className="ml-1 rounded-full bg-slate-100 px-1.5 text-[13px] text-slate-600" title={UNDECIDED_NOTE}>
    {UNDECIDED_TAG}
  </span>
);

function Money({ value, className }: { value: number; className?: string }) {
  return <span className={cx('whitespace-nowrap tabular-nums', className)}>{fmtWon(value)}</span>;
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-sage-200 bg-white p-3">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {children}
    </div>
  );
}

function Results({ dataset, draft, result: r, options: o }: { dataset: Dataset; draft: CapacityScenario; result: CapacityResult; options: CapacityOptions }) {
  const short = !!r.targets && ((r.targets.cash?.diff ?? 0) < 0 || (r.targets.inKind?.diff ?? 0) < 0);
  const cashShort = (r.targets?.cash?.diff ?? 0) < 0;
  const inKindShort = (r.targets?.inKind?.diff ?? 0) < 0;
  const assumedParts = [draft.newHire ? `신규 채용 ${draft.newHire.count}명` : '', draft.raise ? `연봉 인상 ${draft.raise.rate}%` : ''].filter(Boolean).join(' · ');
  return (
    <>
      <Card title="최대 편성 가능 인건비 (지금 인력)">
        <dl className="grid grid-cols-3 gap-2" aria-label="최대 편성 가능 인건비">
          {(
            [
              ['전체', r.total.total],
              ['현금 가능', r.total.cash],
              ['현물', r.total.inKind],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-lg bg-sage-50 p-2">
              <dt className="text-[13px] text-slate-600">{k}</dt>
              <dd className="text-right text-lg font-semibold" data-testid={`capacity-${k}`}>
                <Money value={v} />
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-sm" data-testid="capacity-decided-only">
          {DECIDED_ONLY_LABEL} <Money value={r.decidedOnly.total} className="font-semibold" />
          <span className="text-[13px] text-slate-500">
            {' '}
            {r.undecidedCount > 0 ? `· 위 금액은 ${UNDECIDED_TAG} ${r.undecidedCount}명 · ${UNDECIDED_NOTE}` : '· 참여율 미정 인원 없음'}
          </span>
        </p>
        {r.byYear.length > 1 && (
          <table className="mt-2 w-full text-sm" aria-label="연차별 편성 가능액">
            <thead className="text-[13px] text-slate-500">
              <tr>
                <th className="text-left font-medium">연차</th>
                <th className="text-right font-medium">현금 가능</th>
                <th className="text-right font-medium">현물</th>
                <th className="text-right font-medium">전체</th>
              </tr>
            </thead>
            <tbody>
              {r.byYear.map((y) => (
                <tr key={y.year} className="border-t border-sage-100">
                  <td>
                    {y.year}차년도 <span className="text-[13px] text-slate-500">({y.start}~{y.end})</span>
                  </td>
                  <td className="text-right">
                    <Money value={y.total.cash} />
                  </td>
                  <td className="text-right">
                    <Money value={y.total.inKind} />
                  </td>
                  <td className="text-right">
                    <Money value={y.total.total} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {r.targets && (
          <table className="mt-2 w-full text-sm" aria-label="목표 대비">
            <thead className="text-[13px] text-slate-500">
              <tr>
                <th className="text-left font-medium">재원</th>
                <th className="text-right font-medium">목표</th>
                <th className="text-right font-medium">가능</th>
                <th className="text-right font-medium">부족 · 남음</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['현금', r.targets.cash],
                  ['현물', r.targets.inKind],
                ] as const
              ).map(([k, t]) =>
                t ? (
                  <tr key={k} className="border-t border-sage-100" data-testid={`target-${k}`}>
                    <td>{k}</td>
                    <td className="text-right">
                      <Money value={t.target} />
                    </td>
                    <td className="text-right">
                      <Money value={t.available} />
                    </td>
                    <td className={cx('text-right tabular-nums', t.diff < 0 && 'font-semibold text-red-700')}>{diffText(t.diff)}</td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        )}
        {o.assumed && (
          <p className="mt-2 rounded-lg border border-dashed border-sage-300 p-2 text-sm" data-testid="capacity-assumed">
            가정 반영({assumedParts}): 전체 <Money value={o.assumed.total.total} /> · 현금 <Money value={o.assumed.total.cash} /> · 현물{' '}
            <Money value={o.assumed.total.inKind} />
            <span className="text-[13px] text-slate-500">
              {' '}
              (지금 인력 대비 현금 {o.assumed.delta.cash >= 0 ? '+' : ''}
              {fmtNum(o.assumed.delta.cash)}원 · 현물 {o.assumed.delta.inKind >= 0 ? '+' : ''}
              {fmtNum(o.assumed.delta.inKind)}원)
            </span>
          </p>
        )}
      </Card>

      <Card title="사람별 사용 가능 참여율">
        <div className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="사람별 월별 사용 가능 참여율">
            <thead className="text-[13px] text-slate-500">
              <tr>
                <th className="sticky left-0 bg-white pr-2 text-left font-medium">성명 (직급)</th>
                <th className="px-1 text-right font-medium whitespace-nowrap">동시수행 과제</th>
                {r.months.map((m) => (
                  <th key={m} className="px-1 text-right font-medium whitespace-nowrap">
                    {m}
                  </th>
                ))}
                <th className="px-1 text-right font-medium">합계</th>
                <th className="pl-2 text-left font-medium">재원</th>
              </tr>
            </thead>
            <tbody>
              {r.persons.map((p) => (
                <tr key={p.personId} className="border-t border-sage-100" data-testid={`capacity-row-${p.personId}`}>
                  <td className="sticky left-0 bg-white pr-2 whitespace-nowrap">
                    {p.name} <span className="text-[13px] text-slate-500">({p.position})</span>
                    {p.pi && <span className="ml-1 text-[13px] text-slate-600">· 연구책임자</span>}
                    {p.undecided && <UndecidedTag />}
                  </td>
                  <td className="px-1 text-right tabular-nums">{p.concurrent}개</td>
                  {p.months.map((m) => (
                    <td
                      key={m.month}
                      className={cx('px-1 text-right whitespace-nowrap tabular-nums', m.usableBp === 0 && 'text-slate-400')}
                      title={m.reason ? `${CAPACITY_REASON_LABEL[m.reason]} · 여유 ${fmtBp(m.headroomBp)}` : `여유 ${fmtBp(m.headroomBp)}`}
                    >
                      {m.reason && m.reason !== 'noSalary' ? <span className="text-[13px] text-orange-700">{reasonTag(m.reason)}</span> : fmtBp(m.usableBp)}
                      {m.reason === 'noSalary' && <span className="ml-0.5 text-[13px] text-orange-700">{reasonTag(m.reason)}</span>}
                    </td>
                  ))}
                  <td className="px-1 text-right">
                    <Money value={p.amount} />
                  </td>
                  <td className="pl-2 whitespace-nowrap" title={p.fundReason}>
                    {p.amount > 0 ? FUND_SOURCE_LABEL[p.fundSource] : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-sage-300 font-medium" data-testid="capacity-monthly">
                <td className="sticky left-0 bg-white pr-2">월별 여력</td>
                <td />
                {r.monthly.map((m) => (
                  <td key={m.month} className="px-1 text-right whitespace-nowrap tabular-nums">
                    {fmtNum(m.amount)}
                  </td>
                ))}
                <td className="px-1 text-right">
                  <Money value={r.total.total} />
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-1 text-[13px] text-slate-500">월별 여력은 달마다 원 미만을 버린 참고치 · 합계는 가상 과제의 반올림 기준</p>
      </Card>

      <Card title="제외 인원">
        {r.excluded.length === 0 ? (
          <p className="text-sm text-slate-500">없음</p>
        ) : (
          <ul className="space-y-0.5 text-sm" aria-label="제외 인원 목록">
            {r.excluded.map((g) => (
              <li key={g.reason}>
                <span className="text-orange-700">{reasonTag(g.reason)}</span> {g.persons.length}명:{' '}
                {g.persons.map((p) => `${p.name}(${p.months.length === r.months.length ? '전 기간' : `${p.months.length}개월`})`).join(', ')}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {short && <NeededRaiseCard key={draft.id} dataset={dataset} draft={draft} result={r} />}

      {short && (
        <Card title="부족할 때 선택지 (참고치 · 자동으로 반영하지 않음)">
          <ul className="space-y-2 text-sm">
            {cashShort && (
              <li data-testid="option-new-hire">
                <span className="font-medium">현금 · 신규 채용</span>
                {o.newHire ? (
                  <p>
                    1인당 <Money value={o.newHire.perPerson} /> (월급여 {fmtNum(o.newHire.monthlyPay)}원 × 100%, {o.newHire.hireDate} 입사부터 과제 종료까지)
                    {o.newHire.needed !== undefined ? (
                      <> → 필요 인원 <strong>{o.newHire.needed}명</strong> (올림)</>
                    ) : !o.newHire.cash ? (
                      <span className="text-orange-700"> → 공고일 기준 신규채용 인정 기간 밖이거나 공고일 미입력: 현물로 계상되어 현금 부족을 메우지 못함</span>
                    ) : null}
                    <span className="block text-[13px] text-slate-500">공고문의 신규채용 기준을 확인하세요</span>
                  </p>
                ) : (
                  <p className="text-slate-500">추가 설정 › 가정: 신규 채용에 월급여·입사일을 넣으면 필요 인원을 계산</p>
                )}
              </li>
            )}
            {inKindShort && (
              <li data-testid="option-raise">
                <span className="font-medium">현물 · 연봉 인상</span>
                {o.raise ? (
                  <p>
                    {o.raise.rate}% 인상({RAISE_TARGET_LABEL[o.raise.target]}) → 현물 +{fmtNum(o.raise.delta.inKind)}원
                    {o.raise.delta.cash !== 0 && <> · 현금 +{fmtNum(o.raise.delta.cash)}원</>}
                    {o.raise.persons.some((p) => p.noEffect) && (
                      <span className="block text-[13px] text-slate-500">
                        효과 없음(여유 0%·제외): {o.raise.persons.filter((p) => p.noEffect).map((p) => p.name).join(', ')}
                      </span>
                    )}
                  </p>
                ) : (
                  <p className="text-slate-500">추가 설정 › 가정: 연봉 인상에 인상률을 넣으면 늘어나는 금액을 계산</p>
                )}
              </li>
            )}
            {inKindShort && (
              <li data-testid="option-delay">
                <span className="font-medium">현물 · 시작 시기 조정</span> (기간 길이 유지, 연차 다시 분할)
                <table className="mt-1 w-full text-sm">
                  <tbody>
                    {o.delays.map((d) => (
                      <tr key={d.months} className="border-t border-sage-100">
                        <td>{d.months}개월 늦춤</td>
                        <td className="text-[13px] text-slate-500">
                          {d.start}~{d.end}
                        </td>
                        <td className="text-right">
                          전체 <Money value={d.total.total} />
                        </td>
                        <td className="text-right">
                          현물 <Money value={d.total.inKind} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </li>
            )}
            <li className="text-slate-600">{RATE_READJUST_NOTICE}</li>
            {o.specialist && (
              <li data-testid="option-specialist">
                <span className="font-medium">전문연구사업자 신고</span>: 신고 시 현금 가능으로 바뀌는 금액 <Money value={o.specialist.cashIfRegistered} /> (공고 조건과 기관부담금 현금·현물 비율 확인 필요)
              </li>
            )}
          </ul>
        </Card>
      )}
    </>
  );
}
