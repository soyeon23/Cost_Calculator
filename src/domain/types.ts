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

/** 빠른 추가 시 자동 추정할 수 있는 급여 항목 */
export type EstimatedField = 'insuranceEmployer' | 'severanceReserve';

/** 급여 이력 1건: effectiveFrom 월부터 다음 이력 전까지 적용 */
export interface SalaryRecord {
  effectiveFrom: YearMonth;
  /** 연간 금액 */
  components: SalaryComponents;
  /** 자동 추정값으로 들어간 항목 (사용자가 직접 고치면 빠짐). ESTIMATED_INPUT(info) 대상 */
  estimated?: EstimatedField[];
}

export type LeaveType = '육아휴직' | '병가' | '기타';

/** 휴직 기간 (월 단위, 양끝 포함) */
export interface Leave {
  start: YearMonth;
  end: YearMonth;
  type: LeaveType;
}

export interface Person {
  id: string;
  name: string;
  position: string;
  /** YYYY-MM-DD */
  hireDate: string;
  /** YYYY-MM-DD. 퇴사월까지 계상 */
  resignDate?: string;
  /** 기존 인력(현물) / 신규 채용(현금) */
  hireType: HireType;
  /** 입사일이 기본값으로 들어감 (직접 입력 전까지 ESTIMATED_INPUT 대상) */
  hireDateEstimated?: boolean;
  /** 급여 이력. 각 월에는 그 월 이전(같은 달 포함)에 시작된 가장 최근 이력 적용 */
  salaryHistory: SalaryRecord[];
  leaves: Leave[];
}

export interface ProjectPeriod {
  /** 연차 (1, 2, 3 ...) */
  year: number;
  start: YearMonth;
  end: YearMonth;
}

export type ProjectType = 'rnd' | 'voucher' | 'other';

export interface Project {
  id: string;
  code: string;
  name: string;
  agency: string;
  periods: ProjectPeriod[];
  rulePresetId: string;
  projectType: ProjectType;
  /** 3책5공(동시수행·책임자 과제 수) 산입 여부. false여도 참여율 합계에는 포함 */
  countsTowardLimit: boolean;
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

/** 다른 기관 과제 참여 (금액 계산 없음, 참여율·과제 수 검증에만 사용) */
export interface ExternalParticipation {
  id: string;
  personId: string;
  title: string;
  organization: string;
  role: Role;
  start: YearMonth;
  end: YearMonth;
  rate: number;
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
  /** 적용 중인 급여의 시작월이 이 개월 수 이상 지나면 SALARY_STALE(info) */
  salaryStaleMonths: number;
  /** 4대보험 기관부담 추정 요율(0~1). 빠른 추가 인력의 추정값에만 사용 */
  insuranceEmployerRate: number;
}

/** 앱 전체 데이터 (백업 JSON 단위) */
export interface Dataset {
  version: 4;
  persons: Person[];
  projects: Project[];
  assignments: Assignment[];
  externalParticipations: ExternalParticipation[];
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
  | 'CAP_NOT_SET'
  | 'AFTER_RESIGN'
  | 'ON_LEAVE'
  | 'ZERO_RATE'
  | 'SALARY_STALE'
  | 'ESTIMATED_INPUT';

export interface Issue {
  level: IssueLevel;
  code: IssueCode;
  message: string;
  personId?: string;
  projectId?: string;
  assignmentId?: string;
  externalId?: string;
  month?: YearMonth;
  /** 기간형 알림의 종료월 (month ~ monthEnd) */
  monthEnd?: YearMonth;
  /** 관련 급여 이력의 적용 시작월 */
  salaryFrom?: YearMonth;
  /** 과제 연차 (연차별 한도 위반 등) */
  projectYear?: number;
}
