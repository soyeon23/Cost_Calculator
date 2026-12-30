/**
 * 이유가 있는 이름표 (수정 묶음 2, D59): 마우스를 올리거나, 누르거나, 키보드 포커스가 오면 이유를 보이고 Esc로 닫는다.
 * 목록 상자가 넘치는 부분을 자르고 고정 머리줄이 위에 겹치므로, 설명은 문서 끝(body)에 화면 기준 위치(fixed)로 그린다.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../util';
import { FundWords } from './Fund';

/** 이름표 모양이 아닌 글자(잔여 칸, 열 제목)에 같은 설명을 붙일 때. label = 낭독 문구(없으면 글자 그대로) */
export function HintText({ hint, label, className, testId, skipTab, onClick, children }: { hint: string; label?: string; className?: string; testId?: string; /** 표 칸 안의 작은 아이콘: Tab·방향키 이동에서 뺌 (글자는 낭독됨) */ skipTab?: boolean; /** 누르면 할 일도 있을 때 (정렬하는 열 제목) */ onClick?: () => void; children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ left: number; top: number }>();
  const id = useId();
  const open = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - 336)), top: r.bottom + 4 });
  };
  const close = () => setAt(undefined);
  const shown = at !== undefined;
  /** 마우스·손가락으로 눌러서 온 포커스인지. 이때는 포커스가 남아 있어도 설명을 붙잡아 두지 않음 (D107) */
  const pressed = useRef(false);
  const byKeyboard = () => document.activeElement === ref.current && !pressed.current;
  useEffect(() => {
    if (!shown) return;
    // 스크롤: 키보드로 연 설명만 따라감 (Tab으로 옮길 때 화면이 스크롤되어도 이유가 사라지지 않게). 마우스로 연 것은 닫음
    const onScroll = () => (byKeyboard() ? open() : close());
    // 손가락으로 연 설명은 벗어나는 동작이 없으므로 다른 곳을 누르면 닫음
    const onDown = (e: Event) => !ref.current?.contains(e.target as Node) && close();
    window.addEventListener('scroll', onScroll, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [shown]);
  return (
    <>
      <button
        ref={ref}
        type="button"
        data-testid={testId}
        {...(skipTab ? { tabIndex: -1, 'data-skip-cell': true } : {})}
        aria-label={label}
        aria-describedby={at ? id : undefined}
        className={cx('cursor-help', className)}
        onMouseEnter={open}
        onMouseDown={() => (pressed.current = true)}
        onMouseLeave={() => !byKeyboard() && close()}
        onFocus={() => !pressed.current && open()}
        onBlur={() => {
          // 다른 창에 다녀오면 브라우저가 포커스를 되돌려 줌: 그때 설명이 다시 열리지 않게 누른 표시를 남김
          if (document.hasFocus()) pressed.current = false;
          close();
        }}
        // 이름표는 펼치는 줄 안에 있으므로 누름이 줄까지 가지 않게
        onClick={(e) => {
          e.stopPropagation();
          open();
          onClick?.();
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !shown) return;
          e.stopPropagation(); // 설명만 닫고 뒤의 창은 그대로
          close();
        }}
      >
        {children}
      </button>
      {at &&
        createPortal(
          <span
            id={id}
            role="tooltip"
            className="pointer-events-none fixed z-[60] max-w-80 rounded-lg border border-sage-300 bg-white px-2.5 py-1.5 text-left text-[13px] font-normal whitespace-pre-line text-slate-700 shadow-md"
            style={at}
          >
            <FundWords text={hint} />
          </span>,
          document.body,
        )}
    </>
  );
}

/** 긴 설명을 접어 두는 (?) (D82) */
export const InfoTip = ({ hint, label }: { hint: string; label: string }) => (
  <HintText hint={hint} label={label} className="inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border border-slate-400 text-xs leading-none text-slate-600 hover:bg-sage-100">
    ?
  </HintText>
);

export const HintTag = ({ text, hint, tone = 'normal', testId }: { text: string; hint: string; tone?: 'normal' | 'warning' | 'error'; testId?: string }) => (
  <HintText
    hint={hint}
    testId={testId}
    className={cx('shrink-0 rounded-full px-1.5 text-[13px] whitespace-nowrap', tone === 'error' ? 'bg-red-50 text-red-800' : tone === 'warning' ? 'bg-orange-50 text-orange-800' :'bg-slate-100 text-slate-600')}
  >
    {text}
  </HintText>
);
