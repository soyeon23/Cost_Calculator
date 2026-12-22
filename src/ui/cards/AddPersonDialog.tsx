/** 상단 '+ 연구원' 창 */
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../store';
import { createQuickPerson, quickPersonDateErrors } from '../calculator/model';
import { DateTextInput } from '../components/inputs';
import { navStore, useNav } from '../nav';
import { cx, inputCls, newId } from '../util';

/** 상단 '연구원 추가' (C12): 이름 · 직급 · 기본급(연) · 입사일(필수) · 퇴사일(선택). 4대보험·퇴직급여충당금은 추정 */
export function AddPersonDialog() {
  const open = useNav((s) => s.addPersonOpen);
  const dataset = useApp((s) => s.dataset);
  const upsertPerson = useApp((s) => s.upsertPerson);
  const [name, setName] = useState('');
  const [position, setPosition] = useState('');
  const [base, setBase] = useState('');
  const [hireDate, setHireDate] = useState('');
  const [resignDate, setResignDate] = useState('');
  const [tried, setTried] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const baseValue = Number(base || 0);
  const dateErrors = quickPersonDateErrors(hireDate, resignDate);
  const ok = name.trim() !== '' && baseValue > 0 && dateErrors.length === 0;

  useEffect(() => {
    if (open) nameRef.current?.focus();
  }, [open]);
  if (!open) return null;

  const close = () => {
    setName('');
    setPosition('');
    setBase('');
    setHireDate('');
    setResignDate('');
    setTried(false);
    navStore.getState().setAddPerson(false);
  };
  const add = () => {
    setTried(true);
    if (!ok) return;
    const p = createQuickPerson(newId('person'), { name, position, baseSalary: baseValue, hireDate, resignDate }, dataset);
    upsertPerson(p);
    close();
    navStore.getState().focus({ kind: 'row', personId: p.id });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 pt-24" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form
        role="dialog"
        aria-label="연구원 추가"
        className="w-[26rem] space-y-3 rounded-2xl bg-white p-5 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
        onKeyDown={(e) => e.key === 'Escape' && close()}
      >
        <h2 className="text-lg font-bold">연구원 추가</h2>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-0.5 text-xs text-slate-600">
            이름
            <input ref={nameRef} aria-label="새 연구원 이름" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="flex flex-col gap-0.5 text-xs text-slate-600">
            직급 (선택)
            <input aria-label="새 연구원 직급" className={inputCls} value={position} onChange={(e) => setPosition(e.target.value)} />
          </label>
          <label className="col-span-2 flex flex-col gap-0.5 text-xs text-slate-600">
            기본급(연, 원)
            <input
              aria-label="새 연구원 기본급(연)"
              inputMode="numeric"
              className={cx(inputCls, 'num text-right')}
              value={base === '' ? '' : baseValue.toLocaleString('ko-KR')}
              onChange={(e) => setBase(e.target.value.replace(/[^\d]/g, ''))}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-xs text-slate-600">
            입사일
            <DateTextInput ariaLabel="새 연구원 입사일" value={hireDate} onChange={setHireDate} className="w-full" />
          </label>
          <label className="flex flex-col gap-0.5 text-xs text-slate-600">
            퇴사일 (선택)
            <DateTextInput ariaLabel="새 연구원 퇴사일" value={resignDate} onChange={setResignDate} className="w-full" />
          </label>
        </div>
        {tried && dateErrors.length > 0 && (
          <ul className="text-xs text-red-700" data-testid="add-person-errors">
            {dateErrors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        <ul className="list-disc pl-4 text-xs text-slate-500">
          <li>입사일·퇴사일: YYYY-MM이면 입사 1일 · 퇴사 말일</li>
          <li>4대보험·퇴직급여충당금은 추정값으로 넣어요. 실제 금액은 인력 상세에서 고칠 수 있어요</li>
        </ul>
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded-full px-4 py-1.5 text-sm text-slate-600 hover:bg-sage-100" onClick={close}>
            취소
          </button>
          <button type="submit" disabled={name.trim() === '' || baseValue <= 0} className="rounded-full bg-brand-700 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
            추가
          </button>
        </div>
      </form>
    </div>
  );
}
