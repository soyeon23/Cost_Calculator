import { describe, expect, it } from 'vitest';
import { CURRENT_DATASET_VERSION, migrateDataset } from '../../src/domain/migrate';
import { parseBackupJson, parseBackupValue, serializeBackup } from '../../src/io/backup';
import { createSampleDataset } from '../../src/sample/sampleData';
import { salary } from '../engine/fixtures';
import type { CapacityScenario } from '../../src/domain/types';

/** M2 시점(version 1) 백업 형식 */
const v1 = {
  version: 1,
  persons: [
    {
      id: 'p1',
      name: '가',
      position: '연구원',
      hireDate: '2020-01-01',
      hireType: 'existing',
      salaryByYear: { 2027: salary(24_000_000), 2026: salary(12_000_000) },
    },
  ],
  projects: [
    {
      id: 'pj',
      code: 'X',
      name: '과제',
      agency: '기관',
      periods: [{ year: 1, start: '2026-01', end: '2027-12' }],
      rulePresetId: 'default',
    },
  ],
  assignments: [{ id: 'a', personId: 'p1', projectId: 'pj', role: 'member', start: '2026-01', end: '2027-12', rate: 50 }],
  presets: [],
};

describe('version 1 → 2 자동 변환', () => {
  it('salaryByYear → salaryHistory (effectiveFrom = YYYY-01, 오름차순)', () => {
    const r = parseBackupValue(v1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.version).toBe(CURRENT_DATASET_VERSION);
    expect(r.migratedFrom).toBe(1);
    expect(r.data.persons[0]!.salaryHistory).toEqual([
      { effectiveFrom: '2026-01', components: salary(12_000_000) },
      { effectiveFrom: '2027-01', components: salary(24_000_000) },
    ]);
    expect(r.data.persons[0]).not.toHaveProperty('salaryByYear');
    expect(r.data.persons[0]!.leaves).toEqual([]);
  });

  it('과제 유형 rnd, 3책5공 산입, 외부 참여 과제 빈 목록으로 채움', () => {
    const r = parseBackupValue(v1);
    if (!r.ok) throw new Error(r.errors.join());
    expect(r.data.projects[0]).toMatchObject({ projectType: 'rnd', countsTowardLimit: true });
    expect(r.data.externalParticipations).toEqual([]);
  });

  it('JSON 문자열 백업도 변환', () => {
    expect(parseBackupJson(JSON.stringify(v1)).ok).toBe(true);
  });

  it('원본 객체를 변경하지 않음', () => {
    const copy = structuredClone(v1);
    migrateDataset(copy);
    expect(copy).toEqual(v1);
  });

  it('현재 버전은 변환하지 않음 (migratedFrom 없음)', () => {
    const r = parseBackupValue(v1);
    if (!r.ok) throw new Error();
    const again = parseBackupValue(r.data);
    expect(again.ok && again.migratedFrom).toBe(undefined);
  });

  it('잘못된 연도 키는 변환 후 형식 오류로 보고 (예외 없음)', () => {
    const bad = structuredClone(v1) as { persons: { salaryByYear: Record<string, unknown> }[] };
    bad.persons[0]!.salaryByYear = { abc: salary(1) };
    const r = parseBackupValue(bad);
    expect(r.ok).toBe(false);
  });
});

describe('새 필드 검증', () => {
  const base = parseBackupValue(v1);
  if (!base.ok) throw new Error();
  const valid = base.data;
  const withPerson = (patch: object) => ({ ...valid, persons: [{ ...valid.persons[0], ...patch }] });

  it.each([
    ['퇴사일이 입사일보다 앞섬', withPerson({ resignDate: '2019-12-31' })],
    ['퇴사일 형식 오류', withPerson({ resignDate: '2026-13-01' })],
    [
      '같은 적용 시작월 중복',
      withPerson({
        salaryHistory: [
          { effectiveFrom: '2026-01', components: salary(1) },
          { effectiveFrom: '2026-01', components: salary(2) },
        ],
      }),
    ],
    ['휴직 시작 > 종료', withPerson({ leaves: [{ start: '2026-05', end: '2026-01', type: '병가' }] })],
    ['휴직 유형 오류', withPerson({ leaves: [{ start: '2026-01', end: '2026-02', type: '연차' }] })],
    ['과제 유형 오류', { ...valid, projects: [{ ...valid.projects[0], projectType: 'x' }] }],
    [
      '외부 과제의 없는 인력 참조',
      {
        ...valid,
        externalParticipations: [
          { id: 'x', personId: 'nobody', title: 't', organization: 'o', role: 'member', start: '2026-01', end: '2026-02', rate: 10 },
        ],
      },
    ],
    [
      '외부 과제 참여율 범위 초과',
      {
        ...valid,
        externalParticipations: [
          { id: 'x', personId: 'p1', title: 't', organization: 'o', role: 'member', start: '2026-01', end: '2026-02', rate: 101 },
        ],
      },
    ],
  ])('%s → 거부', (_label, value) => {
    expect(parseBackupValue(value).ok).toBe(false);
  });
});

describe('version 2 → 3 자동 변환', () => {
  it('프리셋에 salaryStaleMonths가 없으면 기본 프리셋 값으로 채움', () => {
    const v1r = parseBackupValue(v1);
    if (!v1r.ok) throw new Error();
    const v2 = {
      ...v1r.data,
      version: 2,
      presets: [{ id: 'default', label: '기본', maxTotalRate: 100, maxConcurrentProjects: 5, maxPIProjects: 3, rounding: { unit: 1000, mode: 'floor' } }],
    };
    const r = parseBackupValue(v2);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.migratedFrom).toBe(2);
    expect(r.data.version).toBe(CURRENT_DATASET_VERSION);
    expect(r.data.presets[0]!.salaryStaleMonths).toBe(12);
  });

  it('이미 값이 있으면 유지', () => {
    const v1r = parseBackupValue(v1);
    if (!v1r.ok) throw new Error();
    const v2 = { ...v1r.data, version: 2, presets: [{ ...v1r.data.presets[0], id: 'x', label: 'x', maxTotalRate: 100, maxConcurrentProjects: 5, maxPIProjects: 3, rounding: { unit: 1, mode: 'floor' }, salaryStaleMonths: 6 }] };
    const r = parseBackupValue(v2);
    expect(r.ok && r.data.presets[0]!.salaryStaleMonths).toBe(6);
  });
});

describe('version 3 → 4 자동 변환', () => {
  const v3 = () => {
    const r = parseBackupValue(v1);
    if (!r.ok) throw new Error();
    const presets = [
      { id: 'default', label: '기본', maxTotalRate: 100, maxConcurrentProjects: 5, maxPIProjects: 3, rounding: { unit: 1000, mode: 'floor' }, salaryStaleMonths: 12 },
    ];
    return { ...r.data, version: 3, presets };
  };

  it('프리셋에 insuranceEmployerRate가 없으면 기본 프리셋 값(0.105)으로 채움', () => {
    const r = parseBackupValue(v3());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.migratedFrom).toBe(3);
    expect(r.data.version).toBe(CURRENT_DATASET_VERSION);
    expect(r.data.presets[0]!.insuranceEmployerRate).toBe(0.105);
  });

  it('이미 값이 있으면 유지', () => {
    const d = v3();
    const r = parseBackupValue({ ...d, presets: [{ ...d.presets[0], insuranceEmployerRate: 0.09 }] });
    expect(r.ok && r.data.presets[0]!.insuranceEmployerRate).toBe(0.09);
  });

  it('version 1에서도 1→2→3→4→5로 이어서 변환', () => {
    const old = { ...v1, presets: [{ id: 'default', label: '기본', maxTotalRate: 100, maxConcurrentProjects: 5, maxPIProjects: 3, rounding: { unit: 1000, mode: 'floor' } }] };
    const r = parseBackupValue(old);
    expect(r.ok && [r.migratedFrom, r.data.version, r.data.presets[0]!.salaryStaleMonths, r.data.presets[0]!.insuranceEmployerRate]).toEqual([1, CURRENT_DATASET_VERSION, 12, 0.105]);
  });

  it('요율이 0~1 밖이면 거부', () => {
    const d = v3();
    for (const bad of [-0.1, 1.5, '0.1']) {
      expect(parseBackupValue({ ...d, presets: [{ ...d.presets[0], insuranceEmployerRate: bad }] }).ok).toBe(false);
    }
  });
});

describe('version 4 → 5 자동 변환 (D35: 사람별 고용 구분 → 배정별 재원)', () => {
  const v4 = {
    version: 4,
    persons: [
      { id: 'old', name: '기존', position: '', hireDate: '2020-01-01', hireType: 'existing', salaryHistory: [], leaves: [] },
      { id: 'new', name: '신규', position: '', hireDate: '2026-02-01', hireType: 'new', salaryHistory: [], leaves: [] },
    ],
    projects: [{ id: 'pj', code: 'X', name: '과제', agency: '', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], rulePresetId: 'default', projectType: 'rnd', countsTowardLimit: true }],
    assignments: [
      { id: 'a1', personId: 'old', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 10 },
      { id: 'a2', personId: 'new', projectId: 'pj', role: 'member', start: '2026-02', end: '2026-12', rate: 20 },
      { id: 'a3', personId: 'old', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 30, fundType: 'cash' },
      { id: 'a4', personId: 'new', projectId: 'pj', role: 'member', start: '2026-02', end: '2026-12', rate: 40, fundType: 'cash' },
      { id: 'a5', personId: 'new', projectId: 'pj', role: 'member', start: '2026-02', end: '2026-12', rate: 5, fundType: 'inKind' },
    ],
    externalParticipations: [],
    presets: [],
  };

  it('재원: 미지정 기존 → 현물, 미지정 신규 → 현금-신규채용, 현금 지정 기존 → 현금-중앙행정기관 인정, 현금 지정 신규 → 현금-신규채용, 현물 지정 → 현물', () => {
    const r = parseBackupValue(v4);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.version).toBe(CURRENT_DATASET_VERSION);
    expect(r.migratedFrom).toBe(4);
    expect(r.data.assignments.map((a) => [a.id, a.fundSource])).toEqual([
      ['a1', 'inKind'],
      ['a2', 'cashNewHire'],
      ['a3', 'cashMinistry'],
      ['a4', 'cashNewHire'],
      ['a5', 'inKind'],
    ]);
    expect(r.data.assignments.some((a) => 'fundType' in a)).toBe(false);
    expect(r.data.persons.some((p) => 'hireType' in p)).toBe(false);
  });

  it('기존 인력의 현금 배정은 변환 안내에 \'재원 확인 필요\' (신규채용으로 바꾸지 않음)', () => {
    const r = parseBackupValue(v4);
    expect(r.ok && r.notes).toEqual(["재원 확인 필요: 기존 · 과제 배정의 '현금'을 '현금-중앙행정기관 인정'으로 옮김"]);
  });

  it('회사 설정 기본값: 중소기업, 전문연구사업자 신고 안 함', () => {
    const r = parseBackupValue(v4);
    expect(r.ok && r.data.company).toEqual({ size: 'sme', specialistRegistered: false });
  });

  it('현금·현물 합계는 변환 전 규칙과 같음 (현금 = 신규 미지정 + 현금 지정)', () => {
    const r = parseBackupValue(v4);
    if (!r.ok) throw new Error();
    const cash = r.data.assignments.filter((a) => a.fundSource !== 'inKind').map((a) => a.id);
    expect(cash).toEqual(['a2', 'a3', 'a4']);
  });

  it('migrateDataset 결과에 원본은 그대로 (불변)', () => {
    const before = JSON.stringify(v4);
    migrateDataset(v4);
    expect(JSON.stringify(v4)).toBe(before);
  });
});

describe('version 5 → 6 자동 변환 (D41: 사업명·단계·협약 기준·회사명 추가)', () => {
  const v5 = () => ({ ...JSON.parse(JSON.stringify(createSampleDataset())), version: 5 });

  it('버전 번호만 바뀌고 나머지는 그대로', () => {
    const r = parseBackupValue(v5());
    expect(r.ok && [r.migratedFrom, r.data.version]).toEqual([5, CURRENT_DATASET_VERSION]);
    expect(r.ok && { ...r.data, version: 5 }).toEqual(v5());
  });

  it('새 선택 항목을 읽고, 잘못된 값은 오류', () => {
    const base = createSampleDataset();
    const pj = base.projects[0]!;
    const withNew = {
      ...base,
      company: { ...base.company, name: '주식회사 가상' },
      projects: [
        {
          ...pj,
          businessName: '가상 기술개발사업',
          stages: [{ name: '1단계', fromYear: 1, toYear: 1 }],
          agreements: [
            {
              id: 'ag1',
              savedAt: '2026-12-22T10:00',
              label: '최초 협약',
              periods: pj.periods,
              cells: [{ projectYear: 1, fundSource: 'inKind', amount: 1_000_000 }],
              rows: [
                { personId: 'gone', name: '가상', position: '선임', projectYear: 1, fundSource: 'inKind', annualSalary: 48_000_000, start: '2026-04', end: '2026-12', months: 9, rate: 30, amount: 1_000_000 },
              ],
            },
          ],
        },
        ...base.projects.slice(1),
      ],
    };
    const ok = parseBackupValue(withNew);
    expect(ok.ok).toBe(true);
    // 협약 기준 행의 인력은 지금 없어도 됨 (저장 시점 고정값)
    expect(ok.ok && ok.data.projects[0]!.agreements![0]!.rows[0]!.personId).toBe('gone');

    const overlap = { ...withNew, projects: [{ ...withNew.projects[0]!, stages: [{ name: '1단계', fromYear: 1, toYear: 2 }, { name: '2단계', fromYear: 2, toYear: 2 }] }, ...withNew.projects.slice(1)] };
    const bad = parseBackupValue(overlap);
    expect(!bad.ok && bad.errors.join(' ')).toContain('단계의 연차 범위가 겹칩니다');

    const missingYear = { ...withNew, projects: [{ ...withNew.projects[0]!, stages: [{ name: '1단계', fromYear: 1, toYear: 9 }] }, ...withNew.projects.slice(1)] };
    const bad2 = parseBackupValue(missingYear);
    expect(!bad2.ok && bad2.errors.join(' ')).toContain("단계 '1단계'에 없는 연차 (9차년도)");
  });

  it('지원하지 않는 버전(최신 + 1)은 거절 (이전 앱이 새 데이터를 조용히 버리지 않게 하는 것과 같은 원리)', () => {
    const r = parseBackupValue({ ...createSampleDataset(), version: CURRENT_DATASET_VERSION + 1 });
    expect(!r.ok && r.errors.join(' ')).toContain('지원하지 않는 데이터 버전');
  });
});

describe('version 6 → 7 자동 변환 (D44: 추가 과제 여력의 가상 과제)', () => {
  const v6 = () => ({ ...JSON.parse(JSON.stringify(createSampleDataset())), version: 6 });
  const scenario: CapacityScenario = {
    id: 'cs1',
    name: '가상 신규 과제(검토)',
    start: '2027-01-01',
    end: '2027-06-30',
    countsTowardLimit: true,
    rulePresetId: 'default',
    announceDate: '2026-12-01',
    partialMonth: 'full',
    roundingOverride: { unit: 1, position: 'month' },
    personIds: ['gone-person'],
    piPersonId: 'gone-person',
    fixedRates: { 'gone-person': 20 },
    minRate: 5,
    targetCash: 15_000_000,
    targetInKind: 12_000_000,
    newHire: { monthlyPay: 3_500_000, hireDate: '2027-01-01', count: 1 },
    raise: { rate: 5, target: 'activeAtStart' },
    savedAt: '2026-12-22T10:00',
  };

  it('버전 번호만 바뀌고 나머지는 그대로', () => {
    const r = parseBackupValue(v6());
    expect(r.ok && [r.migratedFrom, r.data.version]).toEqual([6, CURRENT_DATASET_VERSION]);
    expect(r.ok && { ...r.data, version: 6 }).toEqual(v6());
  });

  it('가상 과제를 읽고 다시 백업해도 그대로 (사람 id는 참조 검사 안 함)', () => {
    const d = { ...createSampleDataset(), capacityScenarios: [scenario] };
    const r = parseBackupValue(d);
    expect(r.ok && r.data.capacityScenarios).toEqual([scenario]);
    const again = parseBackupJson(serializeBackup(r.ok ? r.data : d));
    expect(again.ok && again.data.capacityScenarios).toEqual([scenario]);
  });

  it('가상 과제의 잘못된 값은 오류', () => {
    const bad = (patch: object) => parseBackupValue({ ...createSampleDataset(), capacityScenarios: [{ ...scenario, ...patch }] });
    const msg = (r: ReturnType<typeof parseBackupValue>) => (!r.ok ? r.errors.join(' ') : '');
    expect(msg(bad({ start: '2027-07-01' }))).toContain('가상 과제 시작일이 종료일보다 늦습니다');
    expect(msg(bad({ name: '' }))).toContain('가상 과제명이 비어 있습니다');
    expect(msg(bad({ raise: { rate: 5, target: 'nobody' } }))).toContain('인상 대상');
    expect(msg(bad({ newHire: { monthlyPay: 3_500_000, hireDate: '2027-01', count: 0 } }))).toContain('인원 수는 1 이상');
    expect(bad({ fixedRates: { p: 120 } }).ok).toBe(true); // 최대를 넘는 값도 저장됨: 깎지 않고 화면에서 오류로 알림 (D84)
    expect(bad({ fixedRates: { p: -1 } }).ok).toBe(false);
  });
});

describe("version 9 → 10 자동 변환 (D102: '연구 인력' 체크)", () => {
  it('기존 인원은 전원 켬(값 없음), 버전 번호만 바뀜. 끈 사람은 다시 백업해도 그대로', () => {
    const v9 = { ...JSON.parse(JSON.stringify(createSampleDataset())), version: 9 };
    const r = parseBackupValue(v9);
    expect(r.ok && [r.migratedFrom, r.data.version]).toEqual([9, CURRENT_DATASET_VERSION]);
    expect(r.ok && { ...r.data, version: 9 }).toEqual(v9);
    expect(r.ok && r.data.persons.some((p) => p.researcher === false)).toBe(false);
    const d = createSampleDataset();
    const off = { ...d, persons: d.persons.map((p, i) => (i === 0 ? { ...p, researcher: false as const } : p)) };
    const again = parseBackupJson(serializeBackup(off));
    expect(again.ok && again.data).toEqual(off);
  });
});

describe('version 8 → 9 자동 변환 (D84: 사람별 최대 참여율 삭제)', () => {
  const old = (over: object) => ({ id: 'cs', name: '가상 검토안', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-22T10:00', margin: { personCap: 90, limitLast: true }, ...over });
  const v8 = (...capacityScenarios: object[]) => ({ ...JSON.parse(JSON.stringify(createSampleDataset())), version: 8, capacityScenarios });

  it('사람별 상한 값은 배정 참여율로 옮기지 않고 지운 뒤 안내 표시를 남김. 1인 상한 등 저장한 값은 그대로', () => {
    const r = parseBackupValue(v8(old({ maxRates: { p1: 30 } }), old({ id: 'b', maxRates: {} }), old({ id: 'c' })));
    expect(r.ok && [r.migratedFrom, r.data.version]).toEqual([8, CURRENT_DATASET_VERSION]);
    expect(r.ok && r.data.capacityScenarios).toEqual([old({ capsRemoved: true }), old({ id: 'b' }), old({ id: 'c' })]);
  });

  it('검토안이 없는 백업은 버전 번호만 바뀜', () => {
    const { capacityScenarios: _none, ...v } = v8();
    const r = parseBackupValue(v);
    expect(r.ok && { ...r.data, version: 8 }).toEqual(v);
  });
});
