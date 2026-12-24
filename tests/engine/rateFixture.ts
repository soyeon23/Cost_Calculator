/** 개편 4차 부록 데이터 (가상 인력 8명, 과제X·Y + 가상G·가상H의 다른 과제). 기준 시점 2026-12-23 */
import type { Assignment, Dataset, Person } from '../../src/domain/types';
import { openSalaryRecord } from '../../src/engine/estimate';
import { autoSpan } from '../../src/engine/yearRates';
import { assignment, dataset, person, project } from './fixtures';

export const TODAY = '2026-12-23';

const PERIOD_X = [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-12' },
];
const PERIOD_Y = [
  { year: 1, start: '2025-09', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-08' },
];
const LONG = [
  { year: 1, start: '2026-01', end: '2026-12' },
  { year: 2, start: '2027-01', end: '2027-12' },
  { year: 3, start: '2028-01', end: '2028-12' },
];

const projects = [
  project({ id: 'x', name: '과제X', periods: PERIOD_X }),
  project({ id: 'y', name: '과제Y', periods: PERIOD_Y }),
  ...['g1', 'g2', 'g3', 'h1'].map((id) => project({ id, name: `다른과제 ${id}`, periods: LONG })),
];

/** [이름, 과제 → 참여율, 책임 과제] */
const ROWS: [string, Record<string, number>, string[]?][] = [
  ['A', { x: 64, y: 35 }],
  ['B', { x: 30, y: 10 }],
  ['C', { y: 18 }],
  ['D', { x: 51, y: 26 }],
  ['E', {}],
  ['F', { x: 60, y: 15 }],
  ['G', { x: 20, y: 10, g1: 10, g2: 10, g3: 10 }],
  ['H', { x: 10, y: 10, h1: 10 }, ['x', 'y', 'h1']],
];

export function appendixData(over: { persons?: (p: Person) => Person } = {}): Dataset {
  const persons = ROWS.map(([n]) =>
    person({
      id: n,
      name: `가상${n}`,
      hireDate: n === 'C' ? '2026-04-10' : '2020-01-01',
      ...(n === 'B' ? { salaryHistory: [openSalaryRecord(48_000_000)] } : {}),
    }),
  ).map(over.persons ?? ((p) => p));
  const assignments: Assignment[] = ROWS.flatMap(([n, rates, pi = []]) =>
    Object.entries(rates).map(([projectId, rate]) => {
      const span = autoSpan(projects.find((p) => p.id === projectId)!, persons.find((p) => p.id === n)!)!;
      return assignment({ id: `${n}-${projectId}`, personId: n, projectId, rate, role: pi.includes(projectId) ? 'PI' : 'member', ...span, autoSpan: true });
    }),
  );
  return dataset({ persons, projects, assignments });
}
