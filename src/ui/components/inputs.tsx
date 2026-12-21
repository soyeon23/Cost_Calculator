import { useState, type ReactNode } from 'react';
import { cx, fmtNum, inputCls } from '../util';

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

const MASK = '●●●';
const parseDigits = (s: string) => s.replace(/[^\d]/g, '');

/** 원 단위 금액 입력 (쉼표 표시). masked면 ●●● 버튼으로 표시하고 클릭 시 onReveal */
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
        title="클릭하여 금액 표시"
        aria-label={`${props.ariaLabel ?? '금액'} 표시`}
        className={cx(inputCls, 'w-36 text-left tracking-widest text-slate-500', props.className)}
      >
        {MASK}
      </button>
    );
  }
  return (
    <input
      inputMode="numeric"
      aria-label={props.ariaLabel}
      className={cx(inputCls, 'w-36 text-right tabular-nums', props.className)}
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
}) {
  return (
    <input
      inputMode="numeric"
      aria-label={props.ariaLabel}
      placeholder={props.placeholder ?? '미입력'}
      className={cx(inputCls, 'w-40 text-right tabular-nums')}
      value={props.value === undefined ? '' : fmtNum(props.value)}
      onChange={(e) => {
        const d = parseDigits(e.target.value);
        props.onChange(d === '' ? undefined : Math.min(Number(d), Number.MAX_SAFE_INTEGER));
      }}
    />
  );
}

/** 표시 전용 금액. 기본 ●●●, 클릭하면 표시/숨김 전환 */
export function MaskedAmount({ value, suffix = '원' }: { value: number; suffix?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setShown((s) => !s)}
      title={shown ? '클릭하여 숨기기' : '클릭하여 표시'}
      className="rounded px-1 tabular-nums hover:bg-slate-100"
    >
      {shown ? `${fmtNum(value)}${suffix}` : <span className="tracking-widest text-slate-500">{MASK}</span>}
    </button>
  );
}

export function ErrorList({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul className="list-disc space-y-0.5 rounded-md border border-red-200 bg-red-50 py-2 pr-3 pl-6 text-sm text-red-700">
      {errors.map((e, i) => (
        <li key={i}>{e}</li>
      ))}
    </ul>
  );
}
