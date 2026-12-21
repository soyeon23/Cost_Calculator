/**
 * 예시 데이터: 가상 인력 5명, 가상 과제 3개.
 * 인명·기관명·과제명은 모두 지어낸 것이며 실존 인물·기관과 무관하다.
 *
 * 의도한 상황 (tests/sample/sampleData.test.ts에서 확인)
 * - 연도 경계를 넘는 배정: 김가상·이예시의 과제 A 배정 (2026-04 ~ 2027-12)
 * - 참여율 합계 정확히 100%: 김가상 (과제 A 50% + 과제 B 50%, 2026-07 ~ 2027-06)
 * - 참여율 100% 초과 1명: 이예시 (과제 A 60% + 과제 C 50% = 110%, 2027-01 ~ 2027-03) → RATE_OVER 3건
 * - 한도가 비어 있는 연차 1개: 과제 B 2차년도 → CAP_NOT_SET 1건
 */
import type { Assignment, Dataset, Person, Project, SalaryComponents } from '../domain/types';
import { DEFAULT_PRESET } from '../rules';

/** 기본급으로 급여 구성 생성 (수당 6%, 상여 10%, 4대보험 기관부담 10%, 퇴직급여충당금 1/12) */
function salary(baseSalary: number, include: Partial<SalaryComponents['include']> = {}): SalaryComponents {
  const k = (n: number) => Math.round(n / 1000) * 1000;
  return {
    baseSalary,
    allowances: k(baseSalary * 0.06),
    bonus: k(baseSalary * 0.1),
    insuranceEmployer: k(baseSalary * 0.1),
    severanceReserve: k(baseSalary / 12),
    include: { allowances: true, bonus: true, insuranceEmployer: true, severanceReserve: true, ...include },
  };
}

const persons: Person[] = [
  {
    id: 'sample-p1',
    name: '김가상',
    position: '수석연구원',
    hireDate: '2015-03-02',
    hireType: 'existing',
    salaryByYear: { 2026: salary(60_000_000), 2027: salary(62_400_000) },
  },
  {
    id: 'sample-p2',
    name: '이예시',
    position: '책임연구원',
    hireDate: '2018-09-03',
    hireType: 'existing',
    salaryByYear: { 2026: salary(48_000_000), 2027: salary(49_900_000) },
  },
  {
    id: 'sample-p3',
    name: '박샘플',
    position: '연구원',
    hireDate: '2026-06-15',
    hireType: 'new',
    salaryByYear: {
      2026: salary(40_000_000, { bonus: false }),
      2027: salary(41_600_000),
      2028: salary(43_200_000),
    },
  },
  {
    id: 'sample-p4',
    name: '최테스트',
    position: '선임연구원',
    hireDate: '2012-01-02',
    hireType: 'existing',
    salaryByYear: { 2026: salary(55_000_000), 2027: salary(57_200_000) },
  },
  {
    id: 'sample-p5',
    name: '정임시',
    position: '연구원',
    hireDate: '2027-01-04',
    hireType: 'new',
    salaryByYear: { 2027: salary(38_000_000) },
  },
];

const projects: Project[] = [
  {
    id: 'sample-pj-a',
    code: 'EX-2026-A001',
    name: '예시 과제 A (가상 품질예측 AI)',
    agency: '가상산업기술진흥원',
    periods: [
      { year: 1, start: '2026-04', end: '2026-12' },
      { year: 2, start: '2027-01', end: '2027-12' },
    ],
    rulePresetId: DEFAULT_PRESET.id,
    laborCostCapByYear: { 1: 90_000_000, 2: 130_000_000 },
  },
  {
    id: 'sample-pj-b',
    code: 'EX-2026-B002',
    name: '예시 과제 B (가상 저전력 센서)',
    agency: '예시연구재단',
    periods: [
      { year: 1, start: '2026-07', end: '2027-06' },
      { year: 2, start: '2027-07', end: '2028-06' },
    ],
    rulePresetId: DEFAULT_PRESET.id,
    laborCostCapByYear: { 1: 160_000_000 }, // 2차년도 한도 비움 (의도)
    cashRatioMin: 10,
  },
  {
    id: 'sample-pj-c',
    code: 'EX-2027-C003',
    name: '예시 과제 C (가상 데이터 플랫폼)',
    agency: '샘플기술평가원',
    periods: [{ year: 1, start: '2027-01', end: '2027-12' }],
    rulePresetId: DEFAULT_PRESET.id,
    laborCostCapByYear: { 1: 150_000_000 },
  },
];

const assignments: Assignment[] = [
  // 김가상: 과제 A 50% + 과제 B 50% → 겹치는 달 정확히 100%
  { id: 'sample-a1', personId: 'sample-p1', projectId: 'sample-pj-a', role: 'PI', start: '2026-04', end: '2027-12', rate: 50 },
  { id: 'sample-a2', personId: 'sample-p1', projectId: 'sample-pj-b', role: 'member', start: '2026-07', end: '2027-06', rate: 50 },
  // 이예시: 과제 A 60% + 과제 C 50% → 2027-01 ~ 03 110% (초과)
  { id: 'sample-a3', personId: 'sample-p2', projectId: 'sample-pj-a', role: 'member', start: '2026-04', end: '2027-12', rate: 60 },
  { id: 'sample-a4', personId: 'sample-p2', projectId: 'sample-pj-c', role: 'member', start: '2027-01', end: '2027-03', rate: 50 },
  // 박샘플: 신규 채용(현금), 입사월 다음 달부터
  { id: 'sample-a5', personId: 'sample-p3', projectId: 'sample-pj-b', role: 'member', start: '2026-07', end: '2028-06', rate: 100 },
  // 최테스트: 과제 B 책임 30% + 과제 C 40%
  { id: 'sample-a6', personId: 'sample-p4', projectId: 'sample-pj-b', role: 'PI', start: '2026-07', end: '2027-06', rate: 30 },
  { id: 'sample-a7', personId: 'sample-p4', projectId: 'sample-pj-c', role: 'member', start: '2027-01', end: '2027-12', rate: 40 },
  // 정임시: 신규 채용(현금), 과제 C 책임
  { id: 'sample-a8', personId: 'sample-p5', projectId: 'sample-pj-c', role: 'PI', start: '2027-01', end: '2027-12', rate: 100 },
];

export function createSampleDataset(): Dataset {
  // 호출할 때마다 새 객체 (상태 공유 방지)
  return structuredClone({ version: 1, persons, projects, assignments, presets: [DEFAULT_PRESET] });
}
