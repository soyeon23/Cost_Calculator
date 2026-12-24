import { useStore } from 'zustand';
import { createAppStore, type AppState } from './appStore';
import { createIdbStorage } from './storage';

export const appStore = createAppStore(createIdbStorage());

export function useApp<T>(selector: (state: AppState) => T): T {
  return useStore(appStore, selector);
}

/** 설정 '급여 정산 기능 사용'이 켜졌는지 (개편 4차 G4, D70) */
export const useSettlement = () => useApp((s) => s.settings.settlement === true);

export { emptyDataset, hasUserData } from './appStore';
export type { AppState, SaveState } from './appStore';
