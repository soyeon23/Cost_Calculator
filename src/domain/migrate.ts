/**
 * 저장·백업 데이터의 버전 변환 (순수 함수, 원본 불변). 버전을 하나씩 차례로 올린다.
 *
 * version 1 → 2
 * - Person.salaryByYear { "2026": 급여 } → salaryHistory [{ effectiveFrom: "2026-01", components: 급여 }] (오름차순)
 * - Person.leaves 없음 → []
 * - Project.projectType 없음 → 'rnd', countsTowardLimit 없음 → true
 * - externalParticipations 없음 → []
 *
 * version 2 → 3
 * - RulePreset.salaryStaleMonths 없음 → 기본 프리셋(default.json) 값
 *
 * version 3 → 4
 * - RulePreset.insuranceEmployerRate 없음 → 기본 프리셋(default.json) 값
 *
 * version 4 → 5 (D35)
 * - Person.hireType 삭제. 배정의 재원(fundSource)으로 옮긴다:
 *   재원 미지정 배정은 기존 → 현물(inKind), 신규 → 현금-신규채용(cashNewHire)
 *   재원을 직접 '현물'로 지정한 배정 → 현물
 *   재원을 직접 '현금'으로 지정한 배정 → 신규 인력이면 현금-신규채용, 기존 인력이면 현금-중앙행정기관 인정(cashMinistry)
 *   + 변환 안내 '재원 확인 필요' (기존 인력을 신규채용으로 바꾸지 않음)
 * - company 없음 → { size: 'sme', specialistRegistered: false }
 *
 * version 5 → 6 (D41)
 * - 선택 항목 추가만(과제 사업명·단계·협약 기준, 회사명): 버전 번호만 올림.
 *   버전을 올린 이유: 이전 앱이 새 백업을 읽으면 모르는 항목(협약 기준)을 조용히 버리므로, '지원하지 않는 버전'으로 거절하게 함
 *
 * version 6 → 7 (D44)
 * - 선택 항목 추가만(추가 과제 여력의 가상 과제 capacityScenarios): 버전 번호만 올림. 이유는 5 → 6과 같음
 *
 * version 7 → 8 (D40·D46)
 * - 선택 항목 추가만(확인 필요 연차, 재원별 협약 인건비): 버전 번호만 올림. 기존 연차·한도 값은 바꾸지 않음. 이유는 5 → 6과 같음
 *
 * version 8 → 9 (D84)
 * - 검토안의 사람별 최대 참여율(maxRates)을 지움. 새 '배정 참여율'(fixedRates)은 상한이 아니라 고정값이라 옮기지 않음.
 *   지운 값이 있던 검토안에는 capsRemoved를 남겨, 처음 열 때 한 번 안내하게 함
 *
 * version 9 → 10 (D102)
 * - 선택 항목 추가만(사람의 '연구 인력' 체크 researcher): 버전 번호만 올림. 값이 없으면 켬이라 기존 인원은 전원 켬. 이유는 5 → 6과 같음
 *
 * 형식이 예상과 다르면 손대지 않고 넘겨, 이후 스키마 검증이 오류로 보고하게 한다.
 */
import defaultPreset from '../rules/presets/default.json';

export const CURRENT_DATASET_VERSION = 10;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function migratePersonV1(p: unknown): unknown {
  if (!isObj(p)) return p;
  const { salaryByYear, ...rest } = p;
  const out: Obj = { ...rest };
  if (!('salaryHistory' in p) && isObj(salaryByYear)) {
    out.salaryHistory = Object.entries(salaryByYear)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([year, components]) => ({ effectiveFrom: `${year}-01`, components }));
  } else if (salaryByYear !== undefined) {
    out.salaryByYear = salaryByYear;
  }
  if (!('leaves' in p)) out.leaves = [];
  return out;
}

function migrateProjectV1(p: unknown): unknown {
  if (!isObj(p)) return p;
  return { projectType: 'rnd', countsTowardLimit: true, ...p };
}

function v1to2(d: Obj): Obj {
  return {
    ...d,
    version: 2,
    persons: Array.isArray(d.persons) ? d.persons.map(migratePersonV1) : d.persons,
    projects: Array.isArray(d.projects) ? d.projects.map(migrateProjectV1) : d.projects,
    externalParticipations: d.externalParticipations ?? [],
  };
}

function v2to3(d: Obj): Obj {
  return {
    ...d,
    version: 3,
    presets: Array.isArray(d.presets)
      ? d.presets.map((p) => (isObj(p) ? { salaryStaleMonths: defaultPreset.salaryStaleMonths, ...p } : p))
      : d.presets,
  };
}

function v3to4(d: Obj): Obj {
  return {
    ...d,
    version: 4,
    presets: Array.isArray(d.presets)
      ? d.presets.map((p) => (isObj(p) ? { insuranceEmployerRate: defaultPreset.insuranceEmployerRate, ...p } : p))
      : d.presets,
  };
}

function v4to5(d: Obj, notes: string[]): Obj {
  const persons = Array.isArray(d.persons) ? d.persons : [];
  const hireType = new Map<unknown, unknown>(persons.filter(isObj).map((p) => [p.id, p.hireType]));
  const names = new Map<unknown, unknown>(persons.filter(isObj).map((p) => [p.id, p.name]));
  const projectNames = new Map<unknown, unknown>(
    (Array.isArray(d.projects) ? d.projects : []).filter(isObj).map((p) => [p.id, p.name]),
  );
  const assignments = Array.isArray(d.assignments)
    ? d.assignments.map((a) => {
        if (!isObj(a) || 'fundSource' in a) return a;
        const { fundType, ...rest } = a;
        const isNew = hireType.get(a.personId) === 'new';
        let fundSource: string;
        if (fundType === 'inKind') fundSource = 'inKind';
        else if (fundType === 'cash') {
          fundSource = isNew ? 'cashNewHire' : 'cashMinistry';
          if (!isNew)
            notes.push(
              `재원 확인 필요: ${String(names.get(a.personId) ?? a.personId)} · ${String(projectNames.get(a.projectId) ?? a.projectId)} 배정의 '현금'을 '현금-중앙행정기관 인정'으로 옮김`,
            );
        } else fundSource = isNew ? 'cashNewHire' : 'inKind';
        return { ...rest, fundSource };
      })
    : d.assignments;
  return {
    ...d,
    version: 5,
    company: isObj(d.company) ? d.company : { size: 'sme', specialistRegistered: false },
    persons: Array.isArray(d.persons)
      ? d.persons.map((p) => {
          if (!isObj(p)) return p;
          const { hireType: _h, ...rest } = p;
          return rest;
        })
      : d.persons,
    assignments,
  };
}

const v5to6 = (d: Obj): Obj => ({ ...d, version: 6 });
const v6to7 = (d: Obj): Obj => ({ ...d, version: 7 });
const v7to8 = (d: Obj): Obj => ({ ...d, version: 8 });

function v8to9(d: Obj): Obj {
  if (!Array.isArray(d.capacityScenarios)) return { ...d, version: 9 };
  const capacityScenarios = d.capacityScenarios.map((s) => {
    if (!isObj(s) || !('maxRates' in s)) return s;
    const { maxRates, ...rest } = s;
    return isObj(maxRates) && Object.keys(maxRates).length > 0 ? { ...rest, capsRemoved: true } : rest;
  });
  return { ...d, version: 9, capacityScenarios };
}

const v9to10 = (d: Obj): Obj => ({ ...d, version: 10 });

const STEPS: Record<number, (d: Obj, notes: string[]) => Obj> = { 1: v1to2, 2: v2to3, 3: v3to4, 4: v4to5, 5: v5to6, 6: v6to7, 7: v7to8, 8: v8to9, 9: v9to10 };

export interface MigrationResult {
  value: unknown;
  /** 변환했으면 원래 버전 */
  migratedFrom?: number;
  /** 변환하면서 사용자 확인이 필요한 항목 (예: '재원 확인 필요') */
  notes?: string[];
}

export function migrateDataset(raw: unknown): MigrationResult {
  if (!isObj(raw) || typeof raw.version !== 'number' || !(raw.version in STEPS)) return { value: raw };
  const from = raw.version;
  const notes: string[] = [];
  let d: Obj = raw;
  while (typeof d.version === 'number' && d.version in STEPS) d = STEPS[d.version]!(d, notes);
  return { value: d, migratedFrom: from, ...(notes.length > 0 ? { notes } : {}) };
}
