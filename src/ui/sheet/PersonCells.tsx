/** 인원·참여율 표의 사람 칸 (수정 묶음 3, D61): 이름 · 직급 · 입사일 · 연봉 · 퇴사일, 맨 아래 '+ 사람 추가' 행 */
import { useRef, useState, type ClipboardEvent, type KeyboardEvent, type MouseEvent } from 'react';
import type { Person } from '../../domain/types';
import { annualLock, COLUMN_LABEL, rowErrors, tidy, toPersons, toRow, type FieldColumn } from '../people/model';
import { thisMonth } from '../calculator/model';
import { navStore } from '../nav';
import { cx, inputCls } from '../util';
import { moveByKey, SCROLL_MARGIN, type Move } from './RateCell';

const PLACEHOLDER: Record<Exclude<FieldColumn, 'name'>, string> = { position: '', hireDate: 'YYYY-MM-DD', annual: '연봉 미입력', resignDate: '재직 중' };
const WIDTH: Record<Exclude<FieldColumn, 'name'>, string> = { position: 'w-28', hireDate: 'w-28', annual: 'w-28', resignDate: 'w-28' };

export function NameCell(props: { person: Person; duplicate: boolean; onMove: Move; onContextMenu: (e: MouseEvent<HTMLElement>) => void }) {
  const { person: p } = props;
  return (
    <>
      <button
        type="button"
        className={cx('block h-7 max-w-40 truncate rounded text-left font-semibold hover:text-brand-700 hover:underline', SCROLL_MARGIN)}
        title={`${p.name} · 누르면 인력 상세`}
        onClick={() => navStore.getState().openPanel({ kind: 'person', id: p.id })}
        onContextMenu={props.onContextMenu}
        onKeyDown={(e) => e.key !== 'Enter' && moveByKey(e, props.onMove, false)}
      >
        {p.name || '(이름 없음)'}
      </button>
      {props.duplicate && <span className="block text-xs text-orange-700">같은 이름이 있음</span>}
    </>
  );
}

/** 직급·입사일·연봉·퇴사일. 칸을 벗어나면 반영, 읽을 수 없으면 반영하지 않고 칸 아래에 이유 */
export function PersonCell(props: {
  person: Person;
  col: Exclude<FieldColumn, 'name'>;
  /** 연봉을 가린 채 '연봉 미입력' 인원만 볼 때: 이미 들어 있는 금액은 보이지 않음 */
  hideAnnual?: boolean;
  onSave: (next: Person, label: string) => void;
  onMove: Move;
  onPaste?: (e: ClipboardEvent<HTMLInputElement>) => void;
}) {
  const { person: p, col } = props;
  const row = toRow(p, thisMonth());
  const typed = useRef<string | null>(null);
  const [text, setTextState] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const setText = (t: string | null) => {
    typed.current = t;
    setTextState(t);
    setError(undefined);
  };
  const label = `${p.name || '(이름 없음)'} ${COLUMN_LABEL[col]}`;

  const commit = (): boolean => {
    if (typed.current === null) return true;
    const next = { ...row, [col]: tidy(col, typed.current) };
    const e = rowErrors(next);
    const reason = e[col] ?? e.resignDate ?? e.hireDate; // 입사일을 고쳐 퇴사일보다 뒤가 된 경우도
    if (reason) {
      setError(reason);
      return false;
    }
    setText(null);
    const person = toPersons([next], [p], thisMonth())[0]!;
    if (person !== p) props.onSave(person, label);
    return true;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && typed.current !== null) {
      e.stopPropagation();
      setText(null);
    } else moveByKey(e, (dx, dy) => commit() && props.onMove(dx, dy), typed.current !== null);
  };

  if (col === 'annual' && (annualLock(p) || (props.hideAnnual && row.annual !== '')))
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        {props.hideAnnual ? '' : row.annual}
        <button
          type="button"
          className="px-1 text-base leading-5 text-brand-700 hover:underline"
          title={`${annualLock(p) ?? '연봉 가림'} · 인력 상세에서 수정`}
          aria-label={`${label}: ${annualLock(p) ?? '연봉 가림'} · 인력 상세에서 수정`}
          onClick={() => navStore.getState().openPanel({ kind: 'person', id: p.id, section: 'salary' })}
        >
          {props.hideAnnual ? '상세 ›' : '›'}
        </button>
      </span>
    );
  const shared = { value: text ?? row[col], placeholder: PLACEHOLDER[col], onBlur: commit, onKeyDown, onPaste: props.onPaste };
  return (
    <span data-editing={text !== null || undefined}>
      <input
        {...shared}
        aria-label={label}
        aria-invalid={error !== undefined || undefined}
        autoComplete="off"
        inputMode={col === 'annual' ? 'numeric' : undefined}
        className={cx(inputCls, WIDTH[col], SCROLL_MARGIN, col !== 'position' && 'tabular-nums', col === 'annual' && 'text-right', error && 'border-red-500')}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
      />
      {error && (
        <span role="alert" className="block text-left text-xs text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}

/** '+ 사람 추가': 이름을 넣고 Enter. 같은 칸에 이어서 다음 이름 */
export function AddPersonInput(props: { exists: (name: string) => boolean; onAdd: (name: string) => void; onMove: Move; onPaste?: (e: ClipboardEvent<HTMLInputElement>) => void }) {
  const [name, setName] = useState('');
  const add = () => {
    if (!name.trim()) return;
    props.onAdd(name.trim());
    setName('');
  };
  return (
    <span data-editing={name !== '' || undefined}>
      <input
        aria-label="사람 추가: 이름"
        placeholder="+ 사람 추가"
        className={cx(inputCls, 'h-7 w-32', SCROLL_MARGIN)}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onPaste={props.onPaste}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter' && name.trim()) add();
          else if (e.key === 'Escape') setName('');
          else moveByKey(e, props.onMove, name !== '');
        }}
      />
      {name.trim() && props.exists(name.trim()) && <span className="block text-xs text-orange-700">같은 이름이 있음</span>}
    </span>
  );
}
