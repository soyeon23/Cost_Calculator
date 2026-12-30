import type {
  Assignment,
  Dataset,
  ExternalParticipation,
  Person,
  Project,
  RulePreset,
  SalaryComponents,
  SalaryRecord,
} from '../../src/domain/types';
import { DEFAULT_PRESET } from '../../src/rules';

export function salary(baseSalary: number, extra: Partial<SalaryComponents> = {}): SalaryComponents {
  return {
    baseSalary,
    allowances: 0,
    bonus: 0,
    insuranceEmployer: 0,
    severanceReserve: 0,
    include: { allowances: true, bonus: true, insuranceEmployer: true, severanceReserve: true },
    ...extra,
  };
}

/** 연도별 급여 표기 → 급여 이력 (각 연도 1월부터 적용) */
export function yearly(byYear: Record<number, SalaryComponents>): SalaryRecord[] {
  return Object.entries(byYear)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([year, components]) => ({ effectiveFrom: `${year}-01`, components }));
}

/** salaryByYear는 테스트 작성 편의용 표기: yearly()로 salaryHistory에 합쳐진다 */
export function person(
  overrides: Partial<Person> & Pick<Person, 'id'> & { salaryByYear?: Record<number, SalaryComponents> },
): Person {
  const { salaryByYear, ...rest } = overrides;
  return {
    name: overrides.id,
    position: '연구원',
    hireDate: '2020-01-01',
    leaves: [],
    ...rest,
    salaryHistory: [...(rest.salaryHistory ?? []), ...(salaryByYear ? yearly(salaryByYear) : [])],
  };
}

export function project(overrides: Partial<Project> & Pick<Project, 'id'>): Project {
  return {
    code: `RS-${overrides.id}`,
    name: overrides.id,
    agency: '전담기관',
    periods: [{ year: 1, start: '2026-01', end: '2027-12' }],
    rulePresetId: 'default',
    projectType: 'rnd',
    countsTowardLimit: true,
    ...overrides,
  };
}

let seq = 0;
export function assignment(overrides: Partial<Assignment> & Pick<Assignment, 'personId' | 'projectId'>): Assignment {
  return {
    id: `a${++seq}`,
    role: 'member',
    start: '2026-01',
    end: '2026-12',
    rate: 100,
    fundSource: 'inKind',
    ...overrides,
  };
}

let extSeq = 0;
export function external(
  overrides: Partial<ExternalParticipation> & Pick<ExternalParticipation, 'personId'>,
): ExternalParticipation {
  return {
    id: `x${++extSeq}`,
    title: '외부 과제',
    organization: '외부 기관',
    role: 'member',
    start: '2026-01',
    end: '2026-12',
    rate: 10,
    ...overrides,
  };
}

export function dataset(parts: Partial<Omit<Dataset, 'version'>>): Dataset {
  return {
    version: 10,
    company: { size: 'sme', specialistRegistered: false },
    persons: [],
    projects: [],
    assignments: [],
    externalParticipations: [],
    presets: [DEFAULT_PRESET],
    ...parts,
  };
}

export function preset(overrides: Partial<RulePreset> & Pick<RulePreset, 'id'>): RulePreset {
  return { ...DEFAULT_PRESET, label: overrides.id, ...overrides };
}
