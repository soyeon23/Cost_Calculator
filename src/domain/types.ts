/** "2027-03" 형식의 연월 */
export type YearMonth = string;

/** 현금 / 현물 (집계 구분) */
export type FundType = 'cash' | 'inKind';
/**
 * 배정별 재원 (고시 제65조④). 현금은 세 가지 근거로 나뉜다.
 * - inKind: 현물
 * - cashNewHire: 현금-신규채용 (제1호)
 * - cashSpecialist: 현금-전문연구사업자 (제2호)
 * - cashMinistry: 현금-중앙행정기관 인정 (제3~6호)
 */
export type FundSource = 'inKind' | 'cashNewHire' | 'cashSpecialist' | 'cashMinistry';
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
  /**
   * 적용 시작을 정하지 않은 연봉 (인원·참여율 표에서 넣은 값, D50). effectiveFrom 이전 달에도 앞선 이력이 없으면 이 연봉을 쓴다.
   * 언제부터의 급여인지 모르므로 급여 갱신 누락(SALARY_STALE)은 판정하지 않는다. 사람마다 1건까지
   */
  openStart?: true;
}

export type LeaveType = '출산전후휴가' | '육아휴직' | '병가' | '기타';

/**
 * 휴직 기간 (월 단위, 양끝 포함). 유형별 처리 (D36)
 * - 출산전후휴가: 계상 가능. 그 달은 monthlyPay(회사가 지급할 의무가 있는 월 금액, 고용보험 등 정부 지원분 제외)로 계산. 없으면 계상 제외 + LEAVE_PAY_MISSING
 * - 육아휴직: 직접비 계상 제외 + 간접비 안내 (PARENTAL_LEAVE_INDIRECT)
 * - 병가·기타: 계상 제외, 사내 규정 확인
 */
export interface Leave {
  start: YearMonth;
  end: YearMonth;
  type: LeaveType;
  /** 출산전후휴가만: 회사 지급 의무 월 금액(원) */
  monthlyPay?: number;
}

export interface Person {
  id: string;
  name: string;
  position: string;
  /** YYYY-MM-DD. 비우면 입사 전 판정을 하지 않고 HIRE_DATE_MISSING(info)으로 안내 (D50) */
  hireDate?: string;
  /** YYYY-MM-DD. 퇴사월까지 계상 */
  resignDate?: string;
  /** 입사일이 기본값으로 들어감 (직접 입력 전까지 ESTIMATED_INPUT 대상) */
  hireDateEstimated?: boolean;
  /** 연구책임자 가능 (신규 과제 검토의 책임자 후보 맨 위에 보임, D81) */
  piCapable?: true;
  /** 연구 인력 체크를 끈 사람만 false, 없으면 켬 ('연구 인력만 보기'에서 빠짐, D102). 계산·검토에는 영향 없음 */
  researcher?: false;
  /** 급여 이력. 각 월에는 그 월 이전(같은 달 포함)에 시작된 가장 최근 이력 적용 */
  salaryHistory: SalaryRecord[];
  leaves: Leave[];
}

export interface ProjectPeriod {
  /** 연차 (1, 2, 3 ...) */
  year: number;
  /** YYYY-MM 또는 YYYY-MM-DD (일 단위, D37) */
  start: YearMonth;
  end: YearMonth;
}

export type ProjectType = 'rnd' | 'voucher' | 'other';

export interface Project {
  id: string;
  code: string;
  name: string;
  /** 전문기관 (이전 이름: 전담기관). 내부 키는 이전 데이터와 같게 유지 (D48) */
  agency: string;
  /** 중앙행정기관 (선택, 예: 산업통상자원부, D48) */
  ministry?: string;
  periods: ProjectPeriod[];
  rulePresetId: string;
  projectType: ProjectType;
  /** 3책5공(동시수행·책임자 과제 수) 산입 여부. false여도 참여율 합계에는 포함 */
  countsTowardLimit: boolean;
  /** 최소 참여율(%, 사업 공고 기준). 한 사람의 참여율은 0%(불참) 또는 이 값 이상. 없으면 검사 안 함 (D99) */
  minRate?: number;
  /** 협약 인건비의 기존 합계(원, v7 이전의 연차별 한도). 키 = 연차. 재원별 값을 모두 넣으면 비교하지 않음 (D46) */
  laborCostCapByYear?: Record<number, number>;
  /** 연차별 협약 인건비(원), 재원별로 둘 다 선택. 키 = 연차(ProjectPeriod.year). 같은 재원의 계상액과 비교 (v8, D46) */
  laborCostAgreedByYear?: Record<number, { cash?: number; inKind?: number }>;
  /** 연차를 다시 나눠 기간이 바뀐 연차 중 협약 인건비를 아직 확인하지 않은 연차 (v8, D40) */
  laborCostReviewYears?: number[];
  /** 과제 전체 기간 인건비 한도(원, 선택) */
  laborCostCap?: number;
  /** 현금 부담 최소 비율(%, 0~100) */
  cashRatioMin?: number;
  /** 공고일 YYYY-MM-DD. 신규채용 현금 제안의 기준 (없으면 제안하지 않음) */
  announceDate?: string;
  /** 신규채용 인정 시작일 YYYY-MM-DD. 없으면 공고일 6개월 전 */
  newHireFrom?: string;
  /** 월 중 시작·종료 달 계산 방식 (D37). 없으면 'full'(한 달, 이전 데이터와 같은 결과). 새 과제는 'daily' */
  partialMonth?: PartialMonthMode;
  /** 과제별 금액 반올림 (D38): 단위(1 = 원, 1000 = 천 원) × 위치 × 방법(버림·반올림, 없으면 버림, D47). 없으면 프리셋 규칙 · 셀별 */
  roundingOverride?: { unit: number; position: RoundingPosition; mode?: 'floor' | 'round' };
  /** 계상 표기 방식 (D39): 구간별 분리(없음, 기본) / 최종 참여율(기간 가중 평균) */
  costMethod?: CostMethod;
  /** 최종 참여율 방식의 끝자리 조정 (키 = 연차): 목표 금액(원) 이하 최대가 되도록 조정 인원의 최종 참여율을 역산 */
  finalRateAdjust?: Record<number, { target: number; personId: string }>;
  /** 최종 참여율 방식의 현금·현물별 끝자리 조정 (키 = 연차, D96): 그 연차 재원 합계가 목표 금액(원)과 같아지도록 조정 인원의 금액을 정함. 같은 연차의 finalRateAdjust보다 먼저 */
  fundAdjust?: Record<number, { cash?: { target: number; personId: string }; inKind?: { target: number; personId: string } }>;
  /** 사업명 (별지 제3호서식 머리 표, D41) */
  businessName?: string;
  /** 단계 (별지 제3호서식 행 구성, D41). 없으면 단계 없는 과제 */
  stages?: ProjectStage[];
  /** 협약 기준 스냅샷 (저장 순서, 마지막 = 기준). 저장 시점의 계산 결과를 고정 (D41) */
  agreements?: AgreementSnapshot[];
}

/** 단계: 연차 범위 (날짜는 연차 기간에서 가져옴) */
export interface ProjectStage {
  name: string;
  fromYear: number;
  toYear: number;
}

/** 협약 기준의 구간 행 (당초·변경 비교표의 '당초'). 성명·직급·연봉은 저장 시점 값 */
export interface AgreementRow {
  personId: string;
  name: string;
  position: string;
  projectYear: number;
  fundSource: FundSource;
  /** 그 구간에 적용된 연간 금액(원) */
  annualSalary: number;
  start: string;
  end: string;
  /** 계상 개월 (예: 2.5) */
  months: number;
  /** 참여율 (%) */
  rate: number;
  /** 구간 행 금액(원, 과제 반올림 단위로 행마다 반올림한 값) */
  amount: number;
}

/** 협약 기준 스냅샷 */
export interface AgreementSnapshot {
  id: string;
  /** 저장 시각 YYYY-MM-DDTHH:mm (브라우저 시간) */
  savedAt: string;
  /** 예: '최초 협약', '1차 변경 승인' */
  label: string;
  /** 저장 시점의 연차 기간 */
  periods: ProjectPeriod[];
  /** 연차 × 재원별 금액(원, 계상표 셀 금액의 합) */
  cells: { projectYear: number; fundSource: FundSource; amount: number }[];
  rows: AgreementRow[];
  /** 저장 시점에 이 과제와 관련된 검증 오류 건수 (0이면 생략) */
  errorCount?: number;
}

export type CostMethod = 'segment' | 'finalRate';

/** 일할(일수 ÷ 그 달 일수) / 반월(0.5개월) / 한 달 */
export type PartialMonthMode = 'daily' | 'half' | 'full';

export interface Assignment {
  id: string;
  personId: string;
  projectId: string;
  role: Role;
  /** 참여 시작·종료: YYYY-MM 또는 YYYY-MM-DD (일 단위, D37) */
  start: YearMonth;
  end: YearMonth;
  /**
   * 참여율(%, 0~100, 소수점 둘째 자리까지 = basis point 정밀도).
   * null = 참여율 미정(D50): 금액을 계산하지 않고 참여율 합계에도 넣지 않지만 3책5공 과제 수에는 넣는다. 0 = 불참(과제 수 제외)
   */
  rate: number | null;
  /** 재원 (필수). 화면은 제안만 하고, 저장되는 값은 사용자가 확인한 값 */
  fundSource: FundSource;
  /** 연차별 참여율 칸에서 만든 배정의 연차 (D50). 과제 연차·입사일·퇴사일이 바뀌면 기간을 다시 맞춘다. 직접 정한 기간에는 없음 */
  autoYear?: number;
  /** 총 사업기간 참여율 칸에서 만든 배정 (개편 4차, D65): 기간 = 과제 전체 기간 ∩ 재직 기간. 과제 기간·입사일·퇴사일이 바뀌면 다시 맞춘다. autoYear와 함께 쓰지 않음 */
  autoSpan?: true;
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
  /** 반올림 위치 (D38). 없으면 'cell'(사람 × 과제 × 연차 × 재원 셀, 기존 동작) */
  position?: RoundingPosition;
}

/** 월별(월 계상액마다) / 구간 행별(배정 × 연차 × 같은 급여 구간) / 셀별(사람 × 과제 × 연차 × 재원) */
export type RoundingPosition = 'month' | 'row' | 'cell';

export interface RulePreset {
  id: string;
  label: string;
  maxTotalRate: number;
  maxConcurrentProjects: number;
  maxPIProjects: number;
  rounding: RoundingRule;
  /** 적용 중인 급여의 시작월이 이 개월 수 이상 지나면 SALARY_STALE(info) */
  salaryStaleMonths: number;
  /** 4대보험 기관부담 추정 요율(0~1). 이전 버전이 넣은 추정값의 기준이며 지금은 새로 추정하지 않음 (D51) */
  insuranceEmployerRate: number;
  /** 최종 참여율 방식(D39)의 참여율 자릿수(%의 소수 자리, 0~2)·처리. 없으면 기본 프리셋 값 (임시: 둘째 자리 반올림) */
  finalRateRounding?: { decimals: 0 | 1 | 2; mode: RoundingMode };
  /** 연구수당 계상 한도 비율(0~1): 연차 인건비(현금+현물) × 이 값 (고시 제26조①). 없으면 기본 프리셋 값 */
  researchAllowanceRate?: number;
}

export type CompanySize = 'sme' | 'midsize' | 'large';

/** 회사 설정 (재원 제안에 사용) */
export interface CompanySettings {
  /** 중소 / 중견 / 대기업. 대기업이면 신규채용 현금을 제안하지 않음 */
  size: CompanySize;
  /** 전문연구사업자 신고 여부 (켜면 현금-전문연구사업자를 고를 수 있음) */
  specialistRegistered: boolean;
  /** 회사명 (별지 제3호서식의 연구개발기관명, D41) */
  name?: string;
  /** 현물 우선 직급: 신규 과제 검토에서 지급구분을 현물로 제안 (D77). 없으면 engine/fundKind.ts의 기본 목록, 빈 목록이면 모두 현금 제안 */
  inKindPositions?: string[];
}

/** 연봉 인상 가정 대상 (D44): 가상 과제 시작일 기준 재직자(기본) / 전체 / 고른 사람 */
export type RaiseTarget = 'activeAtStart' | 'all' | 'selected';

/** 신규 과제 검토의 필요 인력 (개편 4차 G3, D68): 역할별 인원 × 최소 참여율, 또는 총 필요 참여율(%, 300 = 3명분) */
export type ReviewStaffing =
  | { kind: 'roles'; pi?: { count: number; minRate: number }; member?: { count: number; minRate: number } }
  | { kind: 'total'; rate: number };

/** 검토안의 배정 한 사람 (신규 과제 검토의 제안·과제 만들기·가정) */
export interface ReviewPick {
  personId: string;
  role: Role;
  /** 참여율(%) */
  rate: number;
  /** 지급구분. 없으면 재원 제안값(engine/suggest.ts) */
  fund?: 'cash' | 'inKind';
  /** 연차마다 다를 때만(키 = 연차, 없는 연차 = 미참여). rate는 그중 가장 큰 값 (D81) */
  years?: Record<number, number>;
}

/** 신규 과제 검토의 배정 방식 (D81) */
export interface ReviewPlanInput {
  /** 최소로 배정 / 목표 금액에 맞춰 배정 / 최대로 배정 */
  method: 'min' | 'target' | 'max';
  /** 목표를 채우는 순서. 없으면 여유 큰 순, salary = 연봉 높은 순, even = 고르게 나눠서 (D84), few = 인원 가장 적게 (D110) */
  order?: 'salary' | 'even' | 'few';
  /** 목표 맞추기에서 '인원 추가 허용'을 끔: 필요 인력으로 넣은 인원만으로 채움. 없으면 허용 */
  noExtra?: true;
  /** 책임자도 올리기 (기본 꺼짐) */
  raisePI?: true;
  /** 책임자 참여율(%). 없으면 최소 참여율 */
  piRate?: number;
  /** 연차별 목표에서 '협약변경 반영 계획 보기' (기본 꺼짐, D92) */
  amend?: true;
}

/** 여유 남기기 (D81). 관리 기준이며 규정 수치가 아님 */
export interface ReviewMargin {
  /** 배정 후 한 사람의 총 참여율 상한(%). 없으면 100 */
  personCap?: number;
  /** 배정 후 남길 회사 전체 잔여(%, 300 = 3명분). 없으면 0 */
  reserve?: number;
  /** 배정 후 동시수행 상한에 닿는 사람은 후순위 */
  limitLast?: true;
}

/**
 * 추가 과제 여력의 가상 과제 (fix-batch-2, D44). 입력만 저장하고 결과는 열 때마다 지금 데이터로 다시 계산한다.
 * 실제 과제(projects)와 따로 두어 계산기 목록·검증·과제별 표·3책5공 개수에 들어가지 않는다.
 * 사람 id는 참조 검사하지 않는다(인력을 지운 뒤에도 백업을 불러올 수 있게, 계산할 때 없는 id는 무시).
 */
export interface CapacityScenario {
  id: string;
  /** 가상 과제명 (예: '2027 신규 제조AI 과제(검토)') */
  name: string;
  /** 과제 기간 YYYY-MM 또는 YYYY-MM-DD. 연차는 engine/periods.ts 규칙으로 자동 분할 */
  start: string;
  end: string;
  /** 3책5공 산입 (기본 true) */
  countsTowardLimit: boolean;
  rulePresetId: string;
  /** 공고일 YYYY-MM-DD: 넣으면 신규채용 현금 판정(제65조④제1호) */
  announceDate?: string;
  /** 없으면 새 과제 기본값(일할) */
  partialMonth?: PartialMonthMode;
  /** 없으면 새 과제 기본값(천 원 · 구간 행별) */
  roundingOverride?: Project['roundingOverride'];
  /** 대상 인력. 없으면 기간 중 재직하는 전체 */
  personIds?: string[];
  /** 연구책임자 (책임 과제 상한 적용) */
  piPersonId?: string;
  /** 직접 넣은 배정 참여율(%): 그 사람은 이 값으로 고정하고 나머지만 배정 방식대로. 0 = 이 과제에 넣지 않음 (신규 과제 검토, D84) */
  fixedRates?: Record<string, number>;
  /** [+ 넣기]로 넣은 사람과 그때 함께 유지한 사람: 참여율은 배정 방식대로 정하되 늘 배정에 넣음 (D104) */
  includeIds?: string[];
  /** includeIds 중 앱이 자동으로 배정했던 사람. 표에 '자동 추가'로 보일 때만 쓰고 계산에는 영향 없음 (D108) */
  autoIds?: string[];
  /** v8까지의 사람별 최대 참여율을 지웠음: 검토안을 처음 열 때 한 번 안내하고 뺌 (D84) */
  capsRemoved?: true;
  /** 과제를 만들 때 쓸 끝자리 조정 인원 (D97). '' = 조정 안 함, 없으면 배정 금액이 가장 큰 사람 */
  tailPersons?: { cash?: string; inKind?: string };
  /** 이 과제의 최소 참여율(%, 사업 공고 기준). 배정은 0% 또는 이 값 이상, 과제를 만들면 과제의 minRate가 됨. 없으면 검사 안 함 (D99).
   *  '월별 금액·필요 인상률'에서는 여유가 이보다 적은 달에 그 사람을 뺌 */
  minRate?: number;
  /** 목표 인건비(원) */
  targetCash?: number;
  targetInKind?: number;
  /** 연차별 목표 인건비(원, 키 = 연차). 있으면 신규 과제 검토는 이 값을 쓰고, 위 두 값은 그 합 (D81) */
  targetByYear?: Record<number, { cash?: number; inKind?: number }>;
  /** 신규 과제 검토의 배정 방식 (D81). 없으면 최소 참여율 */
  plan?: ReviewPlanInput;
  /** 여유 남기기 (D81). 없으면 상한 100% · 예비 0 (D81 이전에 저장한 검토안) */
  margin?: ReviewMargin;
  /** 가정: 신규 채용 (월급여 원, 입사일 YYYY-MM-DD 또는 YYYY-MM, 인원 수) */
  newHire?: { monthlyPay: number; hireDate: string; count: number };
  /** 가정: 연봉 인상 (율 %, 대상) */
  raise?: { rate: number; target: RaiseTarget; personIds?: string[] };
  /** 필요 인력 (신규 과제 검토, D68). 없으면 판정하지 않음 */
  staffing?: ReviewStaffing;
  /** 사람별로 고른 지급구분 (신규 과제 검토, D77). 고르지 않은 사람은 제안값 */
  funds?: Record<string, 'cash' | 'inKind'>;
  /** '가정으로 포함'을 켤 때 고정한 배정 (D80). 있으면 켜진 상태. 다른 검토안과 참여율 현황의 '가정 포함 보기'에 임시 과제로 더함 */
  assumed?: ReviewPick[];
  /** 저장 시각 YYYY-MM-DDTHH:mm */
  savedAt: string;
}

/** 앱 전체 데이터 (백업 JSON 단위) */
export interface Dataset {
  version: 10;
  company: CompanySettings;
  persons: Person[];
  projects: Project[];
  assignments: Assignment[];
  externalParticipations: ExternalParticipation[];
  presets: RulePreset[];
  /** 추가 과제 여력의 가상 과제 (D44, 선택) */
  capacityScenarios?: CapacityScenario[];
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
  | 'LABOR_COST_REVIEW'
  | 'AFTER_RESIGN'
  | 'ON_LEAVE'
  | 'ZERO_RATE'
  | 'RATE_UNDECIDED'
  | 'HIRE_DATE_MISSING'
  | 'SALARY_STALE'
  | 'ESTIMATED_INPUT'
  | 'ANNOUNCE_DATE_MISSING'
  | 'NEW_HIRE_OUT_OF_WINDOW'
  | 'SPECIALIST_NOT_REGISTERED'
  | 'SPECIALIST_AVAILABLE'
  | 'FUND_MIXED_IN_PROJECT'
  | 'UNASSIGNED_RECENT_HIRE'
  | 'LEAVE_PAY_MISSING'
  | 'RATE_OVERLAP_DAY'
  | 'PARENTAL_LEAVE_INDIRECT'
  | 'FINAL_RATE_MISMATCH'
  | 'FINAL_RATE_ADJUST_FAILED'
  | 'AGREEMENT_CASH_CHANGED'
  | 'AGREEMENT_NEW_HIRE_DECREASED';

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
