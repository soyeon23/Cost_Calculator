/**
 * IndexedDB 저장소 (브라우저 안에서만 동작, 외부 전송 없음)
 *
 * DB 1개, object store 1개('app'), 키 2개:
 * - 'dataset': 인력·과제·배정·프리셋 (Dataset)
 * - 'settings': 앱 설정 (자동저장 여부 등, 개인정보 없음)
 */
import { openDB, type IDBPDatabase } from 'idb';
import type { Dataset } from '../domain/types';

/** 앱 이름이 바뀌어도 그대로 둔다. 바꾸면 이미 저장한 데이터가 보이지 않음 (D105) */
export const DB_NAME = 'rnd-cost-calculator';
const DB_VERSION = 1;
const STORE = 'app';
const KEY_DATASET = 'dataset';
const KEY_SETTINGS = 'settings';

export interface Settings {
  autoSave: boolean;
  /** 인건비 금액도 가리기 (D60). 켰을 때만 있음 */
  hideAmounts?: true;
  /** 급여 정산 기능 사용 (개편 4차 G4, D70). 기본 꺼짐, 켰을 때만 있음. 꺼도 데이터는 지우지 않음 */
  settlement?: true;
  /** 새 검토안의 최소 참여율 기본값(%, 0~100). 없으면 10, 0 = 비워 둠 (D99) */
  newMinRate?: number;
}

export const DEFAULT_SETTINGS: Settings = { autoSave: true };

export interface LoadedRaw {
  /** 검증 전 원본 값. 없으면 undefined */
  dataset: unknown;
  settings: unknown;
}

export interface AppStorage {
  load(): Promise<LoadedRaw>;
  saveDataset(dataset: Dataset): Promise<void>;
  deleteDataset(): Promise<void>;
  saveSettings(settings: Settings): Promise<void>;
  /** dataset·settings 모두 삭제 */
  clearAll(): Promise<void>;
}

export function createIdbStorage(dbName: string = DB_NAME): AppStorage {
  let dbPromise: Promise<IDBPDatabase> | undefined;
  const db = () =>
    (dbPromise ??= openDB(dbName, DB_VERSION, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE);
      },
    }));

  return {
    async load() {
      const d = await db();
      const [dataset, settings] = await Promise.all([d.get(STORE, KEY_DATASET), d.get(STORE, KEY_SETTINGS)]);
      return { dataset, settings };
    },
    async saveDataset(dataset) {
      await (await db()).put(STORE, dataset, KEY_DATASET);
    },
    async deleteDataset() {
      await (await db()).delete(STORE, KEY_DATASET);
    },
    async saveSettings(settings) {
      await (await db()).put(STORE, settings, KEY_SETTINGS);
    },
    async clearAll() {
      await (await db()).clear(STORE);
    },
  };
}

export function parseSettings(value: unknown): Settings {
  if (typeof value === 'object' && value !== null && typeof (value as Settings).autoSave === 'boolean') {
    const v = value as Settings;
    const min = v.newMinRate;
    return {
      autoSave: v.autoSave,
      ...(v.hideAmounts === true ? { hideAmounts: true } : {}),
      ...(v.settlement === true ? { settlement: true } : {}),
      ...(typeof min === 'number' && min >= 0 && min <= 100 ? { newMinRate: min } : {}),
    };
  }
  return { ...DEFAULT_SETTINGS };
}
