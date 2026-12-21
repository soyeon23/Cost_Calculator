import type { Assignment, Dataset, Person, Project, RulePreset, SalaryComponents } from '../../src/domain/types';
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

export function person(overrides: Partial<Person> & Pick<Person, 'id'>): Person {
  return {
    name: overrides.id,
    position: '연구원',
    hireDate: '2020-01-01',
    hireType: 'existing',
    salaryByYear: {},
    ...overrides,
  };
}

export function project(overrides: Partial<Project> & Pick<Project, 'id'>): Project {
  return {
    code: `RS-${overrides.id}`,
    name: overrides.id,
    agency: '전담기관',
    periods: [{ year: 1, start: '2026-01', end: '2027-12' }],
    rulePresetId: 'default',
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
    ...overrides,
  };
}

export function dataset(parts: Partial<Omit<Dataset, 'version'>>): Dataset {
  return {
    version: 1,
    persons: [],
    projects: [],
    assignments: [],
    presets: [DEFAULT_PRESET],
    ...parts,
  };
}

export function preset(overrides: Partial<RulePreset> & Pick<RulePreset, 'id'>): RulePreset {
  return { ...DEFAULT_PRESET, label: overrides.id, ...overrides };
}
