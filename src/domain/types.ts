/** "2027-03" 형식의 연월 */
export type YearMonth = string;

export type HireType = 'existing' | 'new';
export type FundType = 'cash' | 'inKind';
export type Role = 'PI' | 'member';

export interface SalaryInclude {
  allowances: boolean;
  bonus: boolean;
  insuranceEmployer: boolean;
  severanceReserve: boolean;
}

/** 연간 급여 구성 (모든 금액은 원 단위 정수) */
export interface SalaryComponents {
  baseSalary: number;
  allowances: number;
  bonus: number;
  insuranceEmployer: number;
  severanceReserve: number;
  include: SalaryInclude;
}

export interface Person {
  id: string;
  name: string;
  position: string;
  /** YYYY-MM-DD */
  hireDate: string;
  /** 기존 인력(현물) / 신규 채용(현금) */
  hireType: HireType;
  /** 연도별 급여. JSON 키는 문자열("2027")이지만 숫자 인덱스로도 접근 가능 */
  salaryByYear: Record<number, SalaryComponents>;
}

export interface ProjectPeriod {
  /** 연차 (1, 2, 3 ...) */
  year: number;
  start: YearMonth;
  end: YearMonth;
}

export interface Project {
  id: string;
  code: string;
  name: string;
  agency: string;
  periods: ProjectPeriod[];
  rulePresetId: string;
  /** 연차별 인건비 한도(원). 키 = 연차(ProjectPeriod.year). 한도 검증의 기본 단위 */
  laborCostCapByYear?: Record<number, number>;
  /** 과제 전체 기간 인건비 한도(원, 선택) */
  laborCostCap?: number;
  /** 현금 부담 최소 비율(%, 0~100) */
  cashRatioMin?: number;
}

export interface Assignment {
  id: string;
  personId: string;
  projectId: string;
  role: Role;
  start: YearMonth;
  end: YearMonth;
  /** 참여율(%, 0~100, 소수점 둘째 자리까지 = basis point 정밀도) */
  rate: number;
  /** 미지정 시 hireType 기준 자동 (new → cash, existing → inKind) */
  fundType?: FundType;
}

export type RoundingMode = 'floor' | 'round' | 'ceil';

export interface RoundingRule {
  /** 반올림 단위(원). 1000 = 천 원 단위 */
  unit: number;
  mode: RoundingMode;
}

export interface RulePreset {
  id: string;
  label: string;
  maxTotalRate: number;
  maxConcurrentProjects: number;
  maxPIProjects: number;
  rounding: RoundingRule;
}

/** 앱 전체 데이터 (백업 JSON 단위) */
export interface Dataset {
  version: 1;
  persons: Person[];
  projects: Project[];
  assignments: Assignment[];
  presets: RulePreset[];
}

/** info: 위반은 아니지만 입력 누락 등을 알림. isComplete·경고 수에 영향 없음 */
export type IssueLevel = 'error' | 'warning' | 'info';

export type IssueCode =
  | 'RATE_OVER'
  | 'CONCURRENT_OVER'
  | 'PI_OVER'
  | 'OUT_OF_PERIOD'
  | 'BEFORE_HIRE'
  | 'NO_SALARY'
  | 'CAP_OVER'
  | 'CASH_RATIO'
  | 'CAP_NOT_SET';

export interface Issue {
  level: IssueLevel;
  code: IssueCode;
  message: string;
  personId?: string;
  projectId?: string;
  assignmentId?: string;
  month?: YearMonth;
  /** 과제 연차 (연차별 한도 위반 등) */
  projectYear?: number;
}
