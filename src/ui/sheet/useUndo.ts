/**
 * 참여율 현황의 되돌리기 1회 (수정 묶음 3, D61). 마지막 입력·붙여넣기·삭제만, 저장하지 않음.
 * 그 뒤에 다른 화면에서 데이터가 바뀌면 되돌리지 않는다(남의 변경까지 지우지 않게).
 * 인력 상세에서 지운 사람도 되돌릴 수 있게 마지막 변경은 화면 밖에 둔다 (D83).
 */
import { useEffect, useRef, type RefObject } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { Dataset } from '../../domain/types';
import { appStore, useApp } from '../../store';

export interface Undo {
  edit: (label: string, fn: (d: Dataset) => Dataset) => void;
  /** 되돌릴 수 있는 마지막 입력. 없으면 undefined */
  label?: string;
  undo: () => void;
}

const lastEdit = createStore<{ last?: { label: string; before: Dataset; after: Dataset } }>()(() => ({}));

/** 데이터를 바꾸고 되돌리기에 남김 */
export function undoableEdit(label: string, fn: (d: Dataset) => Dataset) {
  const before = appStore.getState().dataset;
  appStore.getState().update(fn);
  const after = appStore.getState().dataset;
  if (after !== before) lastEdit.setState({ last: { label, before, after } });
}

export function useUndo(area: RefObject<HTMLElement | null>): Undo {
  const dataset = useApp((s) => s.dataset);
  const last = useStore(lastEdit, (s) => s.last);
  const valid = last?.after === dataset ? last : undefined;

  const undo = () => {
    if (!valid) return;
    lastEdit.setState({ last: undefined });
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

  return { edit: undoableEdit, label: valid?.label, undo };
}
