/** 화면 이동 상태 (탭 + 이동 대상 강조). 화면 간 이동에만 쓰고 저장하지 않는다 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { Issue, IssueLevel } from '../domain/types';

export type TabId = 'persons' | 'projects' | 'assignments' | 'externals' | 'results' | 'heatmap' | 'issues' | 'settings';

export type FocusKind = 'person' | 'project' | 'assignment' | 'external' | 'personRow';

export interface Focus {
  kind: FocusKind;
  id: string;
  /** 같은 대상으로 다시 이동해도 효과가 다시 실행되도록 */
  seq: number;
}

interface NavState {
  tab: TabId;
  focus?: Focus;
  /** 검증 목록으로 이동할 때 미리 걸 수준 필터 */
  issueLevel?: IssueLevel;
  go(tab: TabId, focus?: { kind: FocusKind; id: string }, opts?: { issueLevel?: IssueLevel }): void;
}

let seq = 0;
export const navStore = createStore<NavState>()((set) => ({
  tab: 'persons',
  go: (tab, focus, opts) =>
    set({ tab, focus: focus ? { ...focus, seq: ++seq } : undefined, issueLevel: opts?.issueLevel }),
}));

export function useNav<T>(selector: (s: NavState) => T): T {
  return useStore(navStore, selector);
}

export interface IssueTarget {
  tab: TabId;
  label: string;
  focus?: { kind: FocusKind; id: string };
}

/** 검증 항목 → 원인을 고칠 수 있는 입력 화면 */
export function issueTarget(i: Issue): IssueTarget | undefined {
  switch (i.code) {
    case 'NO_SALARY':
    case 'SALARY_STALE':
      return i.personId ? { tab: 'persons', label: '인력 (급여 이력)', focus: { kind: 'person', id: i.personId } } : undefined;
    case 'CAP_OVER':
    case 'CASH_RATIO':
    case 'CAP_NOT_SET':
      return i.projectId ? { tab: 'projects', label: '과제', focus: { kind: 'project', id: i.projectId } } : undefined;
    case 'ZERO_RATE':
      if (i.externalId) return { tab: 'externals', label: '외부 참여 과제', focus: { kind: 'external', id: i.externalId } };
      return i.assignmentId
        ? { tab: 'assignments', label: '참여 배정', focus: { kind: 'assignment', id: i.assignmentId } }
        : undefined;
    case 'OUT_OF_PERIOD':
    case 'BEFORE_HIRE':
    case 'AFTER_RESIGN':
    case 'ON_LEAVE':
      return i.assignmentId
        ? { tab: 'assignments', label: '참여 배정', focus: { kind: 'assignment', id: i.assignmentId } }
        : undefined;
    case 'RATE_OVER':
    case 'CONCURRENT_OVER':
    case 'PI_OVER':
      return i.personId ? { tab: 'assignments', label: '참여 배정', focus: { kind: 'personRow', id: i.personId } } : undefined;
  }
}

/** 이동 대상 요소를 화면 가운데로 스크롤 (렌더 후 실행) */
export function scrollToElement(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
}

export const focusRing = 'ring-2 ring-blue-500 ring-offset-2';
