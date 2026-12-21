import { useEffect, useState } from 'react';
import type { Leave, LeaveType, Person, SalaryComponents, SalaryRecord } from '../../domain/types';
import { personSchema } from '../../domain/schema';
import { compareYm, dateToYm, indexToYm, isYearMonth, ymToIndex } from '../../domain/yearMonth';
import { annualTotal } from '../../engine/cost';
import { useApp } from '../../store';
import { ErrorList, Field, MaskedAmount, MoneyInput } from '../components/inputs';
import { btn, cx, inputCls, newId } from '../util';
import { zodMessages } from '../zodMessages';
import { focusRing, scrollToElement, useNav } from '../nav';

const FIELD_LABELS: Record<string, string> = {
  name: '이름',
  position: '직급',
  hireDate: '입사일',
  resignDate: '퇴사일',
  hireType: '구분',
  salaryHistory: '급여 이력',
  effectiveFrom: '적용 시작월',
  components: '',
  baseSalary: '기본급',
  allowances: '수당',
  bonus: '상여',
  insuranceEmployer: '4대보험 기관부담',
  severanceReserve: '퇴직급여충당금',
  leaves: '휴직',
  start: '시작월',
  end: '종료월',
  type: '유형',
};

const OPTIONAL_ITEMS = ['allowances', 'bonus', 'insuranceEmployer', 'severanceReserve'] as const;
const LEAVE_TYPES: LeaveType[] = ['육아휴직', '병가', '기타'];
const HIRE_TYPE_LABEL = { existing: '기존 인력 (현물)', new: '신규 채용 (현금)' } as const;

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

function emptySalary(): SalaryComponents {
  return {
    baseSalary: 0,
    allowances: 0,
    bonus: 0,
    insuranceEmployer: 0,
    severanceReserve: 0,
    include: { allowances: true, bonus: true, insuranceEmployer: true, severanceReserve: true },
  };
}

function newPerson(): Person {
  return {
    id: newId('person'),
    name: '',
    position: '',
    hireDate: '',
    hireType: 'existing',
    salaryHistory: [{ effectiveFrom: thisMonth(), components: emptySalary() }],
    leaves: [],
  };
}

/** 적용 시작월 오름차순 (형식이 틀린 값은 비교하지 않음) */
const sortedHistory = (h: readonly SalaryRecord[]) =>
  [...h].sort((a, b) =>
    isYearMonth(a.effectiveFrom) && isYearMonth(b.effectiveFrom) ? compareYm(a.effectiveFrom, b.effectiveFrom) : 0,
  );

export function PersonsPage() {
  const persons = useApp((s) => s.dataset.persons);
  const assignments = useApp((s) => s.dataset.assignments);
  const externals = useApp((s) => s.dataset.externalParticipations);
  const upsertPerson = useApp((s) => s.upsertPerson);
  const deletePerson = useApp((s) => s.deletePerson);
  const [draft, setDraft] = useState<Person | null>(null);
  const focus = useNav((s) => s.focus);
  const focusedId = focus?.kind === 'person' ? focus.id : undefined;

  // 검증 목록에서 이동: 편집 중이 아니면 해당 인력 수정 폼을 연다
  useEffect(() => {
    if (focus?.kind !== 'person') return;
    const p = persons.find((x) => x.id === focus.id);
    if (p && draft === null) {
      setDraft(structuredClone(p));
      scrollToElement('person-form');
    } else scrollToElement(`person-row-${focus.id}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.seq]);

  const remove = (p: Person) => {
    const n = assignments.filter((a) => a.personId === p.id).length;
    const x = externals.filter((e) => e.personId === p.id).length;
    const extra = [
      n > 0 ? `참여 배정 ${n}건` : '',
      x > 0 ? `외부 참여 과제 ${x}건` : '',
    ].filter(Boolean);
    const msg = extra.length > 0 ? `\n이 인력의 ${extra.join(', ')}도 함께 삭제됩니다.` : '';
    if (window.confirm(`'${p.name || '이름 없음'}' 인력을 삭제할까요?${msg}`)) {
      deletePerson(p.id);
      if (draft?.id === p.id) setDraft(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">인력</h2>
        <button className={cx(btn.base, btn.primary)} onClick={() => setDraft(newPerson())} disabled={draft !== null}>
          + 인력 추가
        </button>
      </div>

      {persons.length === 0 && !draft ? (
        <p className="rounded-md border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          등록된 인력 없음 · '인력 추가' 또는 상단의 '예시 데이터 불러오기'로 시작
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-2">이름</th>
                <th className="px-3 py-2">직급</th>
                <th className="px-3 py-2">재직 기간</th>
                <th className="px-3 py-2">구분</th>
                <th className="px-3 py-2">급여 이력</th>
                <th className="px-3 py-2">최근 급여 (연간 총액)</th>
                <th className="px-3 py-2">휴직</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {persons.map((p) => {
                const history = sortedHistory(p.salaryHistory);
                const latest = history.at(-1);
                return (
                  <tr
                    key={p.id}
                    id={`person-row-${p.id}`}
                    className={cx('border-t border-slate-100 align-top', draft?.id === p.id && 'bg-blue-50', focusedId === p.id && focusRing)}
                  >
                    <td className="px-3 py-2 font-medium">{p.name}</td>
                    <td className="px-3 py-2">{p.position}</td>
                    <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                      {p.hireDate} ~ {p.resignDate ?? <span className="text-slate-500">재직 중</span>}
                      {p.resignDate && <div className="text-xs text-amber-700">퇴사 (퇴사월까지 계상)</div>}
                    </td>
                    <td className="px-3 py-2">{HIRE_TYPE_LABEL[p.hireType]}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {history.length === 0 ? (
                        <span className="text-red-700">없음</span>
                      ) : (
                        history.map((r) => <div key={r.effectiveFrom}>{r.effectiveFrom}~</div>)
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {latest ? (
                        <span className="tabular-nums">
                          {latest.effectiveFrom}~ <MaskedAmount value={annualTotal(latest.components)} />
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2 tabular-nums">
                      {p.leaves.length === 0
                        ? '—'
                        : p.leaves.map((l, i) => (
                            <div key={i}>
                              {l.type} {l.start}~{l.end}
                            </div>
                          ))}
                    </td>
                    <td className="space-x-2 px-3 py-2 text-right whitespace-nowrap">
                      <button className={btn.link} onClick={() => setDraft(structuredClone(p))} disabled={draft !== null}>
                        수정
                      </button>
                      <button className="text-sm text-red-700 hover:underline" onClick={() => remove(p)}>
                        삭제
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {draft && (
        <PersonForm
          key={draft.id}
          initial={draft}
          isNew={!persons.some((p) => p.id === draft.id)}
          onCancel={() => setDraft(null)}
          onSave={(p) => {
            upsertPerson(p);
            setDraft(null);
          }}
        />
      )}
    </div>
  );
}

function PersonForm(props: { initial: Person; isNew: boolean; onSave: (p: Person) => void; onCancel: () => void }) {
  const [p, setP] = useState<Person>(props.initial);
  const [showAmounts, setShowAmounts] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const setRecord = (i: number, r: SalaryRecord) =>
    setP({ ...p, salaryHistory: p.salaryHistory.map((x, j) => (j === i ? r : x)) });
  const setLeave = (i: number, l: Leave) => setP({ ...p, leaves: p.leaves.map((x, j) => (j === i ? l : x)) });

  const addRecord = () => {
    const latest = sortedHistory(p.salaryHistory)
      .filter((r) => isYearMonth(r.effectiveFrom))
      .at(-1);
    const hireYm = isYearMonth(dateToYm(p.hireDate)) ? dateToYm(p.hireDate) : thisMonth();
    const effectiveFrom = latest ? indexToYm(ymToIndex(latest.effectiveFrom) + 1) : hireYm;
    const components = latest ? structuredClone(latest.components) : emptySalary();
    setP({ ...p, salaryHistory: [...p.salaryHistory, { effectiveFrom, components }] });
  };

  const addLeave = () => {
    const m = thisMonth();
    setP({ ...p, leaves: [...p.leaves, { start: m, end: m, type: '육아휴직' }] });
  };

  const save = () => {
    const errs: string[] = [];
    if (p.name.trim() === '') errs.push('이름: 입력 필요');
    if (p.salaryHistory.length === 0) errs.push('급여 이력: 1건 이상 필요 (없으면 모든 배정이 급여 미입력 오류)');
    const { resignDate, ...rest } = p;
    const candidate: Person = {
      ...rest,
      name: p.name.trim(),
      position: p.position.trim(),
      ...(resignDate ? { resignDate } : {}),
      salaryHistory: sortedHistory(p.salaryHistory),
    };
    const result = personSchema.safeParse(candidate);
    if (!result.success) errs.push(...zodMessages(result.error, FIELD_LABELS));
    if (errs.length > 0) return setErrors(errs);
    props.onSave(result.data!);
  };

  // 적용 기간 안내용: 정렬된 순서에서 다음 시작월
  const sorted = sortedHistory(p.salaryHistory);
  const untilLabel = (r: SalaryRecord) => {
    const next = sorted[sorted.indexOf(r) + 1];
    return next && isYearMonth(next.effectiveFrom) ? `~ ${indexToYm(ymToIndex(next.effectiveFrom) - 1)}` : '~ 계속';
  };

  return (
    <section id="person-form" className="space-y-5 rounded-md border border-blue-200 bg-white p-4">
      <h3 className="font-semibold">{props.isNew ? '인력 추가' : '인력 수정'}</h3>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Field label="이름">
          <input className={inputCls} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
        </Field>
        <Field label="직급">
          <input className={inputCls} value={p.position} onChange={(e) => setP({ ...p, position: e.target.value })} />
        </Field>
        <Field label="입사일">
          <input type="date" className={inputCls} value={p.hireDate} onChange={(e) => setP({ ...p, hireDate: e.target.value })} />
        </Field>
        <Field label="퇴사일 (선택)" hint="퇴사월까지 계상, 다음 달부터 배정은 오류">
          <input
            type="date"
            className={inputCls}
            value={p.resignDate ?? ''}
            onChange={(e) => setP({ ...p, resignDate: e.target.value || undefined })}
          />
        </Field>
        <Field label="구분" hint="참여 배정의 재원 기본값 결정">
          <select
            className={inputCls}
            value={p.hireType}
            onChange={(e) => setP({ ...p, hireType: e.target.value as Person['hireType'] })}
          >
            <option value="existing">{HIRE_TYPE_LABEL.existing}</option>
            <option value="new">{HIRE_TYPE_LABEL.new}</option>
          </select>
        </Field>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-medium">급여 이력 (연간 금액, 원)</h4>
          <div className="space-x-2">
            <button type="button" className={cx(btn.base, btn.secondary)} onClick={() => setShowAmounts((v) => !v)}>
              {showAmounts ? '금액 숨기기' : '금액 표시'}
            </button>
            <button type="button" className={cx(btn.base, btn.secondary)} onClick={addRecord}>
              + 급여 변경 추가
            </button>
          </div>
        </div>
        <ul className="list-disc pl-5 text-xs text-slate-500">
          <li>각 월에는 그 월 이전(같은 달 포함)에 시작된 가장 최근 급여 적용</li>
          <li>연봉 인상·변경 시 '급여 변경 추가' → 적용 시작월과 새 연간 금액 입력</li>
          <li>첫 적용 시작월 이전 달의 배정은 '급여 미입력' 오류</li>
        </ul>
        {p.salaryHistory.length === 0 && <p className="text-sm text-red-700">급여 이력 없음</p>}
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead className="text-left text-slate-600">
              <tr>
                <th className="px-2 py-1">적용 시작월</th>
                <th className="px-2 py-1">기본급</th>
                {OPTIONAL_ITEMS.map((k) => (
                  <th key={k} className="px-2 py-1">
                    {FIELD_LABELS[k]}
                  </th>
                ))}
                <th className="px-2 py-1">연간 총액</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {p.salaryHistory.map((r, i) => {
                const s = r.components;
                const setS = (c: SalaryComponents) => setRecord(i, { ...r, components: c });
                return (
                  <tr key={i} className="border-t border-slate-100 align-top">
                    <td className="px-2 py-2">
                      <input
                        type="month"
                        aria-label="적용 시작월"
                        className={cx(inputCls, 'w-36')}
                        value={r.effectiveFrom}
                        onChange={(e) => setRecord(i, { ...r, effectiveFrom: e.target.value })}
                      />
                      <div className="mt-1 text-xs text-slate-500 tabular-nums">{untilLabel(r)}</div>
                    </td>
                    <td className="px-2 py-2">
                      <MoneyInput
                        ariaLabel={`${r.effectiveFrom} 기본급`}
                        value={s.baseSalary}
                        masked={!showAmounts}
                        onReveal={() => setShowAmounts(true)}
                        onChange={(v) => setS({ ...s, baseSalary: v })}
                      />
                    </td>
                    {OPTIONAL_ITEMS.map((k) => (
                      <td key={k} className="px-2 py-2">
                        <MoneyInput
                          ariaLabel={`${r.effectiveFrom} ${FIELD_LABELS[k]}`}
                          value={s[k]}
                          masked={!showAmounts}
                          onReveal={() => setShowAmounts(true)}
                          onChange={(v) => setS({ ...s, [k]: v })}
                        />
                        <label className="mt-1 flex items-center gap-1 text-xs text-slate-600">
                          <input
                            type="checkbox"
                            checked={s.include[k]}
                            onChange={(e) => setS({ ...s, include: { ...s.include, [k]: e.target.checked } })}
                          />
                          단가 포함
                        </label>
                      </td>
                    ))}
                    <td className="px-2 py-2 pt-3 tabular-nums">
                      {showAmounts ? `${annualTotal(s).toLocaleString('ko-KR')}원` : '●●●'}
                      <div className="text-xs text-slate-500">
                        월 {showAmounts ? `${Math.floor(annualTotal(s) / 12).toLocaleString('ko-KR')}원` : '●●●'}
                      </div>
                    </td>
                    <td className="px-2 py-2 pt-3">
                      <button
                        type="button"
                        className="text-sm text-red-700 hover:underline"
                        onClick={() => setP({ ...p, salaryHistory: p.salaryHistory.filter((_, j) => j !== i) })}
                      >
                        삭제
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500">
          연간 총액 = 기본급 + '단가 포함' 체크 항목 · 월 기준단가 = 연간 총액 ÷ 12 (표시는 원 미만 절사, 계산은 정확값)
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="font-medium">휴직 기간</h4>
          <button type="button" className={cx(btn.base, btn.secondary)} onClick={addLeave}>
            + 휴직 추가
          </button>
        </div>
        <p className="text-xs text-slate-500">휴직 기간과 겹치는 배정 월은 오류 · 계상 제외 (월 단위)</p>
        {p.leaves.length === 0 ? (
          <p className="text-sm text-slate-500">휴직 없음</p>
        ) : (
          <table className="text-sm">
            <thead className="text-left text-slate-600">
              <tr>
                <th className="px-2 py-1">유형</th>
                <th className="px-2 py-1">시작월</th>
                <th className="px-2 py-1">종료월</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {p.leaves.map((l, i) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className="px-2 py-2">
                    <select
                      aria-label="휴직 유형"
                      className={inputCls}
                      value={l.type}
                      onChange={(e) => setLeave(i, { ...l, type: e.target.value as LeaveType })}
                    >
                      {LEAVE_TYPES.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="month"
                      aria-label="휴직 시작월"
                      className={inputCls}
                      value={l.start}
                      onChange={(e) => setLeave(i, { ...l, start: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="month"
                      aria-label="휴직 종료월"
                      className={inputCls}
                      value={l.end}
                      onChange={(e) => setLeave(i, { ...l, end: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <button
                      type="button"
                      className="text-sm text-red-700 hover:underline"
                      onClick={() => setP({ ...p, leaves: p.leaves.filter((_, j) => j !== i) })}
                    >
                      삭제
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ErrorList errors={errors} />
      <div className="flex gap-2">
        <button className={cx(btn.base, btn.primary)} onClick={save}>
          저장
        </button>
        <button className={cx(btn.base, btn.secondary)} onClick={props.onCancel}>
          취소
        </button>
      </div>
    </section>
  );
}
