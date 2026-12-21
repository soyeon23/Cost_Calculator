import { useState } from 'react';
import type { Person, SalaryComponents } from '../../domain/types';
import { personSchema } from '../../domain/schema';
import { annualTotal } from '../../engine/cost';
import { useApp } from '../../store';
import { ErrorList, Field, MaskedAmount, MoneyInput } from '../components/inputs';
import { btn, cx, inputCls, newId } from '../util';
import { zodMessages } from '../zodMessages';

const FIELD_LABELS: Record<string, string> = {
  name: '이름',
  position: '직급',
  hireDate: '입사일',
  hireType: '구분',
  salaryByYear: '급여',
  baseSalary: '기본급',
  allowances: '수당',
  bonus: '상여',
  insuranceEmployer: '4대보험 기관부담',
  severanceReserve: '퇴직급여충당금',
};

const HIRE_TYPE_LABEL = { existing: '기존 인력 (현물)', new: '신규 채용 (현금)' } as const;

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
    salaryByYear: { [new Date().getFullYear()]: emptySalary() },
  };
}

const salaryYears = (p: Person) =>
  Object.keys(p.salaryByYear)
    .map(Number)
    .sort((a, b) => a - b);

export function PersonsPage() {
  const persons = useApp((s) => s.dataset.persons);
  const assignments = useApp((s) => s.dataset.assignments);
  const upsertPerson = useApp((s) => s.upsertPerson);
  const deletePerson = useApp((s) => s.deletePerson);
  const [draft, setDraft] = useState<Person | null>(null);

  const remove = (p: Person) => {
    const n = assignments.filter((a) => a.personId === p.id).length;
    const extra = n > 0 ? `\n이 인력의 참여 배정 ${n}건도 함께 삭제됩니다.` : '';
    if (window.confirm(`'${p.name || '이름 없음'}' 인력을 삭제할까요?${extra}`)) {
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
                <th className="px-3 py-2">입사일</th>
                <th className="px-3 py-2">구분</th>
                <th className="px-3 py-2">급여 입력 연도</th>
                <th className="px-3 py-2">연간 총액 (최근 연도)</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {persons.map((p) => {
                const years = salaryYears(p);
                const last = years.at(-1);
                const lastSalary = last === undefined ? undefined : p.salaryByYear[last];
                return (
                  <tr key={p.id} className={cx('border-t border-slate-100', draft?.id === p.id && 'bg-blue-50')}>
                    <td className="px-3 py-2 font-medium">{p.name}</td>
                    <td className="px-3 py-2">{p.position}</td>
                    <td className="px-3 py-2 tabular-nums">{p.hireDate}</td>
                    <td className="px-3 py-2">{HIRE_TYPE_LABEL[p.hireType]}</td>
                    <td className="px-3 py-2 tabular-nums">{years.length ? years.join(', ') : '없음'}</td>
                    <td className="px-3 py-2">
                      {lastSalary ? (
                        <span className="tabular-nums">
                          {last}년 <MaskedAmount value={annualTotal(lastSalary)} />
                        </span>
                      ) : (
                        '—'
                      )}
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
  const years = salaryYears(p);

  const setSalary = (year: number, s: SalaryComponents) => setP({ ...p, salaryByYear: { ...p.salaryByYear, [year]: s } });

  const addYear = () => {
    const last = years.at(-1);
    const year = last === undefined ? new Date().getFullYear() : last + 1;
    const copy = last === undefined ? emptySalary() : structuredClone(p.salaryByYear[last]!);
    setSalary(year, copy);
  };

  const removeYear = (year: number) => {
    const next = { ...p.salaryByYear };
    delete next[year];
    setP({ ...p, salaryByYear: next });
  };

  const save = () => {
    const errs: string[] = [];
    if (p.name.trim() === '') errs.push('이름: 입력 필요');
    const result = personSchema.safeParse({ ...p, name: p.name.trim(), position: p.position.trim() });
    if (!result.success) errs.push(...zodMessages(result.error, FIELD_LABELS));
    if (errs.length > 0) return setErrors(errs);
    props.onSave(result.data!);
  };

  return (
    <section className="space-y-4 rounded-md border border-blue-200 bg-white p-4">
      <h3 className="font-semibold">{props.isNew ? '인력 추가' : '인력 수정'}</h3>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="이름">
          <input className={inputCls} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
        </Field>
        <Field label="직급">
          <input className={inputCls} value={p.position} onChange={(e) => setP({ ...p, position: e.target.value })} />
        </Field>
        <Field label="입사일">
          <input type="date" className={inputCls} value={p.hireDate} onChange={(e) => setP({ ...p, hireDate: e.target.value })} />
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
        <div className="flex items-center justify-between">
          <h4 className="font-medium">연도별 급여 (연간 금액, 원)</h4>
          <div className="space-x-2">
            <button type="button" className={cx(btn.base, btn.secondary)} onClick={() => setShowAmounts((v) => !v)}>
              {showAmounts ? '금액 숨기기' : '금액 표시'}
            </button>
            <button type="button" className={cx(btn.base, btn.secondary)} onClick={addYear}>
              + 연도 추가
            </button>
          </div>
        </div>
        {years.length === 0 && <p className="text-sm text-slate-500">급여 입력 연도 없음</p>}
        <div className="overflow-x-auto">
          <table className="text-sm">
            <thead className="text-left text-slate-600">
              <tr>
                <th className="px-2 py-1">연도</th>
                <th className="px-2 py-1">기본급</th>
                {(['allowances', 'bonus', 'insuranceEmployer', 'severanceReserve'] as const).map((k) => (
                  <th key={k} className="px-2 py-1">
                    {FIELD_LABELS[k]}
                  </th>
                ))}
                <th className="px-2 py-1">연간 총액</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {years.map((year) => {
                const s = p.salaryByYear[year]!;
                return (
                  <tr key={year} className="border-t border-slate-100 align-top">
                    <td className="px-2 py-2 font-medium tabular-nums">{year}</td>
                    <td className="px-2 py-2">
                      <MoneyInput
                        ariaLabel={`${year}년 기본급`}
                        value={s.baseSalary}
                        masked={!showAmounts}
                        onReveal={() => setShowAmounts(true)}
                        onChange={(v) => setSalary(year, { ...s, baseSalary: v })}
                      />
                    </td>
                    {(['allowances', 'bonus', 'insuranceEmployer', 'severanceReserve'] as const).map((k) => (
                      <td key={k} className="px-2 py-2">
                        <MoneyInput
                          ariaLabel={`${year}년 ${FIELD_LABELS[k]}`}
                          value={s[k]}
                          masked={!showAmounts}
                          onReveal={() => setShowAmounts(true)}
                          onChange={(v) => setSalary(year, { ...s, [k]: v })}
                        />
                        <label className="mt-1 flex items-center gap-1 text-xs text-slate-600">
                          <input
                            type="checkbox"
                            checked={s.include[k]}
                            onChange={(e) => setSalary(year, { ...s, include: { ...s.include, [k]: e.target.checked } })}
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
                      <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => removeYear(year)}>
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
