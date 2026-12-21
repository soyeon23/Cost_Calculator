/**
 * 저장·백업 데이터의 버전 변환 (순수 함수, 원본 불변)
 *
 * version 1 → 2
 * - Person.salaryByYear { "2026": 급여 } → salaryHistory [{ effectiveFrom: "2026-01", components: 급여 }] (오름차순)
 * - Person.leaves 없음 → []
 * - Project.projectType 없음 → 'rnd', countsTowardLimit 없음 → true
 * - externalParticipations 없음 → []
 *
 * 형식이 예상과 다르면 손대지 않고 넘겨, 이후 스키마 검증이 오류로 보고하게 한다.
 */
export const CURRENT_DATASET_VERSION = 2;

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

function migrateV1(d: Obj): Obj {
  return {
    ...d,
    version: 2,
    persons: Array.isArray(d.persons) ? d.persons.map(migratePersonV1) : d.persons,
    projects: Array.isArray(d.projects) ? d.projects.map(migrateProjectV1) : d.projects,
    externalParticipations: d.externalParticipations ?? [],
  };
}

export interface MigrationResult {
  value: unknown;
  /** 변환했으면 원래 버전 */
  migratedFrom?: number;
}

export function migrateDataset(raw: unknown): MigrationResult {
  if (isObj(raw) && raw.version === 1) return { value: migrateV1(raw), migratedFrom: 1 };
  return { value: raw };
}
