import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { setYearRate } from '../../src/engine/yearRates';
import { createAppStore, emptyDataset, hasUserData } from '../../src/store/appStore';
import { createIdbStorage, type AppStorage } from '../../src/store/storage';
import { createSampleDataset } from '../../src/sample/sampleData';
import { CURRENT_DATASET_VERSION } from '../../src/domain/migrate';

const SAMPLE_PERSONS = createSampleDataset().persons.length;
let n = 0;
/** 테스트마다 별도 DB */
function setup(dbName = `test-db-${++n}`) {
  const storage = createIdbStorage(dbName);
  const store = createAppStore(storage);
  const reopen = async () => {
    const s = createAppStore(createIdbStorage(dbName));
    await s.getState().init();
    return s;
  };
  return { storage, store, reopen, dbName };
}

describe('연차별 참여율 배정 (D53)', () => {
  it('입사일·과제 연차를 저장하면 자동 기간이 따라가고, 다른 편집은 배정을 그대로 둠', () => {
    const { store } = setup();
    const s = () => store.getState();
    s().replaceDataset(createSampleDataset());
    const before = s().dataset.assignments;
    s().upsertPerson({ ...s().dataset.persons[0]!, name: '바뀐이름' });
    expect(s().dataset.assignments).toBe(before);

    const person = { id: 'np', name: '가상', position: '', salaryHistory: [], leaves: [] };
    const project = { ...s().dataset.projects[0]!, id: 'nj', periods: [{ year: 1, start: '2027-01', end: '2027-12' }], laborCostCapByYear: undefined, laborCostAgreedByYear: undefined };
    s().upsertPerson(person);
    s().upsertProject(project);
    s().setAssignments((d) => setYearRate(d, { personId: 'np', projectId: 'nj', year: 1, rate: null, newId: () => 'na' })!);
    const mine = () => s().dataset.assignments.filter((a) => a.personId === 'np').map((a) => `${a.autoYear}: ${a.start}~${a.end}`);
    s().upsertPerson({ ...person, hireDate: '2027-03-15' });
    expect(mine()).toEqual(['1: 2027-03-15~2027-12']);
    s().upsertProject({ ...project, periods: [...project.periods, { year: 2, start: '2028-01', end: '2028-06' }] });
    expect(mine()).toEqual(['1: 2027-03-15~2027-12']); // 새 연차는 빈칸(미참여), D61
    s().upsertProject({ ...project, periods: [{ year: 1, start: '2027-01', end: '2027-10' }] });
    expect(mine()).toEqual(['1: 2027-03-15~2027-10']);
  });
});

describe('저장·불러오기', () => {
  it('처음 열면 빈 데이터, 자동저장 켜짐', async () => {
    const { store } = setup();
    await store.getState().init();
    const s = store.getState();
    expect(s.ready).toBe(true);
    expect(hasUserData(s.dataset)).toBe(false);
    expect(s.settings.autoSave).toBe(true);
  });

  it('예시 데이터를 넣으면 자동저장되고, 다시 열면 그대로 복원', async () => {
    const { store, reopen } = setup();
    await store.getState().init();
    store.getState().replaceDataset(createSampleDataset());
    await store.getState().flush();
    expect(store.getState().save.kind).toBe('saved');

    const again = await reopen();
    expect(again.getState().dataset).toEqual(createSampleDataset());
  });

  it('편집이 연속으로 일어나도 마지막 상태가 저장된다', async () => {
    const { store, reopen } = setup();
    await store.getState().init();
    store.getState().replaceDataset(createSampleDataset());
    for (let i = 0; i < 20; i++) {
      const p = store.getState().dataset.persons[0]!;
      store.getState().upsertPerson({ ...p, name: `이름${i}` });
    }
    await store.getState().flush();
    expect((await reopen()).getState().dataset.persons[0]!.name).toBe('이름19');
  });

  it('인력·과제 삭제 시 관련 배정도 삭제되어 저장된다', async () => {
    const { store, reopen } = setup();
    await store.getState().init();
    store.getState().replaceDataset(createSampleDataset());
    store.getState().deletePerson('sample-p1');
    store.getState().deleteProject('sample-pj-c');
    await store.getState().flush();
    const d = (await reopen()).getState().dataset;
    expect(d.persons.map((p) => p.id)).not.toContain('sample-p1');
    expect(d.assignments.some((a) => a.personId === 'sample-p1' || a.projectId === 'sample-pj-c')).toBe(false);
    expect(d.assignments.map((a) => a.id)).toEqual(['sample-a3', 'sample-a5', 'sample-a6', 'sample-a9']);
  });

  it('배정 추가·수정·삭제가 저장된다', async () => {
    const { store, reopen } = setup();
    await store.getState().init();
    store.getState().replaceDataset(createSampleDataset());
    const a = store.getState().dataset.assignments[0]!;
    store.getState().upsertAssignment({ ...a, rate: 45.5 });
    store.getState().upsertAssignment({ ...a, id: 'new-a', rate: 5 });
    store.getState().deleteAssignment('sample-a8');
    await store.getState().flush();
    const d = (await reopen()).getState().dataset;
    expect(d.assignments.find((x) => x.id === a.id)!.rate).toBe(45.5);
    expect(d.assignments.find((x) => x.id === 'new-a')!.rate).toBe(5);
    expect(d.assignments.some((x) => x.id === 'sample-a8')).toBe(false);
  });
});

describe('자동저장 켜기/끄기', () => {
  it('끄면 저장된 데이터가 지워지고 이후 편집은 저장되지 않는다', async () => {
    const { store, reopen } = setup();
    await store.getState().init();
    store.getState().replaceDataset(createSampleDataset());
    await store.getState().flush();

    await store.getState().setAutoSave(false);
    expect(store.getState().save.kind).toBe('off');
    store.getState().deletePerson('sample-p1');
    await store.getState().flush();

    const again = await reopen();
    expect(again.getState().settings.autoSave).toBe(false);
    expect(hasUserData(again.getState().dataset)).toBe(false);
    expect(again.getState().save.kind).toBe('off');
    // 메모리의 데이터는 유지
    expect(store.getState().dataset.persons).toHaveLength(SAMPLE_PERSONS - 1);
  });

  it("'인건비 금액도 가리기'는 설정으로 저장, 모든 데이터 삭제 때 초기화 (D60)", async () => {
    const { store, reopen } = setup();
    await store.getState().init();
    expect(store.getState().settings).toEqual({ autoSave: true });
    await store.getState().setHideAmounts(true);
    await store.getState().setAutoSave(false);
    expect((await reopen()).getState().settings).toEqual({ autoSave: false, hideAmounts: true });
    await store.getState().clearAllData();
    expect((await reopen()).getState().settings).toEqual({ autoSave: true });
  });

  it('다시 켜면 현재 데이터를 바로 저장한다', async () => {
    const { store, reopen } = setup();
    await store.getState().init();
    await store.getState().setAutoSave(false);
    store.getState().replaceDataset(createSampleDataset());
    await store.getState().setAutoSave(true);
    const again = await reopen();
    expect(again.getState().settings.autoSave).toBe(true);
    expect(again.getState().dataset.persons).toHaveLength(SAMPLE_PERSONS);
  });
});

describe('모든 데이터 삭제', () => {
  it('메모리·IndexedDB 모두 비우고 설정을 초기화한다', async () => {
    const { store, reopen } = setup();
    await store.getState().init();
    store.getState().replaceDataset(createSampleDataset());
    await store.getState().setAutoSave(false);
    await store.getState().setAutoSave(true);
    await store.getState().clearAllData();

    expect(store.getState().dataset).toEqual(emptyDataset());
    const again = await reopen();
    expect(again.getState().dataset).toEqual(emptyDataset());
    expect(again.getState().settings.autoSave).toBe(true);
  });
});

describe('손상된 저장 데이터', () => {
  async function corrupt(dbName: string) {
    const raw = createIdbStorage(dbName);
    // 스키마에 맞지 않는 값을 직접 기록
    await (raw.saveDataset as (d: unknown) => Promise<void>)({ version: 1, persons: 'broken' });
  }

  it('앱이 깨지지 않고 오류를 표시하며, 자동저장으로 원본을 덮어쓰지 않는다', async () => {
    const { store, dbName, storage } = setup();
    await corrupt(dbName);
    await store.getState().init();
    const s = store.getState();
    expect(s.ready).toBe(true);
    expect(s.loadError?.length).toBeGreaterThan(0);
    expect(s.save.kind).toBe('blocked');

    store.getState().upsertPerson(createSampleDataset().persons[0]!);
    await store.getState().setAutoSave(true);
    await store.getState().flush();
    expect(store.getState().save.kind).toBe('blocked');
    expect((await storage.load()).dataset).toEqual({ version: 1, persons: 'broken' });
  });

  it('예시 데이터로 교체하면 차단이 풀리고 저장된다', async () => {
    const { store, dbName, reopen } = setup();
    await corrupt(dbName);
    await store.getState().init();
    store.getState().replaceDataset(createSampleDataset());
    await store.getState().flush();
    expect(store.getState().loadError).toBeUndefined();
    expect((await reopen()).getState().dataset.persons).toHaveLength(SAMPLE_PERSONS);
  });

  it('모든 데이터 삭제로도 차단이 풀린다', async () => {
    const { store, dbName, reopen } = setup();
    await corrupt(dbName);
    await store.getState().init();
    await store.getState().clearAllData();
    expect(store.getState().save.kind).not.toBe('blocked');
    const again = await reopen();
    expect(again.getState().loadError).toBeUndefined();
  });
});

describe('저장 실패', () => {
  it('저장소 오류가 나면 save 상태가 error가 되고 앱은 계속 동작', async () => {
    const failing: AppStorage = {
      load: async () => ({ dataset: undefined, settings: undefined }),
      saveDataset: async () => {
        throw new Error('저장 공간 부족');
      },
      deleteDataset: async () => {},
      saveSettings: async () => {},
      clearAll: async () => {},
    };
    const store = createAppStore(failing);
    await store.getState().init();
    store.getState().replaceDataset(createSampleDataset());
    await store.getState().flush();
    expect(store.getState().save).toEqual({ kind: 'error', message: '저장 공간 부족' });
    expect(store.getState().dataset.persons).toHaveLength(SAMPLE_PERSONS);
  });
});

describe('이전 버전(version 1) 저장 데이터', () => {
  const legacy = {
    version: 1,
    persons: [
      {
        id: 'p1',
        name: '가',
        position: '연구원',
        hireDate: '2020-01-01',
        hireType: 'existing',
        salaryByYear: {
          2026: {
            baseSalary: 12_000_000,
            allowances: 0,
            bonus: 0,
            insuranceEmployer: 0,
            severanceReserve: 0,
            include: { allowances: true, bonus: true, insuranceEmployer: true, severanceReserve: true },
          },
        },
      },
    ],
    projects: [],
    assignments: [],
    presets: [],
  };

  it('불러올 때 새 구조로 변환하고, 자동저장 켜짐이면 새 구조로 다시 저장', async () => {
    const { store, dbName, storage } = setup();
    await (createIdbStorage(dbName).saveDataset as (d: unknown) => Promise<void>)(legacy);
    await store.getState().init();
    await store.getState().flush();
    expect(store.getState().loadError).toBeUndefined();
    expect(store.getState().dataset.persons[0]!.salaryHistory[0]!.effectiveFrom).toBe('2026-01');
    const raw = (await storage.load()).dataset as { version: number; persons: object[] };
    expect(raw.version).toBe(CURRENT_DATASET_VERSION);
    expect(raw.persons[0]).toHaveProperty('salaryHistory');
  });

  it('자동저장 꺼짐이면 변환만 하고 저장하지 않음', async () => {
    const { store, dbName, storage } = setup();
    const s = createIdbStorage(dbName);
    await (s.saveDataset as (d: unknown) => Promise<void>)(legacy);
    await s.saveSettings({ autoSave: false });
    await store.getState().init();
    await store.getState().flush();
    expect(store.getState().dataset.version).toBe(CURRENT_DATASET_VERSION);
    expect(((await storage.load()).dataset as { version: number }).version).toBe(1);
  });
});

describe('외부 참여 과제', () => {
  it('추가·삭제가 저장되고, 인력 삭제 시 함께 삭제', async () => {
    const { store, reopen } = setup();
    await store.getState().init();
    store.getState().replaceDataset(createSampleDataset());
    const pid = store.getState().dataset.persons[0]!.id;
    store.getState().upsertExternal({
      id: 'ext-new',
      personId: pid,
      title: '외부',
      organization: '기관',
      role: 'member',
      start: '2026-01',
      end: '2026-03',
      rate: 5,
    });
    await store.getState().flush();
    expect((await reopen()).getState().dataset.externalParticipations.some((x) => x.id === 'ext-new')).toBe(true);

    store.getState().deletePerson(pid);
    await store.getState().flush();
    expect(
      (await reopen()).getState().dataset.externalParticipations.some((x) => x.personId === pid),
    ).toBe(false);
  });

  it('외부 과제 단독 삭제', async () => {
    const { store } = setup();
    await store.getState().init();
    store.getState().replaceDataset(createSampleDataset());
    const before = store.getState().dataset.externalParticipations.length;
    const id = store.getState().dataset.externalParticipations[0]!.id;
    store.getState().deleteExternal(id);
    expect(store.getState().dataset.externalParticipations).toHaveLength(before - 1);
  });
});
