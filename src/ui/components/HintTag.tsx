/**
 * 이유가 있는 이름표 (수정 묶음 2, D59): 마우스를 올리거나, 누르거나, 키보드 포커스가 오면 이유를 보이고 Esc로 닫는다.
 * 목록 상자가 넘치는 부분을 자르므로(overflow-hidden) 설명은 화면 기준 위치(fixed)에 그린다.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../util';

export function HintTag({ text, hint, tone = 'normal', testId }: { text: string; hint: string; tone?: 'normal' | 'warning'; testId?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ left: number; top: number }>();
  const id = useId();
  const open = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - 336)), top: r.bottom + 4 });
  };
  const close = () => setAt(undefined);
  const shown = at !== undefined;
  // 스크롤하면 이름표를 따라감 (Tab으로 옮길 때 화면이 스크롤되어도 이유가 사라지지 않게)
  useEffect(() => {
    if (!shown) return;
    window.addEventListener('scroll', open, true);
    return () => window.removeEventListener('scroll', open, true);
  }, [shown]);
  return (
    <>
      <button
        ref={ref}
        type="button"
        data-testid={testId}
        aria-describedby={at ? id : undefined}
        className={cx(
          'shrink-0 cursor-help rounded-full px-1.5 text-[13px] whitespace-nowrap',
          tone === 'warning' ? 'bg-orange-50 text-orange-800' : 'bg-slate-100 text-slate-600',
        )}
        onMouseEnter={open}
        onMouseLeave={() => document.activeElement !== ref.current && close()}
        onFocus={open}
        onBlur={close}
        // 이름표는 펼치는 줄 안에 있으므로 누름이 줄까지 가지 않게
        onClick={(e) => {
          e.stopPropagation();
          open();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
      >
        {text}
      </button>
      {at && (
        <span
          id={id}
          role="tooltip"
          className="fixed z-50 max-w-80 rounded-lg border border-sage-300 bg-white px-2.5 py-1.5 text-left text-[13px] font-normal whitespace-normal text-slate-700 shadow-md"
          style={at}
        >
          {hint}
        </span>
      )}
    </>
  );
}
