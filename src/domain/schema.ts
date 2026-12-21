import { z } from 'zod';
import type {
  Assignment,
  Dataset,
  Person,
  Project,
  ProjectPeriod,
  RulePreset,
  SalaryComponents,
} from './types';
import { DATE_RE, YEAR_MONTH_RE, compareYm, isYearMonth } from './yearMonth';

/** 형식 오류는 regex가 보고하므로, 둘 다 올바른 연월일 때만 순서를 비교한다 (예외 방지) */
const ordered = (start: string, end: string) =>
  !isYearMonth(start) || !isYearMonth(end) || compareYm(start, end) <= 0;

const won = z
  .number({ error: '숫자여야 합니다' })
  .int('원 단위 정수여야 합니다')
  .nonnegative('0 이상이어야 합니다')
  .max(Number.MAX_SAFE_INTEGER, '값이 너무 큽니다');

const yearMonth = z.string().regex(YEAR_MONTH_RE, 'YYYY-MM 형식이어야 합니다');
const id = z.string().min(1, '비어 있을 수 없습니다');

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

export const personSchema: z.ZodType<Person> = z.object({
  id,
  name: z.string(),
  position: z.string(),
  hireDate: z.string().regex(DATE_RE, 'YYYY-MM-DD 형식이어야 합니다'),
  hireType: z.enum(['existing', 'new']),
  salaryByYear: z.record(z.string().regex(/^\d{4}$/, '연도 키는 4자리 숫자여야 합니다'), salarySchema),
});

export const projectPeriodSchema: z.ZodType<ProjectPeriod> = z
  .object({
    year: z.number().int().positive(),
    start: yearMonth,
    end: yearMonth,
  })
  .refine((p) => ordered(p.start, p.end), { message: '연차 시작월이 종료월보다 늦습니다', path: ['end'] });

export const projectSchema: z.ZodType<Project> = z.object({
  id,
  code: z.string(),
  name: z.string(),
  agency: z.string(),
  periods: z.array(projectPeriodSchema),
  rulePresetId: id,
  laborCostCapByYear: z.record(z.string().regex(/^[1-9]\d*$/, '연차 키는 1 이상의 정수여야 합니다'), won).optional(),
  laborCostCap: won.optional(),
  cashRatioMin: percent.optional(),
});

export const assignmentSchema: z.ZodType<Assignment> = z
  .object({
    id,
    personId: id,
    projectId: id,
    role: z.enum(['PI', 'member']),
    start: yearMonth,
    end: yearMonth,
    rate: percent,
    fundType: z.enum(['cash', 'inKind']).optional(),
  })
  .refine((a) => ordered(a.start, a.end), { message: '배정 시작월이 종료월보다 늦습니다', path: ['end'] });

export const rulePresetSchema: z.ZodType<RulePreset> = z.object({
  id,
  label: z.string(),
  maxTotalRate: z.number().positive(),
  maxConcurrentProjects: z.number().int().positive(),
  maxPIProjects: z.number().int().positive(),
  rounding: z.object({
    unit: z.number().int().positive(),
    mode: z.enum(['floor', 'round', 'ceil']),
  }),
});

export const datasetSchema: z.ZodType<Dataset> = z.object({
  version: z.literal(1),
  persons: z.array(personSchema),
  projects: z.array(projectSchema),
  assignments: z.array(assignmentSchema),
  presets: z.array(rulePresetSchema),
});
