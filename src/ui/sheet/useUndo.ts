/**
 * 인원·참여율 표의 되돌리기 1회 (수정 묶음 3, D61). 마지막 입력·붙여넣기만, 저장하지 않음.
 * 그 뒤에 다른 화면에서 데이터가 바뀌면 되돌리지 않는다(남의 변경까지 지우지 않게).
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Dataset } from '../../domain/types';
import { appStore, useApp } from '../../store';

export interface Undo {
  edit: (label: string, fn: (d: Dataset) => Dataset) => void;
  /** 되돌릴 수 있는 마지막 입력. 없으면 undefined */
  label?: string;
  undo: () => void;
}

export function useUndo(area: RefObject<HTMLElement | null>): Undo {
  const dataset = useApp((s) => s.dataset);
  const [last, setLast] = useState<{ label: string; before: Dataset; after: Dataset }>();
  const valid = last?.after === dataset ? last : undefined;

  const undo = () => {
    if (!valid) return;
    setLast(undefined);
    appStore.getState().update(() => valid.before);
  };
  const latest = useRef(undo);
  latest.current = undo;

  // Ctrl+Z: 글자를 쓰는 중이면 그 칸의 글자 되돌리기(브라우저), 아니면 마지막 입력 되돌리기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      const t = e.target as HTMLElement;
      if (t.closest?.('[data-editing]') || (t !== document.body && !area.current?.contains(t))) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [area]);

  return {
    edit(label, fn) {
      const before = appStore.getState().dataset;
      appStore.getState().update(fn);
      const after = appStore.getState().dataset;
      if (after !== before) setLast({ label, before, after });
    },
    label: valid?.label,
    undo,
  };
}
