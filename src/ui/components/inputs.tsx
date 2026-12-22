import { useEffect, useState, type ReactNode } from 'react';
import { isYearMonth, isYmOrDate } from '../../domain/yearMonth';
import { cx, fmtNum, inputCls } from '../util';

export function Field({ label, children, hint, className }: { label: ReactNode; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={cx('flex flex-col gap-0.5', className)}>
      <span className="text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export const MASK = '●●●';
const parseDigits = (s: string) => s.replace(/[^\d]/g, '');

/** 원 단위 금액 입력 (쉼표 표시). masked면 ●●● 버튼, 누르면 onReveal */
export function MoneyInput(props: {
  value: number;
  onChange: (v: number) => void;
  masked?: boolean;
  onReveal?: () => void;
  ariaLabel?: string;
  className?: string;
}) {
  if (props.masked) {
    return (
      <button
        type="button"
        onClick={props.onReveal}
        title="눌러서 금액 표시"
        aria-label={`${props.ariaLabel ?? '금액'} 표시`}
        className={cx(inputCls, 'w-28 text-left tracking-widest text-slate-500', props.className)}
      >
        {MASK}
      </button>
    );
  }
  return (
    <input
      inputMode="numeric"
      aria-label={props.ariaLabel}
      className={cx(inputCls, 'w-28 text-right tabular-nums', props.className)}
      value={fmtNum(props.value)}
      onChange={(e) => {
        const d = parseDigits(e.target.value);
        props.onChange(d === '' ? 0 : Math.min(Number(d), Number.MAX_SAFE_INTEGER));
      }}
    />
  );
}

/** 비워 둘 수 있는 금액 입력 (빈칸 = undefined) */
export function OptionalMoneyInput(props: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <input
      inputMode="numeric"
      aria-label={props.ariaLabel}
      placeholder={props.placeholder ?? '미입력'}
      className={cx(inputCls, 'w-32 text-right tabular-nums', props.className)}
      value={props.value === undefined ? '' : fmtNum(props.value)}
      onChange={(e) => {
        const d = parseDigits(e.target.value);
        props.onChange(d === '' ? undefined : Math.min(Number(d), Number.MAX_SAFE_INTEGER));
      }}
    />
  );
}

/** YYYY-MM 텍스트 입력 (브라우저 달력 없음). 형식이 틀리면 빨간 테두리 */
export function YmInput(props: { value: string; onChange: (v: string) => void; ariaLabel?: string; className?: string; allowDate?: boolean }) {
  // allowDate: 과제·배정 기간은 YYYY-MM 또는 YYYY-MM-DD (D37)
  const bad = props.value !== '' && !(props.allowDate ? isYmOrDate(props.value) : isYearMonth(props.value));
  return (
    <input
      aria-label={props.ariaLabel}
      placeholder={props.allowDate ? 'YYYY-MM(-DD)' : 'YYYY-MM'}
      maxLength={props.allowDate ? 10 : 7}
      inputMode="numeric"
      title={bad ? (props.allowDate ? 'YYYY-MM 또는 YYYY-MM-DD 형식 (예: 2027-03, 2027-03-16)' : 'YYYY-MM 형식 (예: 2027-03)') : undefined}
      className={cx(inputCls, props.allowDate ? 'w-28' : 'w-20', 'tabular-nums', bad && 'border-red-500', props.className)}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value.trim())}
    />
  );
}

/** 입사·퇴사일 텍스트 입력: YYYY-MM 또는 YYYY-MM-DD */
export function DateTextInput(props: {
  value: string;
  onChange: (v: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
}) {
  const bad = props.value !== '' && !/^\d{4}-\d{2}(-\d{2})?$/.test(props.value);
  return (
    <input
      aria-label={props.ariaLabel}
      placeholder={props.placeholder ?? 'YYYY-MM(-DD)'}
      maxLength={10}
      title="YYYY-MM 또는 YYYY-MM-DD"
      className={cx(inputCls, 'w-28 tabular-nums', bad && 'border-red-500', props.className)}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value.trim())}
    />
  );
}

/** 표시 전용 금액. 기본 ●●●, 누르면 표시/숨김 전환 */
export function MaskedAmount({ value, suffix = '원' }: { value: number; suffix?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setShown((s) => !s)}
      title={shown ? '눌러서 숨기기' : '눌러서 표시'}
      className="rounded px-1 tabular-nums hover:bg-slate-100"
    >
      {shown ? `${fmtNum(value)}${suffix}` : <span className="tracking-widest text-slate-500">{MASK}</span>}
    </button>
  );
}

export function ErrorList({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul role="alert" className="list-disc space-y-0.5 rounded border border-red-200 bg-red-50 py-1.5 pr-2 pl-5 text-xs text-red-700">
      {errors.map((e, i) => (
        <li key={i}>{e}</li>
      ))}
    </ul>
  );
}

/** 추정값 표시: '추정' 글자 + 확인 버튼(누르면 추정 표시 해제) */
export function EstimateBadge({ title, onConfirm }: { title: string; onConfirm?: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      <span title={title} className="rounded border border-orange-300 bg-orange-50 px-1 text-orange-800">
        추정
      </span>
      {onConfirm && (
        <button type="button" className="text-brand-600 hover:underline" onClick={onConfirm} title="값이 맞으면 추정 표시 해제">
          확인
        </button>
      )}
    </span>
  );
}

/** 바깥을 누르거나 Esc를 누르면 닫힘 */
export function useDismiss(open: boolean, onClose: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, ref]);
}
