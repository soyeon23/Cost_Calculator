import { useStore } from 'zustand';
import { createAppStore, type AppState } from './appStore';
import { createIdbStorage } from './storage';

export const appStore = createAppStore(createIdbStorage());

export function useApp<T>(selector: (state: AppState) => T): T {
  return useStore(appStore, selector);
}

export { emptyDataset, hasUserData } from './appStore';
export type { AppState, SaveState } from './appStore';
