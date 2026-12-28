/**
 * 참여율 칸 (수정 묶음 3, D61). 참여율 현황 표(총기간 참여율)와 사람별 배정 창(총기간·연차별)이 함께 쓴다.
 * - 칸은 늘 입력칸이다(한글 '미정'도 바로 입력). 칸에 들어가면 전체가 선택되어, 치면 새 값·방향키면 이동.
 * - Enter·위아래·Tab으로 옮기면 저장, Esc는 입력 취소. 읽을 수 없는 값은 저장하지 않고 칸 아래에 알린다.
 * - 배정된 칸을 비우면(Delete 포함) '미정으로 두기 / 이 과제(이 해) 참여 빼기'를 묻는다.
 */
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { Assignment } from '../../domain/types';
import { FUND_SOURCE_LABEL } from '../../engine/suggest';
import type { YearCell } from '../../engine/yearRates';
import { FundChip } from '../components/Fund';
import { HintText } from '../components/HintTag';
import { useDismiss } from '../components/inputs';
import { btn, cx } from '../util';
import { cellText, RATE_HINT, rateLabel, readRateText } from './model';

/** 고정 머리줄·이름 열에 가리지 않게 스크롤 */
export const SCROLL_MARGIN = 'scroll-mt-24 scroll-ml-44 scroll-mr-4 scroll-mb-4';

export type Move = (dx: number, dy: number) => void;

/** 방향키·Enter로 옆 칸 이동. 입력 중(editing)이면 좌우는 글자 사이를 움직임. 옮기는 키면 true */
export function moveByKey(e: KeyboardEvent, move: Move | undefined, editing: boolean): boolean {
  const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], Enter: [0, e.shiftKey ? -1 : 1], ...(editing ? {} : { ArrowLeft: [-1, 0], ArrowRight: [1, 0] }) }[e.key];
  if (!move || !d || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return false;
  e.preventDefault();
  move(d[0]!, d[1]!);
  return true;
}

/** 칸으로 포커스. 그 줄에 그 열이 없으면(과제마다 연차 수가 다름) 줄의 마지막 칸 */
export function focusCell(area: HTMLElement | null, row: number, col: number) {
  if (col < 0) return;
  const cell = area?.querySelector(`[data-cell="${row}-${col}"]`) ?? [...(area?.querySelectorAll(`[data-cell^="${row}-"]`) ?? [])].at(-1);
  // 칸의 값이 아닌 것(책임자 아이콘, 고르기 체크 칸)은 건너뜀
  cell?.querySelector<HTMLElement>('input:not([data-skip-cell]), button:not([data-skip-cell])')?.focus();
}

/** 칸 하나의 값: 총기간 참여율(PairRate)과 연차 칸(YearCell)이 함께 씀. mixed = 칸에서 바로 고칠 수 없고 누르면 배정 창 */
export type RateCellValue = { kind: 'none' } | { kind: 'single'; rate: number | null } | { kind: 'mixed'; text: string };
export const yearCellValue = (c: YearCell): RateCellValue => (c.kind === 'mixed' ? { kind: 'mixed', text: cellText(c) } : c);
const valueText = (c: RateCellValue) => (c.kind === 'none' ? '' : c.kind === 'single' ? rateLabel(c.rate) : c.text);

export function RateCell(props: {
  cell: RateCellValue;
  /** 화면 낭독용 이름: '가상A 제조안전 참여율' */
  label: string;
  /** 비울 때 뺄 대상: '이 과제 참여' · '이 해 참여' */
  target: string;
  /** 칸 아래 작은 글씨 (참여 기간, 연차별 표시) */
  note?: ReactNode;
  over?: boolean;
  title?: string;
  onRate: (rate: number | null) => void;
  onRemove: () => void;
  /** 기간에 따라 다른 칸(30→50%, 평균 40%)을 누름 */
  onMixed: () => void;
  onMove?: Move;
  onContextMenu?: (e: MouseEvent<HTMLElement>) => void;
  onPaste?: (e: ClipboardEvent<HTMLInputElement>) => void;
  /** 현금·연구책임자 표시 */
  marks?: ReactNode;
  /** 칸 폭을 숫자에 맞춤 (참여율 현황 표: 열 사이 빈 공간 없음) */
  fit?: boolean;
}) {
  const { cell, label } = props;
  const ref = useRef<HTMLElement>(null);
  // 옮길 때 저장과 blur가 이어서 일어나므로 입력 중인 글자는 ref에도 둔다
  const typed = useRef<string | null>(null);
  const [text, setTextState] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [asking, setAsking] = useState(false);
  const setText = (t: string | null) => {
    typed.current = t;
    setTextState(t);
    setError(false);
  };
  const assigned = cell.kind !== 'none';

  /** 저장했으면 true (다른 칸으로 옮겨도 됨) */
  const commit = (): boolean => {
    if (typed.current === null) return true;
    const v = readRateText(typed.current);
    if (v === undefined) {
      setError(true);
      return false;
    }
    setText(null);
    if (v === '') {
      if (assigned) setAsking(true);
      return !assigned;
    }
    if (cell.kind !== 'single' || cell.rate !== v) props.onRate(v);
    return true;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const editing = typed.current !== null;
    if (e.key === 'Escape' && editing) {
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation(); // 창 안에서는 창이 닫히지 않게
      setText(null);
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !editing && assigned) {
      e.preventDefault();
      setAsking(true);
      return;
    }
    if (cell.kind === 'mixed' && e.key === 'Enter') return; // 버튼 누르기
    moveByKey(e, (dx, dy) => commit() && props.onMove?.(dx, dy), editing);
  };

  const close = () => {
    setAsking(false);
    requestAnimationFrame(() => ref.current?.focus());
  };
  const shared = { 'data-editing': text !== null || undefined, onKeyDown, onContextMenu: props.onContextMenu, title: props.title } as const;
  const look = cx('num rounded', props.fit ? (cell.kind === 'mixed' ? 'min-w-14 px-1' : 'w-14 px-1') : 'w-full min-w-16 px-1.5', 'border border-transparent bg-transparent text-right hover:border-sage-300 focus:border-brand-600 focus:bg-white focus:outline-none', SCROLL_MARGIN, props.over && 'font-semibold text-red-700');

  return (
    <span className="relative block">
      <span className="flex items-center justify-end gap-1">
        {props.marks}
        {cell.kind === 'mixed' ? (
          <button ref={ref as React.RefObject<HTMLButtonElement>} type="button" aria-label={`${label} ${valueText(cell)}`} className={cx(look, 'h-7 whitespace-nowrap underline decoration-dotted underline-offset-4')} onClick={props.onMixed} {...shared}>
            {valueText(cell)}
          </button>
        ) : (
          <input
            ref={ref as React.RefObject<HTMLInputElement>}
            aria-label={label}
            aria-invalid={error || undefined}
            autoComplete="off"
            placeholder="·"
            className={cx(look, 'h-7', error && 'border-red-500', cell.kind === 'single' && cell.rate === null && text === null && 'text-slate-500')}
            value={text ?? valueText(cell)}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => !asking && commit()}
            onPaste={props.onPaste}
            {...shared}
          />
        )}
      </span>
      {props.note && <span className="block px-1.5 text-right text-xs whitespace-nowrap text-slate-500">{props.note}</span>}
      {error && (
        <span role="alert" className="block text-left text-xs text-red-700">
          {RATE_HINT}
        </span>
      )}
      {asking && (
        <ClearChoice
          label={label}
          target={props.target}
          canUndecide={cell.kind === 'single' && cell.rate !== null}
          anchor={ref.current}
          onUndecided={() => {
            props.onRate(null);
            close();
          }}
          onRemove={() => {
            props.onRemove();
            close();
          }}
          onClose={close}
        />
      )}
    </span>
  );
}

/** 칸 왼쪽의 작은 표시: 연구책임자 아이콘, 지급구분 칩(D82). 참여연구원은 표시 없음 */
export function CellMarks({ assignments, detail }: { assignments: readonly Assignment[]; /** 현금의 세부 재원까지 (급여 정산 기능을 켰을 때) */ detail: boolean }) {
  const cash = [...new Set(assignments.map((a) => a.fundSource).filter((f) => f !== 'inKind'))];
  return (
    <>
      {assignments.some((a) => a.role === 'PI') && (
        <HintText hint="연구책임자 · 이 과제의 책임을 맡은 사람" skipTab className="shrink-0 text-brand-700">
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden>
            <circle cx="12" cy="7" r="4.5" />
            <path d="M3 21c0-5 4-8 9-8s9 3 9 8z" />
          </svg>
          <span className="sr-only">연구책임자</span>
        </HintText>
      )}
      {cash.length > 0 && <FundChip kind="cash" title={detail ? cash.map((f) => FUND_SOURCE_LABEL[f]).join(', ') : undefined} />}
      {assignments.some((a) => a.fundSource === 'inKind') && <FundChip kind="inKind" />}
    </>
  );
}

/** 배정된 칸을 비울 때의 작은 선택지 */
function ClearChoice(props: { label: string; target: string; canUndecide: boolean; anchor: HTMLElement | null; onUndecided: () => void; onRemove: () => void; onClose: () => void }) {
  return (
    <CellPopup label={`${props.label} 비우기`} anchor={props.anchor} onClose={props.onClose}>
      <p className="mb-1.5">{props.canUndecide ? `미정으로 둘까요, ${props.target}를 뺄까요?` : `${props.target}를 뺄까요?`}</p>
      <span className="flex gap-1.5">
        {props.canUndecide && (
          <button type="button" className={cx(btn.base, btn.secondary)} onClick={props.onUndecided}>
            미정으로 두기
          </button>
        )}
        <button type="button" className={cx(btn.base, btn.secondary)} onClick={props.onRemove}>
          {props.target} 빼기
        </button>
        <button type="button" className="px-1 text-slate-500 hover:underline" onClick={props.onClose}>
          취소
        </button>
      </span>
    </CellPopup>
  );
}

/** 칸 아래에 뜨는 작은 창. 표가 넘치는 부분을 자르므로 화면 기준 위치에 그린다. 첫 버튼에 포커스, Esc·바깥 누르기로 닫힘 */
export function CellPopup(props: { label: string; anchor: Element | null; role?: 'dialog' | 'menu'; onClose: () => void; onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { onClose } = props;
  useDismiss(true, onClose, ref);
  const [at] = useState(() => {
    const r = props.anchor?.getBoundingClientRect();
    return r ? { right: Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - 300)), ...(r.bottom + 260 > window.innerHeight ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) } : { right: 8, top: 80 };
  });
  useEffect(() => ref.current?.querySelector<HTMLElement>('button, input')?.focus(), []);
  return (
    <div
      ref={ref}
      data-cell-popup
      role={props.role ?? 'dialog'}
      aria-label={props.label}
      className="fixed z-[60] rounded-lg border border-sage-300 bg-white p-2.5 text-left text-[13px] font-normal text-slate-700 shadow-lg"
      style={at}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
          onClose();
        } else props.onKeyDown?.(e);
      }}
    >
      {props.children}
    </div>
  );
}
