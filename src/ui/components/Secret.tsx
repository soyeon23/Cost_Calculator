/**
 * 연봉 가리기 (수정 묶음 2, D60). 화면 표시용이며 엑셀·JSON·계산에는 영향 없음.
 * - 기본은 가림. 칸마다 눈 버튼으로 그 칸만, '연봉 모두 보기 / 가리기'로 한꺼번에 바꾼다.
 * - 보기 상태는 어디에도 저장하지 않는다: 새로고침하거나 화면·창을 다시 열면 가림.
 * - 가린 값은 화면 요소(글자·설명·입력값)에도 넣지 않는다.
 * - 참여율 현황은 칸별 눈 버튼 없이 연봉·사람별 금액 열을 통째로 숨긴다 (D82).
 */
import { createContext, useContext, useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useApp } from '../../store';
import { navStore, useNav } from '../nav';
import { btn, cx, inputCls } from '../util';

export const MASK = '●●●●●●';
/**
 * salary = 연봉, personAmount = 연봉을 되짚을 수 있는 사람별 금액(추가 가능 인건비·최대 인건비·이번 배정): 둘 다 늘 가림 대상 (D71)
 * amount = 급여 정산 화면의 금액: 설정 '인건비 금액도 가리기'를 켰을 때만
 */
export type SecretKind = 'salary' | 'personAmount' | 'amount';
const KIND_LABEL: Record<SecretKind, string> = { salary: '연봉', personAmount: '금액', amount: '금액' };

export const HIDE_NOTE = '가리기는 화면 표시용입니다. 내보낸 파일에는 연봉이 들어 있습니다(엑셀은 내보낼 때 뺄 수 있음)';

export const PERSON_AMOUNT_NOTE = '사람별 금액은 연봉과 함께 가림 · 합계는 늘 표시';

/** 설정 '인건비 금액도 가리기'가 켜졌는지. 금액이 든 마우스 설명을 뺄 때 */
export const useAmountsHidden = () => useApp((s) => s.settings.hideAmounts === true);

interface Reveal {
  hideable: boolean;
  shown: boolean;
  toggle: () => void;
}
/** SecretScope 안의 연봉·사람별 금액이 함께 쓰는 보기 상태 */
const ScopeContext = createContext<Reveal | undefined>(undefined);

/** 한 사람의 연봉과 금액을 묶음: 어느 눈 버튼을 눌러도 함께 보이고 가림 (신규 과제 검토의 사람별 줄, D87) */
export function SecretScope({ children }: { children: ReactNode }) {
  return <ScopeContext.Provider value={useOwnReveal('personAmount')}>{children}</ScopeContext.Provider>;
}

function useReveal(kind: SecretKind): Reveal {
  const scope = useContext(ScopeContext);
  const own = useOwnReveal(kind);
  return scope && kind !== 'amount' ? scope : own;
}

/** 칸 하나의 보기 상태. '모두 보기 / 가리기'를 누르면 칸별 선택은 사라진다 */
function useOwnReveal(kind: SecretKind): Reveal {
  const all = useNav((s) => s.showSecrets);
  const seq = useNav((s) => s.secretSeq);
  const hideAmounts = useAmountsHidden();
  const [own, setOwn] = useState<{ seq: number; shown: boolean }>();
  const hideable = kind !== 'amount' || hideAmounts;
  const shown = !hideable || (own?.seq === seq ? own.shown : all);
  const opened = hideable && shown && !all;
  useEffect(() => {
    if (!opened) return;
    navStore.getState().countSecret(1);
    return () => navStore.getState().countSecret(-1);
  }, [opened]);
  return { hideable, shown, toggle: () => setOwn({ seq, shown: !shown }) };
}

/** 모든 '모두 보기 / 가리기' 버튼이 함께 쓰는 상태. 하나라도 펼쳐져 있으면 누를 때 전부 가린다 (D85) */
function useRevealAll(): { shown: boolean; toggle: () => void } {
  const shown = useNav((s) => s.showSecrets || s.openSecrets > 0);
  return { shown, toggle: () => navStore.getState().setShowSecrets(!shown) };
}

const Eye = ({ shown, className }: { shown: boolean; className: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" />
    <circle cx="12" cy="12" r="2.8" />
    {!shown && <path d="M4 20 20 4" />}
  </svg>
);

function EyeButton(props: { shown: boolean; label: string; onClick: () => void; tabIndex?: number; className?: string }) {
  const text = `${props.label} ${props.shown ? '가리기' : '보기'}`;
  return (
    <button
      type="button"
      tabIndex={props.tabIndex}
      aria-label={text}
      title={props.shown ? '가리기' : '보기'}
      className={cx('inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-sage-100 hover:text-slate-700', props.className)}
      onClick={(e) => {
        e.stopPropagation(); // 펼치는 줄·고르는 줄 안에서도 눈 버튼만 동작
        e.preventDefault();
        props.onClick();
      }}
    >
      <Eye shown={props.shown} className="h-4 w-4" />
    </button>
  );
}

/** 표시만 하는 값. maskedText는 문장 가운데 숫자만 가릴 때 */
export function Secret(props: { text: string; label: string; kind?: SecretKind; maskedText?: string }) {
  const kind = props.kind ?? 'salary';
  const { hideable, shown, toggle } = useReveal(kind);
  if (!hideable) return <>{props.text}</>;
  return (
    <span className="inline-flex max-w-full items-center gap-0.5 align-middle">
      {shown ? (
        <span>{props.text}</span>
      ) : (
        <span>
          <span className="sr-only">{KIND_LABEL[kind]} 가림</span>
          <span aria-hidden>{props.maskedText ?? MASK}</span>
        </span>
      )}
      <EyeButton shown={shown} label={props.label} onClick={toggle} />
    </span>
  );
}

/** 한 사람의 금액 여러 개를 눈 버튼 하나로 함께 보고 가림 (연차별 금액, D86) */
export function SecretGroup({ label, children }: { label: string; children: (money: (text: string) => ReactNode, eye: ReactNode, shown: boolean) => ReactNode }) {
  const { shown, toggle } = useReveal('personAmount');
  const money = (text: string) =>
    shown ? (
      text
    ) : (
      <>
        <span className="sr-only">금액 가림</span>
        <span aria-hidden>{MASK}</span>
      </>
    );
  return <>{children(money, <EyeButton shown={shown} label={label} onClick={toggle} />, shown)}</>;
}

/**
 * 연봉 입력칸. 쓰는 동안(포커스)에는 보이고 벗어나면 다시 가린다. 빈칸은 가리지 않는다.
 * 포커스만으로 보이므로 눈 버튼은 Tab 순서에서 뺀다(표에서 Tab으로 다음 칸 이동).
 */
export function SecretInput(props: {
  ariaLabel: string;
  value: string;
  onChange: (text: string) => void;
  onBlur?: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  onPaste?: (e: ClipboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  title?: string;
  invalid?: boolean;
  className?: string;
  /** 칸에 들어가면 전체 선택 (표: 치면 새 값) */
  selectOnFocus?: boolean;
}) {
  const { shown, toggle } = useReveal('salary');
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  // 가린 값은 포커스 뒤에 나타나므로 그려진 다음에 선택
  const { selectOnFocus } = props;
  useEffect(() => {
    if (editing && selectOnFocus) ref.current?.select();
  }, [editing, selectOnFocus]);
  const empty = props.value === '';
  const masked = !empty && !shown && !editing;
  const label = !masked ? props.ariaLabel : props.ariaLabel.endsWith('연봉') ? `${props.ariaLabel} 가림` : `${props.ariaLabel} (연봉 가림)`;
  return (
    <span className="inline-flex items-center gap-0.5">
      <span className="relative inline-flex">
        <input
          ref={ref}
          aria-label={label}
          aria-invalid={props.invalid || undefined}
          inputMode="numeric"
          autoComplete="off"
          placeholder={masked ? undefined : props.placeholder}
          title={props.title}
          className={cx(inputCls, 'text-right tabular-nums', props.className ?? 'w-28', props.invalid && 'border-red-500')}
          value={masked ? '' : props.value}
          onFocus={() => setEditing(true)}
          onChange={(e) => {
            setEditing(true);
            props.onChange(e.target.value);
          }}
          onKeyDown={props.onKeyDown}
          onPaste={props.onPaste}
          onBlur={() => {
            setEditing(false);
            props.onBlur?.();
          }}
        />
        {masked && (
          <span aria-hidden className="pointer-events-none absolute inset-y-0 right-1.5 flex items-center text-sm text-slate-500">
            {MASK}
          </span>
        )}
      </span>
      <EyeButton shown={shown} label={props.ariaLabel} onClick={toggle} tabIndex={-1} className={empty ? 'invisible' : undefined} />
    </span>
  );
}

/** 화면 위 '연봉 모두 보기 / 가리기' */
export function RevealAllButton({ className, column }: { className?: string; /** 참여율 현황: 칸별 눈 버튼 없이 연봉 열을 통째로 보이고 숨김 (D82) */ column?: boolean }) {
  const { shown, toggle } = useRevealAll();
  const amounts = useAmountsHidden();
  return (
    <button type="button" title={HIDE_NOTE} className={cx(btn.base, btn.secondary, 'whitespace-nowrap', className)} onClick={toggle}>
      {column ? '연봉' : amounts ? '연봉·금액 모두' : '연봉 모두'} {shown ? '가리기' : '보기'}
    </button>
  );
}

/** 상단의 '금액 모두 보기 / 가리기' (D85). 화면 안의 버튼과 같은 상태. 설정 '인건비 금액도 가리기'가 꺼져 있으면 숨김 */
export function HeaderRevealButton() {
  const { shown, toggle } = useRevealAll();
  const enabled = useAmountsHidden();
  if (!enabled) return null;
  const text = `금액 모두 ${shown ? '가리기' : '보기'}`;
  return (
    <button
      type="button"
      aria-label={text}
      title={text}
      className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-sage-300 bg-white text-slate-600 hover:bg-sage-100"
      onClick={toggle}
    >
      <Eye shown={shown} className="h-5 w-5" />
    </button>
  );
}
