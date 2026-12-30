/**
 * 앱 상태 (Zustand vanilla store) + IndexedDB 자동저장
 *
 * - 저장소(AppStorage)를 주입받아 테스트에서 교체할 수 있다.
 * - 저장 시점: dataset이 바뀔 때마다. 저장 중에 또 바뀌면 마지막 값만 이어서 저장한다(합치기).
 * - 저장된 데이터가 손상되어 읽을 수 없으면 자동저장을 멈춘다(blocked).
 *   사용자가 '모든 데이터 삭제' 또는 '예시 데이터 불러오기'를 하기 전까지 원본을 덮어쓰지 않는다.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Assignment, CapacityScenario, CompanySettings, Dataset, ExternalParticipation, Person, Project, ReviewPick } from '../domain/types';
import { refitAuto } from '../engine/yearRates';
import { parseBackupValue } from '../io/backup';
import { DEFAULT_PRESET } from '../rules';
import { removePeople } from './removePeople';
import { DEFAULT_SETTINGS,parseSettings, type AppStorage, type Settings } from './storage';

export type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: number }
  | { kind: 'error'; message: string }
  | { kind: 'off' }
  | { kind: 'blocked' };

export interface AppState {
  ready: boolean;
  dataset: Dataset;
  settings: Settings;
  save: SaveState;
  /** 저장된 데이터를 읽지 못했을 때의 사유 */
  loadError?: string[];

  init(): Promise<void>;
  upsertPerson(person: Person): void;
  /** 인력과 그 인력을 가리키는 값(배정·외부 참여 과제·검토안 등)을 함께 삭제 (D83) */
  deletePerson(id: string): void;
  upsertProject(project: Project): void;
  /** 과제와 그 과제의 배정을 함께 삭제 */
  deleteProject(id: string): void;
  upsertAssignment(assignment: Assignment): void;
  deleteAssignment(id: string): void;
  /** 배정 목록을 한 번에 바꿈 (연차별 참여율 칸·인원 불러오기, D53) */
  setAssignments(fn: (d: Dataset) => Assignment[]): void;
  /** 데이터를 한 번에 바꿈 (인원·참여율 표의 입력·붙여넣기·되돌리기, 배정 창, D61). 저장 차단 상태는 그대로 */
  update(fn: (d: Dataset) => Dataset): void;
  upsertExternal(external: ExternalParticipation): void;
  /** 회사 설정 (기업 유형·전문연구사업자 신고) */
  setCompany(company: CompanySettings): void;
  deleteExternal(id: string): void;
  /** 추가 과제 여력의 가상 과제 저장·삭제 (D44). 실제 과제·배정은 바꾸지 않음 */
  /** '가정으로 포함' 상태는 저장된 값을 유지 (열어 둔 입력의 옛 값으로 덮지 않음). 바꾸는 것은 setAssumed로만 */
  upsertScenario(scenario: CapacityScenario): void;
  /** 검토안을 가정으로 포함(고정할 배정) / 해제(undefined) (D80) */
  setAssumed(id: string, picks: ReviewPick[] | undefined): void;
  deleteScenario(id: string): void;
  /** 전체 교체 (예시 데이터 불러오기 등). 저장 차단 상태도 해제 */
  replaceDataset(dataset: Dataset): void;
  setAutoSave(on: boolean): Promise<void>;
  /** 화면에서 인건비 금액도 가리기 (D60). 표시 설정만, 데이터는 그대로 */
  setHideAmounts(on: boolean): Promise<void>;
  /** 새 검토안의 최소 참여율 기본값. undefined = 앱 기본값(10%)으로 (D99) */
  setNewMinRate(rate: number | undefined): Promise<void>;
  /** 급여 정산 기능 사용 (D70). 표시 설정만, 데이터는 그대로 */
  setSettlement(on: boolean): Promise<void>;
  /** 메모리·IndexedDB의 모든 데이터 삭제, 설정 초기화 */
  clearAllData(): Promise<void>;
  /** 진행 중인 저장이 끝날 때까지 대기 */
  flush(): Promise<void>;
}

export function emptyDataset(): Dataset {
  return { version: 10, company: { size: 'sme', specialistRegistered: false }, persons: [], projects: [], assignments: [], externalParticipations: [], presets: [DEFAULT_PRESET] };
}

export function hasUserData(d: Dataset): boolean {
  return (
    d.persons.length > 0 || d.projects.length > 0 || d.assignments.length > 0 || d.externalParticipations.length > 0 || (d.capacityScenarios?.length ?? 0) > 0
  );
}

const upsert = <T extends { id: string }>(list: readonly T[], item: T): T[] => {
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) return [...list, item];
  const next = [...list];
  next[i] = item;
  return next;
};

const refit = (d: Dataset): Dataset => {
  const assignments = refitAuto(d);
  return assignments === d.assignments ? d : { ...d, assignments };
};

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createAppStore(storage: AppStorage): StoreApi<AppState> {
  let pending: Dataset | undefined;
  let running: Promise<void> | undefined;

  const store = createStore<AppState>()((set, get) => {
    const editDataset = (fn: (d: Dataset) => Dataset) => set({ dataset: fn(get().dataset) });

    return {
      ready: false,
      dataset: emptyDataset(),
      settings: { ...DEFAULT_SETTINGS },
      save: { kind: 'idle' },

      async init() {
        try {
          const raw = await storage.load();
          const settings = parseSettings(raw.settings);
          if (raw.dataset === undefined) {
            set({ ready: true, settings, save: settings.autoSave ? { kind: 'idle' } : { kind: 'off' } });
            return;
          }
          const parsed = parseBackupValue(raw.dataset);
          if (parsed.ok) {
            set({ ready: true, settings, dataset: parsed.data, save: settings.autoSave ? { kind: 'idle' } : { kind: 'off' } });
            // 이전 버전 데이터를 변환했으면 새 구조로 바로 다시 저장
            if (parsed.migratedFrom !== undefined && settings.autoSave) queueSave(parsed.data);
          } else {
            set({ ready: true, settings, loadError: parsed.errors, save: { kind: 'blocked' } });
          }
        } catch (e) {
          set({ ready: true, loadError: [`저장소를 열 수 없습니다: ${errorMessage(e)}`], save: { kind: 'blocked' } });
        }
      },

      // 입사일·퇴사일·과제 연차가 바뀌면 연차별 참여율 칸에서 만든 배정의 기간을 다시 맞춘다 (D53)
      upsertPerson: (person) => editDataset((d) => refit({ ...d, persons: upsert(d.persons, person) })),
      deletePerson: (id) => editDataset((d) => removePeople(d, [id])),
      upsertProject: (project) =>
        editDataset((d) => refit({ ...d, projects: upsert(d.projects, project) })),
      deleteProject: (id) =>
        editDataset((d) => ({
          ...d,
          projects: d.projects.filter((p) => p.id !== id),
          assignments: d.assignments.filter((a) => a.projectId !== id),
        })),
      upsertAssignment: (assignment) =>
        editDataset((d) => ({ ...d, assignments: upsert(d.assignments, assignment) })),
      deleteAssignment: (id) =>
        editDataset((d) => ({ ...d, assignments: d.assignments.filter((a) => a.id !== id) })),
      setAssignments: (fn) =>
        editDataset((d) => {
          const assignments = fn(d);
          return assignments === d.assignments ? d : { ...d, assignments };
        }),
      update: editDataset,
      upsertExternal: (external) =>
        editDataset((d) => ({ ...d, externalParticipations: upsert(d.externalParticipations, external) })),
      deleteExternal: (id) =>
        editDataset((d) => ({ ...d, externalParticipations: d.externalParticipations.filter((x) => x.id !== id) })),
      setCompany: (company) => editDataset((d) => ({ ...d, company })),
      upsertScenario: (scenario) =>
        editDataset((d) => {
          const { assumed: _draft, ...input } = scenario;
          const now = d.capacityScenarios?.find((x) => x.id === scenario.id)?.assumed;
          return { ...d, capacityScenarios: upsert(d.capacityScenarios ?? [], now ? { ...input, assumed: now } : input) };
        }),
      setAssumed: (id, picks) =>
        editDataset((d) => {
          const cur = d.capacityScenarios?.find((x) => x.id === id);
          if (!cur || cur.assumed === picks) return d;
          const { assumed: _old, ...rest } = cur;
          return { ...d, capacityScenarios: upsert(d.capacityScenarios!, picks ? { ...rest, assumed: picks } : rest) };
        }),
      deleteScenario: (id) =>
        editDataset((d) => {
          const rest = (d.capacityScenarios ?? []).filter((x) => x.id !== id);
          const { capacityScenarios: _drop, ...others } = d;
          return rest.length > 0 ? { ...others, capacityScenarios: rest } : others;
        }),

      replaceDataset(dataset) {
        const { settings } = get();
        set({
          dataset,
          loadError: undefined,
          save: settings.autoSave ? { kind: 'idle' } : { kind: 'off' },
        });
      },

      async setAutoSave(on) {
        const settings = { ...get().settings, autoSave: on };
        const blocked = get().save.kind === 'blocked';
        // 손상된 저장 데이터가 있으면 켜도 덮어쓰지 않는다 (삭제 또는 예시 데이터로 교체해야 해제)
        set({ settings, save: blocked && on ? { kind: 'blocked' } : on ? { kind: 'idle' } : { kind: 'off' } });
        await get().flush();
        await storage.saveSettings(settings);
        if (on && blocked) return;
        if (on) {
          queueSave(get().dataset);
          await get().flush();
        } else {
          // 끄면 이 브라우저에 남은 데이터도 지운다 (공용 PC 대비)
          await storage.deleteDataset();
        }
      },

      async setHideAmounts(on) {
        const { hideAmounts: _old, ...rest } = get().settings;
        const settings: Settings = on ? { ...rest, hideAmounts: true } : rest;
        set({ settings });
        await storage.saveSettings(settings);
      },

      async setSettlement(on) {
        const { settlement: _old, ...rest } = get().settings;
        const settings: Settings = on ? { ...rest, settlement: true } : rest;
        set({ settings });
        await storage.saveSettings(settings);
      },

      async setNewMinRate(rate) {
        const { newMinRate: _old, ...rest } = get().settings;
        const settings: Settings = rate === undefined ? rest : { ...rest, newMinRate: rate };
        set({ settings });
        await storage.saveSettings(settings);
      },

      async clearAllData() {
        await get().flush();
        pending = undefined;
        await storage.clearAll();
        set({
          dataset: emptyDataset(),
          settings: { ...DEFAULT_SETTINGS },
          loadError: undefined,
          save: { kind: 'idle' },
        });
        // 위 set으로 빈 dataset 저장이 예약되므로, 끝난 뒤 한 번 더 비운다
        await get().flush();
        await storage.clearAll();
      },

      flush: () => running ?? Promise.resolve(),
    };
  });

  function queueSave(dataset: Dataset) {
    pending = dataset;
    if (!running) running = runSaves();
  }

  async function runSaves() {
    try {
      while (pending) {
        const d = pending;
        pending = undefined;
        store.setState({ save: { kind: 'saving' } });
        try {
          await storage.saveDataset(d);
          store.setState({ save: { kind: 'saved', at: Date.now() } });
        } catch (e) {
          store.setState({ save: { kind: 'error', message: errorMessage(e) } });
        }
      }
    } finally {
      running = undefined;
    }
  }

  store.subscribe((state, prev) => {
    if (state.dataset === prev.dataset) return;
    if (!state.ready || !state.settings.autoSave || state.save.kind === 'blocked') return;
    queueSave(state.dataset);
  });

  return store;
}
