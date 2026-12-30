import { z } from 'zod';
import type {
  AgreementRow,
  AgreementSnapshot,
  Assignment,
  CapacityScenario,
  CompanySettings,
  Dataset,
  ExternalParticipation,
  Leave,
  Person,
  Project,
  ProjectPeriod,
  ProjectStage,
  RulePreset,
  SalaryComponents,
  SalaryRecord,
} from './types';
import { DATE_RE, YEAR_MONTH_RE, compareYm, endDateOf, isYearMonth, isYmOrDate, startDateOf } from './yearMonth';

/** 형식 오류는 regex가 보고하므로, 둘 다 올바른 연월일 때만 순서를 비교한다 (예외 방지) */
const ordered = (start: string, end: string) =>
  !isYearMonth(start) || !isYearMonth(end) || compareYm(start, end) <= 0;

const won = z
  .number({ error: '숫자여야 합니다' })
  .int('원 단위 정수여야 합니다')
  .nonnegative('0 이상이어야 합니다')
  .max(Number.MAX_SAFE_INTEGER, '값이 너무 큽니다');

const yearMonth = z.string().regex(YEAR_MONTH_RE, 'YYYY-MM 형식이어야 합니다');
const date = z.string().regex(DATE_RE, 'YYYY-MM-DD 형식이어야 합니다');
/** 과제·배정 기간: YYYY-MM 또는 YYYY-MM-DD (D37) */
const ymOrDate = z.string().refine(isYmOrDate, 'YYYY-MM 또는 YYYY-MM-DD 형식이어야 합니다');
/** 일 단위 순서 비교 (YYYY-MM 시작 = 1일, 끝 = 말일). 형식이 틀리면 비교하지 않음 */
const orderedDays = (start: string, end: string) => !isYmOrDate(start) || !isYmOrDate(end) || startDateOf(start) <= endDateOf(end);

export const FUND_SOURCES = ['inKind', 'cashNewHire', 'cashSpecialist', 'cashMinistry'] as const;
const id = z.string().min(1, '비어 있을 수 없습니다');
/** 과제별 반올림 방법 (D47). 없으면 버림 */
const roundingMode = z.enum(['floor', 'round'], { error: '반올림 방법은 버림·반올림 중 하나' });

/** 0~100, 소수점 둘째 자리(basis point)까지 허용 */
const percent = z
  .number({ error: '숫자여야 합니다' })
  .min(0, '0 이상이어야 합니다')
  .max(100, '100 이하여야 합니다')
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, '소수점 둘째 자리까지만 허용됩니다');

export const salarySchema: z.ZodType<SalaryComponents> = z.object({
  baseSalary: won,
  allowances: won,
  bonus: won,
  insuranceEmployer: won,
  severanceReserve: won,
  include: z.object({
    allowances: z.boolean(),
    bonus: z.boolean(),
    insuranceEmployer: z.boolean(),
    severanceReserve: z.boolean(),
  }),
});

export const salaryRecordSchema: z.ZodType<SalaryRecord> = z.object({
  effectiveFrom: yearMonth,
  components: salarySchema,
  estimated: z
    .array(z.enum(['insuranceEmployer', 'severanceReserve'], { error: '추정 항목은 4대보험·퇴직급여충당금만 가능합니다' }))
    .refine((a) => new Set(a).size === a.length, '추정 항목이 중복되었습니다')
    .optional(),
  openStart: z.literal(true).optional(),
});

export const leaveSchema: z.ZodType<Leave> = z
  .object({
    start: yearMonth,
    end: yearMonth,
    type: z.enum(['출산전후휴가', '육아휴직', '병가', '기타'], { error: '휴직 유형은 출산전후휴가·육아휴직·병가·기타 중 하나' }),
    monthlyPay: won.optional(),
  })
  .refine((l) => ordered(l.start, l.end), { message: '휴직 시작월이 종료월보다 늦습니다', path: ['end'] })
  .refine((l) => l.monthlyPay === undefined || l.type === '출산전후휴가', { message: '월 지급액은 출산전후휴가에만 입력', path: ['monthlyPay'] });


export const personSchema: z.ZodType<Person> = z
  .object({
    id,
    name: z.string(),
    position: z.string(),
    hireDate: date.optional(),
    resignDate: date.optional(),
    hireDateEstimated: z.boolean().optional(),
    piCapable: z.literal(true).optional(),
    researcher: z.literal(false).optional(),
    salaryHistory: z.array(salaryRecordSchema),
    leaves: z.array(leaveSchema),
  })
  .refine((p) => p.resignDate === undefined || p.hireDate === undefined || p.resignDate >= p.hireDate, {
    message: '퇴사일이 입사일보다 앞섭니다',
    path: ['resignDate'],
  })
  .refine((p) => new Set(p.salaryHistory.map((r) => r.effectiveFrom)).size === p.salaryHistory.length, {
    message: '같은 적용 시작월의 급여가 2건 이상입니다',
    path: ['salaryHistory'],
  })
  .refine((p) => p.salaryHistory.filter((r) => r.openStart).length <= 1, {
    message: '적용 시작을 정하지 않은 연봉이 2건 이상입니다',
    path: ['salaryHistory'],
  });

export const projectPeriodSchema: z.ZodType<ProjectPeriod> = z
  .object({
    year: z.number().int().positive(),
    start: ymOrDate,
    end: ymOrDate,
  })
  .refine((p) => orderedDays(p.start, p.end), { message: '연차 시작이 종료보다 늦습니다', path: ['end'] });

const yearNo = z.number({ error: '연차는 숫자여야 합니다' }).int('연차는 정수여야 합니다').positive('연차는 1 이상이어야 합니다');

export const projectStageSchema: z.ZodType<ProjectStage> = z
  .object({ name: z.string().min(1, '단계 이름이 비어 있습니다'), fromYear: yearNo, toYear: yearNo })
  .refine((s) => s.fromYear <= s.toYear, { message: '단계의 시작 연차가 끝 연차보다 늦습니다', path: ['toYear'] });

export const agreementRowSchema: z.ZodType<AgreementRow> = z.object({
  personId: id,
  name: z.string(),
  position: z.string(),
  projectYear: yearNo,
  fundSource: z.enum(FUND_SOURCES),
  annualSalary: won,
  start: ymOrDate,
  end: ymOrDate,
  months: z.number().nonnegative(),
  rate: percent,
  amount: won,
});

export const agreementSnapshotSchema: z.ZodType<AgreementSnapshot> = z.object({
  id,
  savedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, '저장 시각은 YYYY-MM-DDTHH:mm 형식이어야 합니다'),
  label: z.string(),
  periods: z.array(projectPeriodSchema),
  cells: z.array(z.object({ projectYear: yearNo, fundSource: z.enum(FUND_SOURCES), amount: won })),
  rows: z.array(agreementRowSchema),
  errorCount: z.number().int().positive().optional(),
});

export const projectSchema: z.ZodType<Project> = z.object({
  id,
  code: z.string(),
  name: z.string(),
  agency: z.string(),
  ministry: z.string().optional(),
  periods: z.array(projectPeriodSchema),
  rulePresetId: id,
  projectType: z.enum(['rnd', 'voucher', 'other']),
  countsTowardLimit: z.boolean(),
  minRate: percent.optional(),
  laborCostCapByYear: z.record(z.string().regex(/^[1-9]\d*$/, '연차 키는 1 이상의 정수여야 합니다'), won).optional(),
  laborCostAgreedByYear: z
    .record(z.string().regex(/^[1-9]\d*$/, '연차 키는 1 이상의 정수여야 합니다'), z.object({ cash: won.optional(), inKind: won.optional() }))
    .optional(),
  laborCostReviewYears: z.array(z.number().int().positive({ error: '확인 필요 연차는 1 이상 정수' })).optional(),
  laborCostCap: won.optional(),
  cashRatioMin: percent.optional(),
  announceDate: date.optional(),
  newHireFrom: date.optional(),
  // 이전 데이터의 newHireUntilMode·newHireUntil(인정 끝)은 스키마에 없어 읽을 때 버려진다 (D49)
  partialMonth: z.enum(['daily', 'half', 'full'], { error: '월 중 계산 방식은 일할·반월·한 달 중 하나' }).optional(),
  roundingOverride: z
    .object({
      unit: z.union([z.literal(1), z.literal(1000)], { error: '반올림 단위는 원(1)·천 원(1000) 중 하나' }),
      position: z.enum(['month', 'row', 'cell'], { error: '반올림 위치는 월별·구간 행별·셀별 중 하나' }),
      mode: roundingMode.optional(),
    })
    .optional(),
  costMethod: z.enum(['segment', 'finalRate'], { error: '계상 표기 방식은 구간별 분리·최종 참여율 중 하나' }).optional(),
  finalRateAdjust: z
    .record(
      z.string().regex(/^[1-9]\d*$/, { error: '끝자리 조정의 연차는 1 이상 정수' }),
      z.object({
        target: z.number().int({ error: '목표 금액은 원 단위 정수' }).nonnegative({ error: '목표 금액은 0 이상' }),
        personId: z.string().min(1),
      }),
    )
    .optional(),
  fundAdjust: z
    .record(z.string().regex(/^[1-9]\d*$/, { error: '끝자리 조정의 연차는 1 이상 정수' }), z.object({ cash: z.object({ target: won, personId: id }).optional(), inKind: z.object({ target: won, personId: id }).optional() }))
    .optional(),
  businessName: z.string().optional(),
  stages: z
    .array(projectStageSchema)
    .refine(
      (ss) => [...ss].sort((a, b) => a.fromYear - b.fromYear).every((s, i, arr) => i === 0 || arr[i - 1]!.toYear < s.fromYear),
      '단계의 연차 범위가 겹칩니다',
    )
    .optional(),
  agreements: z.array(agreementSnapshotSchema).optional(),
});

export const assignmentSchema: z.ZodType<Assignment> = z
  .object({
    id,
    personId: id,
    projectId: id,
    role: z.enum(['PI', 'member']),
    start: ymOrDate,
    end: ymOrDate,
    rate: percent.nullable(),
    fundSource: z.enum(FUND_SOURCES, { error: '재원은 현물·현금-신규채용·현금-전문연구사업자·현금-중앙행정기관 인정 중 하나' }),
    autoYear: yearNo.optional(),
    autoSpan: z.literal(true).optional(),
  })
  .refine((a) => orderedDays(a.start, a.end), { message: '배정 시작이 종료보다 늦습니다', path: ['end'] });

export const externalParticipationSchema: z.ZodType<ExternalParticipation> = z
  .object({
    id,
    personId: id,
    title: z.string(),
    organization: z.string(),
    role: z.enum(['PI', 'member']),
    start: yearMonth,
    end: yearMonth,
    rate: percent,
  })
  .refine((x) => ordered(x.start, x.end), { message: '참여 시작월이 종료월보다 늦습니다', path: ['end'] });

export const rulePresetSchema: z.ZodType<RulePreset> = z.object({
  id,
  label: z.string(),
  maxTotalRate: z.number().positive(),
  maxConcurrentProjects: z.number().int().positive(),
  maxPIProjects: z.number().int().positive(),
  rounding: z.object({
    unit: z.number().int().positive(),
    mode: z.enum(['floor', 'round', 'ceil']),
    position: z.enum(['month', 'row', 'cell']).optional(),
  }),
  finalRateRounding: z
    .object({
      decimals: z.union([z.literal(0), z.literal(1), z.literal(2)]),
      mode: z.enum(['floor', 'round', 'ceil']),
    })
    .optional(),
  salaryStaleMonths: z.number().int().positive(),
  insuranceEmployerRate: z.number({ error: '숫자여야 합니다' }).min(0, '0 이상이어야 합니다').max(1, '1 이하여야 합니다'),
  researchAllowanceRate: z.number({ error: '숫자여야 합니다' }).min(0, '0 이상이어야 합니다').max(1, '1 이하여야 합니다').optional(),
});

export const companySchema: z.ZodType<CompanySettings> = z.object({
  size: z.enum(['sme', 'midsize', 'large'], { error: '기업 유형은 중소·중견·대기업 중 하나' }),
  specialistRegistered: z.boolean(),
  name: z.string().optional(),
  inKindPositions: z.array(z.string()).optional(),
});

const staffingNeed = z.object({ count: z.number().int('인원 수는 정수여야 합니다').min(1, '인원 수는 1 이상이어야 합니다').max(1000, '인원 수는 1000 이하여야 합니다'), minRate: percent });
const staffingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('roles'), pi: staffingNeed.optional(), member: staffingNeed.optional() }),
  z.object({ kind: z.literal('total'), rate: z.number({ error: '숫자여야 합니다' }).positive('총 필요 참여율은 0보다 커야 합니다').max(100_000, '총 필요 참여율이 너무 큽니다') }),
]);

const yearKey = z.string().regex(/^[1-9]\d*$/, '연차 키는 1 이상의 정수여야 합니다');
const fundKind = z.enum(['cash', 'inKind'], { error: '지급구분은 현금(cash)·현물(inKind) 중 하나' });

/** 추가 과제 여력의 가상 과제 (D44). 사람 id는 참조 검사하지 않음 (계산할 때 없는 id는 무시) */
export const capacityScenarioSchema: z.ZodType<CapacityScenario> = z
  .object({
    id,
    name: z.string().min(1, '가상 과제명이 비어 있습니다'),
    start: ymOrDate,
    end: ymOrDate,
    countsTowardLimit: z.boolean(),
    rulePresetId: id,
    announceDate: date.optional(),
    partialMonth: z.enum(['daily', 'half', 'full'], { error: '월 중 계산 방식은 일할·반월·한 달 중 하나' }).optional(),
    roundingOverride: z
      .object({
        unit: z.union([z.literal(1), z.literal(1000)], { error: '반올림 단위는 원(1)·천 원(1000) 중 하나' }),
        position: z.enum(['month', 'row', 'cell'], { error: '반올림 위치는 월별·구간 행별·셀별 중 하나' }),
        mode: roundingMode.optional(),
      })
      .optional(),
    personIds: z.array(id).optional(),
    piPersonId: id.optional(),
    // 100%를 넘게 넣은 값도 저장됨: 깎지 않고 칸에 오류로 보임 (D84)
    fixedRates: z.record(z.string(), z.number({ error: '숫자여야 합니다' }).min(0, '0 이상이어야 합니다').max(1000, '배정 참여율이 너무 큽니다')).optional(),
    includeIds: z.array(z.string()).optional(),
    autoIds: z.array(z.string()).optional(),
    capsRemoved: z.literal(true).optional(),
    tailPersons: z.object({ cash: z.string().optional(), inKind: z.string().optional() }).optional(),
    minRate: percent.optional(),
    targetCash: won.optional(),
    targetInKind: won.optional(),
    targetByYear: z.record(yearKey, z.object({ cash: won.optional(), inKind: won.optional() })).optional(),
    plan: z
      .object({
        method: z.enum(['min', 'target', 'max'], { error: '배정 방식은 최소·목표 금액·최대 중 하나' }),
        order: z.enum(['salary', 'even', 'few'], { error: '올리는 순서는 연봉 높은 순·고르게 나눠서·인원 가장 적게 중 하나(없으면 여유 큰 순)' }).optional(),
        noExtra: z.literal(true).optional(),
        raisePI: z.literal(true).optional(),
        piRate: percent.optional(),
        amend: z.literal(true).optional(),
      })
      .optional(),
    margin: z
      .object({
        personCap: percent.optional(),
        reserve: z.number({ error: '숫자여야 합니다' }).min(0, '0 이상이어야 합니다').max(100_000, '회사 예비 여유가 너무 큽니다').optional(),
        limitLast: z.literal(true).optional(),
      })
      .optional(),
    newHire: z
      .object({
        monthlyPay: won,
        hireDate: ymOrDate,
        count: z.number().int('인원 수는 정수여야 합니다').min(1, '인원 수는 1 이상이어야 합니다').max(100, '인원 수는 100 이하여야 합니다'),
      })
      .optional(),
    raise: z
      .object({
        rate: percent,
        target: z.enum(['activeAtStart', 'all', 'selected'], { error: '인상 대상은 시작일 기준 재직자·전체·고른 사람 중 하나' }),
        personIds: z.array(id).optional(),
      })
      .optional(),
    staffing: staffingSchema.optional(),
    funds: z.record(z.string(), fundKind).optional(),
    assumed: z.array(z.object({ personId: id, role: z.enum(['PI', 'member']), rate: percent, fund: fundKind.optional(), years: z.record(yearKey, percent).optional() })).optional(),
    savedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, '저장 시각 형식이 올바르지 않습니다'),
  })
  .refine((x) => orderedDays(x.start, x.end), { message: '가상 과제 시작일이 종료일보다 늦습니다', path: ['end'] });

export const datasetSchema: z.ZodType<Dataset> = z.object({
  version: z.literal(10, { error: '지원하지 않는 데이터 버전입니다' }),
  company: companySchema,
  persons: z.array(personSchema),
  projects: z.array(projectSchema),
  assignments: z.array(assignmentSchema),
  externalParticipations: z.array(externalParticipationSchema),
  presets: z.array(rulePresetSchema),
  capacityScenarios: z.array(capacityScenarioSchema).optional(),
});
