import { useEffect, useState, type ReactNode } from 'react';
import { DATE_HINT, MONTH_HINT, readDate, readMonth } from '../../domain/dateInput';
import { cx, fmtNum, inputCls } from '../util';
import { SecretInput } from './Secret';

export function Field({ label, children, hint, className }: { label: ReactNode; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={cx('flex flex-col gap-0.5', className)}>
      <span className="text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

const parseDigits = (s: string) => s.replace(/[^\d]/g, '');

/** 급여 금액 입력 (원, 쉼표 표시). 빈칸 = undefined. 기본은 가림 (D60) */
export function SalaryInput(props: { value: number | undefined; onChange: (v: number | undefined) => void; ariaLabel: string; placeholder?: string; className?: string }) {
  return (
    <SecretInput
      ariaLabel={props.ariaLabel}
      placeholder={props.placeholder}
      className={props.className}
      value={props.value === undefined ? '' : fmtNum(props.value)}
      onChange={(text) => {
        const d = parseDigits(text);
        props.onChange(d === '' ? undefined : Math.min(Number(d), Number.MAX_SAFE_INTEGER));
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
      className={cx(inputCls, 'text-right tabular-nums', props.className ?? 'w-32')}
      value={props.value === undefined ? '' : fmtNum(props.value)}
      onChange={(e) => {
        const d = parseDigits(e.target.value);
        props.onChange(d === '' ? undefined : Math.min(Number(d), Number.MAX_SAFE_INTEGER));
      }}
    />
  );
}

/** 참여율(%) 입력: 빈칸 = undefined, 소수 둘째 자리까지, max(기본 100)에서 자름 */
export function PercentInput(props: { value: number | undefined; onChange: (v: number | undefined) => void; ariaLabel: string; placeholder?: string; max?: number; className?: string; invalid?: boolean }) {
  const [text, setText] = useState(props.value === undefined ? '' : String(props.value));
  // 입력 중인 글자(예: '20.')는 값과 맞으면 그대로, 다른 가상 과제를 열어 값이 바뀌면 그 값으로
  const inSync = text === '' ? props.value === undefined : Number(text) === props.value;
  const shown = inSync ? text : props.value === undefined ? '' : String(props.value);
  return (
    <input
      inputMode="decimal"
      aria-label={props.ariaLabel}
      placeholder={props.placeholder}
      aria-invalid={props.invalid || undefined}
      className={cx(inputCls, props.className ?? 'w-20', 'text-right tabular-nums', props.invalid && 'border-red-500!')}
      value={shown}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.]/g, '');
        setText(t);
        if (t === '') return props.onChange(undefined);
        const n = Math.floor(Math.round(Number(t) * 1e6) / 1e4) / 100;
        if (Number.isFinite(n)) props.onChange(Math.min(props.max ?? 100, Math.max(0, n)));
      }}
    />
  );
}

interface DateFieldProps {
  value: string;
  onChange: (v: string) => void;
  ariaLabel?: string;
  className?: string;
  placeholder?: string;
}

/**
 * 날짜·연월 텍스트 입력 (브라우저 달력 없음). 20250401 · 2025.04.01 등도 받아서(domain/dateInput.ts)
 * 칸을 벗어나거나 Enter를 누르면 YYYY-MM-DD(또는 YYYY-MM)로 바꾼다. 읽을 수 없으면 칸 아래에 안내.
 */
function DateField(props: DateFieldProps & { monthOnly: boolean; width: string }) {
  const [focused, setFocused] = useState(false);
  const r = props.value === '' ? undefined : (props.monthOnly ? readMonth : readDate)(props.value);
  const bad = !focused && r !== undefined && !r.ok; // 쓰는 중에는 알리지 않음
  const commit = () => {
    if (r?.ok && r.value !== props.value) props.onChange(r.value);
  };
  return (
    <span className={cx('inline-flex flex-col', props.className)}>
      <input
        aria-label={props.ariaLabel}
        aria-invalid={bad || undefined}
        placeholder={props.placeholder ?? (props.monthOnly ? 'YYYY-MM' : 'YYYY-MM(-DD)')}
        maxLength={14}
        className={cx(inputCls, props.className ? 'w-full' : props.width, 'tabular-nums', bad && 'border-red-500')}
        value={props.value}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        onChange={(e) => props.onChange(e.target.value.trim())}
      />
      {bad && (
        <span role="alert" className="max-w-40 text-xs text-red-700">
          {props.monthOnly ? MONTH_HINT : DATE_HINT}
        </span>
      )}
    </span>
  );
}

/** 연월 입력. allowDate면 과제·배정 기간처럼 YYYY-MM 또는 YYYY-MM-DD (D37) */
export function YmInput({ allowDate, ...props }: DateFieldProps & { allowDate?: boolean }) {
  return <DateField {...props} monthOnly={!allowDate} width={allowDate ? 'w-28' : 'w-20'} />;
}

/** 입사·퇴사일 텍스트 입력: YYYY-MM 또는 YYYY-MM-DD */
export function DateTextInput(props: DateFieldProps) {
  return <DateField {...props} monthOnly={false} width="w-28" />;
}

/** 저장 전 점검: 빈칸이 아닌데 읽을 수 없거나 없는 날짜인 항목의 오류 문구 (저장을 막음) */
export function unreadableDates(fields: readonly (readonly [label: string, value: string | undefined])[]): string[] {
  return fields.filter(([, v]) => v !== undefined && v !== '' && !readDate(v).ok).map(([label]) => `${label}: ${DATE_HINT}`);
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
