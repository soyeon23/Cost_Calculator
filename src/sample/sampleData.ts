/**
 * 예시 데이터: 가상 인력 7명, 가상 과제 3개, 외부 참여 과제 1건.
 * 인명·기관명·과제명은 모두 지어낸 것이며 실존 인물·기관과 무관하다.
 *
 * 의도한 상황 (tests/sample/sampleData.test.ts에서 확인)
 * - 연도 경계를 넘는 배정: 김가상·이예시의 과제 A 배정 (2026-04 ~ 2027-12)
 * - 참여율 합계 정확히 100%: 김가상 (과제 A 50% + 과제 B 50%, 2026-07 ~ 2027-06)
 * - 참여율 100% 초과 1명: 이예시 (과제 A 60% + 과제 C 50% = 110%, 2027-01 ~ 2027-03) → RATE_OVER 3건
 * - 협약 인건비가 비어 있는 연차 1개: 과제 B 2차년도 → CAP_NOT_SET 1건
 * - 퇴사자: 한퇴사 (2027-03-31 퇴사, 배정도 2027-03까지 → 오류 없음)
 * - 연봉 인상자: 윤인상 (2027-04부터 인상된 급여 적용)
 * - 외부 참여 과제: 최테스트 (외부 20%, 금액 없이 참여율 검증에만 반영)
 * - 과제 C는 바우처 과제로 3책5공 미산입
 */
import type {
  Assignment,
  Dataset,
  ExternalParticipation,
  Person,
  Project,
  SalaryComponents,
  SalaryRecord,
} from '../domain/types';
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

/** [적용 시작월, 기본급, 포함 항목] 목록 → 급여 이력 */
function history(...rows: [string, number, Partial<SalaryComponents['include']>?][]): SalaryRecord[] {
  return rows.map(([effectiveFrom, base, include]) => ({ effectiveFrom, components: salary(base, include) }));
}

const persons: Person[] = [
  {
    id: 'sample-p1',
    name: '김가상',
    position: '수석연구원',
    hireDate: '2015-03-02',
    salaryHistory: history(['2026-01', 60_000_000], ['2027-01', 62_400_000]),
    leaves: [],
  },
  {
    id: 'sample-p2',
    name: '이예시',
    position: '책임연구원',
    hireDate: '2018-09-03',
    salaryHistory: history(['2026-01', 48_000_000], ['2027-01', 49_900_000]),
    leaves: [],
  },
  {
    id: 'sample-p3',
    name: '박샘플',
    position: '연구원',
    hireDate: '2026-06-15',
    // 입사월(2026-06)부터 급여 적용, 첫해 상여 제외
    salaryHistory: history(['2026-06', 40_000_000, { bonus: false }], ['2027-01', 41_600_000], ['2028-01', 43_200_000]),
    leaves: [],
  },
  {
    id: 'sample-p4',
    name: '최테스트',
    position: '선임연구원',
    hireDate: '2012-01-02',
    salaryHistory: history(['2026-01', 55_000_000], ['2027-01', 57_200_000]),
    leaves: [],
  },
  {
    id: 'sample-p5',
    name: '정임시',
    position: '연구원',
    hireDate: '2027-01-04',
    salaryHistory: history(['2027-01', 38_000_000]),
    leaves: [],
  },
  {
    id: 'sample-p6',
    name: '한퇴사',
    position: '선임연구원',
    hireDate: '2019-05-07',
    resignDate: '2027-03-31',
    salaryHistory: history(['2026-01', 50_000_000], ['2027-01', 51_500_000]),
    leaves: [],
  },
  {
    id: 'sample-p7',
    name: '윤인상',
    position: '책임연구원',
    hireDate: '2016-02-01',
    // 2027-04 연봉 인상
    salaryHistory: history(['2026-01', 52_000_000], ['2027-01', 54_000_000], ['2027-04', 59_000_000]),
    leaves: [],
  },
];

const projects: Project[] = [
  {
    id: 'sample-pj-a',
    announceDate: '2026-03-02', // 가상 공고일 (신규채용 인정 기간 판정용)
    code: 'EX-2026-A001',
    name: '예시 과제 A (가상 품질예측 AI)',
    businessName: '예시 AI 기술개발 사업',
    agency: '가상산업기술진흥원',
    ministry: '예시부',
    periods: [
      { year: 1, start: '2026-04', end: '2026-12' },
      { year: 2, start: '2027-01', end: '2027-12' },
    ],
    rulePresetId: DEFAULT_PRESET.id,
    projectType: 'rnd',
    countsTowardLimit: true,
    laborCostAgreedByYear: { 1: { cash: 0, inKind: 90_000_000 }, 2: { cash: 0, inKind: 130_000_000 } },
  },
  {
    id: 'sample-pj-b',
    announceDate: '2026-06-01', // 가상 공고일 (신규채용 인정 기간 판정용)
    code: 'EX-2026-B002',
    name: '예시 과제 B (가상 저전력 센서)',
    businessName: '예시 센서 기술개발 사업',
    agency: '예시연구재단',
    ministry: '예시부',
    periods: [
      { year: 1, start: '2026-07', end: '2027-06' },
      { year: 2, start: '2027-07', end: '2028-06' },
    ],
    rulePresetId: DEFAULT_PRESET.id,
    projectType: 'rnd',
    countsTowardLimit: true,
    laborCostAgreedByYear: { 1: { cash: 60_000_000, inKind: 100_000_000 } }, // 2차년도 협약 인건비 비움 (의도)
    cashRatioMin: 10,
  },
  {
    id: 'sample-pj-c',
    announceDate: '2026-12-01', // 가상 공고일 (신규채용 인정 기간 판정용)
    code: 'EX-2027-C003',
    name: '예시 과제 C (가상 데이터 플랫폼)',
    businessName: '예시 데이터 바우처 사업',
    agency: '샘플기술평가원',
    ministry: '예시부',
    periods: [{ year: 1, start: '2027-01', end: '2027-12' }],
    rulePresetId: DEFAULT_PRESET.id,
    projectType: 'voucher',
    countsTowardLimit: false,
    laborCostAgreedByYear: { 1: { cash: 60_000_000, inKind: 120_000_000 } },
  },
];

const assignments: Assignment[] = [
  // 김가상: 과제 A 50% + 과제 B 50% → 겹치는 달 정확히 100%
  { id: 'sample-a1', personId: 'sample-p1', projectId: 'sample-pj-a', role: 'PI', start: '2026-04', end: '2027-12', rate: 50, fundSource: 'inKind' },
  { id: 'sample-a2', personId: 'sample-p1', projectId: 'sample-pj-b', role: 'member', start: '2026-07', end: '2027-06', rate: 50, fundSource: 'inKind' },
  // 이예시: 과제 A 60% + 과제 C 50% → 2027-01 ~ 03 110% (초과)
  { id: 'sample-a3', personId: 'sample-p2', projectId: 'sample-pj-a', role: 'member', start: '2026-04', end: '2027-12', rate: 60, fundSource: 'inKind' },
  { id: 'sample-a4', personId: 'sample-p2', projectId: 'sample-pj-c', role: 'member', start: '2027-01', end: '2027-03', rate: 50, fundSource: 'inKind' },
  // 박샘플: 신규 채용(현금-신규채용, 공고일 6개월 전 이후 입사), 입사월 다음 달부터
  { id: 'sample-a5', personId: 'sample-p3', projectId: 'sample-pj-b', role: 'member', start: '2026-07', end: '2028-06', rate: 100, fundSource: 'cashNewHire' },
  // 최테스트: 과제 B 책임 30% + 과제 C 40%
  { id: 'sample-a6', personId: 'sample-p4', projectId: 'sample-pj-b', role: 'PI', start: '2026-07', end: '2027-06', rate: 30, fundSource: 'inKind' },
  { id: 'sample-a7', personId: 'sample-p4', projectId: 'sample-pj-c', role: 'member', start: '2027-01', end: '2027-12', rate: 40, fundSource: 'inKind' },
  // 정임시: 신규 채용(현금-신규채용), 과제 C 책임
  { id: 'sample-a8', personId: 'sample-p5', projectId: 'sample-pj-c', role: 'PI', start: '2027-01', end: '2027-12', rate: 100, fundSource: 'cashNewHire' },
  // 한퇴사: 퇴사월(2027-03)까지 배정
  { id: 'sample-a9', personId: 'sample-p6', projectId: 'sample-pj-a', role: 'member', start: '2026-04', end: '2027-03', rate: 40, fundSource: 'inKind' },
  // 윤인상: 2027-04 인상 전후 단가 전환
  { id: 'sample-a10', personId: 'sample-p7', projectId: 'sample-pj-c', role: 'member', start: '2027-01', end: '2027-12', rate: 50, fundSource: 'inKind' },
];

const externalParticipations: ExternalParticipation[] = [
  {
    id: 'sample-x1',
    personId: 'sample-p4',
    title: '가상 산학협력 과제',
    organization: '예시대학교 산학협력단',
    role: 'member',
    start: '2027-01',
    end: '2027-12',
    rate: 20,
  },
];

export function createSampleDataset(): Dataset {
  // 호출할 때마다 새 객체 (상태 공유 방지)
  return structuredClone({ version: 10, company: { size: 'sme', specialistRegistered: false, name: '예시 주식회사' }, persons, projects, assignments, externalParticipations, presets: [DEFAULT_PRESET] });
}
