/** 상단 '+ 연구원' 창 */
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../store';
import { createQuickPerson } from '../calculator/model';
import { navStore, useNav } from '../nav';
import { cx, inputCls, newId } from '../util';

/** 상단 '연구원 추가': 이름 + 기본급(연)만으로 추가 (입사일 기본값·4대보험·퇴직급여충당금 추정) */
export function AddPersonDialog() {
  const open = useNav((s) => s.addPersonOpen);
  const dataset = useApp((s) => s.dataset);
  const upsertPerson = useApp((s) => s.upsertPerson);
  const [name, setName] = useState('');
  const [position, setPosition] = useState('');
  const [base, setBase] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const baseValue = Number(base || 0);
  const ok = name.trim() !== '' && baseValue > 0;

  useEffect(() => {
    if (open) nameRef.current?.focus();
  }, [open]);
  if (!open) return null;

  const close = () => {
    setName('');
    setPosition('');
    setBase('');
    navStore.getState().setAddPerson(false);
  };
  const add = () => {
    if (!ok) return;
    const p = createQuickPerson(newId('person'), { name, position, baseSalary: baseValue }, dataset);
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
        </div>
        <ul className="list-disc pl-4 text-xs text-slate-500">
          <li>입사일: 가장 이른 과제 시작월 1일 (확인 필요 표시)</li>
          <li>4대보험 기관부담분·퇴직급여충당금: 추정값 (카드의 '인력 상세'에서 확인)</li>
        </ul>
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded-full px-4 py-1.5 text-sm text-slate-600 hover:bg-sage-100" onClick={close}>
            취소
          </button>
          <button type="submit" disabled={!ok} className="rounded-full bg-brand-700 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
            추가
          </button>
        </div>
      </form>
    </div>
  );
}
