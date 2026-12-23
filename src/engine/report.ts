/**
 * 계상 결과 + 검증 결과를 묶은 최종 보고서 (순수 함수)
 *
 * 검증 오류(error)가 1건이라도 있으면 isComplete = false. warning·info는 영향 없음.
 * 오류가 있는 배정의 일부 달은 계상에서 빠지므로(과제 기간 밖, 입사 전, 연봉 미입력),
 * 이 상태의 금액을 확정값으로 다루면 안 된다.
 */
import type { Dataset, Issue } from '../domain/types';
import { computeCostLines, computeExcludedMonths, computeUndecidedMonths, type ExcludedMonth, type UndecidedMonth } from './cost';
import {
  aggregateByPerson,
  aggregateByProject,
  computeCells,
  sumCells,
  type CostCell,
  type CostSummary,
  type PersonReport,
  type ProjectReport,
} from './aggregate';
import { computePersonMonthRates, validate, type PersonMonthRate, type ValidateOptions } from './validate';

export interface CostReport {
  /** 검증 오류가 0건일 때만 true */
  isComplete: boolean;
  errorCount: number;
  warningCount: number;
  /** info(입력 누락 안내 등). isComplete에 영향 없음 */
  infoCount: number;
  issues: Issue[];
  /** 전체 과제 합계 (셀 금액의 단순 합) */
  total: CostSummary;
  projects: ProjectReport[];
  persons: PersonReport[];
  cells: CostCell[];
  /** 오류 등으로 계상에서 빠진 배정 월 (사유 포함) */
  excluded: ExcludedMonth[];
  /** 참여율 미정이라 금액을 계산하지 않은 배정 월 (오류 아님, D50) */
  undecided: UndecidedMonth[];
  /** 인력·월별 참여율 합계 (외부 과제 포함) */
  personMonths: PersonMonthRate[];
}

/** 합계에서 빠진 미입력 값 (A4, D52) */
export interface MissingInputs {
  /** 연봉이 없어 금액이 빠진 인원 수 (0% 배정만 있으면 세지 않음) */
  noSalaryPersons: number;
  /** 참여율 미정 배정 건수 */
  undecidedAssignments: number;
}

/** 전체 또는 과제·연차 안에서 금액에 넣지 못한 연봉 미입력 인원과 참여율 미정 배정 */
export function missingInputs(data: Pick<Dataset, 'assignments'>, r: CostReport, scope: { projectId?: string; projectYear?: number } = {}): MissingInputs {
  const zero = new Set(data.assignments.filter((a) => a.rate === 0).map((a) => a.id));
  const inScope = (x: { projectId: string; projectYear?: number }) =>
    (scope.projectId === undefined || x.projectId === scope.projectId) && (scope.projectYear === undefined || x.projectYear === scope.projectYear);
  return {
    noSalaryPersons: new Set(r.excluded.filter((e) => e.reason === 'NO_SALARY' && !zero.has(e.assignmentId) && inScope(e)).map((e) => e.personId)).size,
    undecidedAssignments: new Set(r.undecided.filter(inScope).map((u) => u.assignmentId)).size,
  };
}

/** '연봉 미입력 1명 제외 · 참여율 미정 2건 제외'. 없으면 undefined */
export function missingText(m: MissingInputs): string | undefined {
  const parts = [
    ...(m.noSalaryPersons > 0 ? [`연봉 미입력 ${m.noSalaryPersons}명 제외`] : []),
    ...(m.undecidedAssignments > 0 ? [`참여율 미정 ${m.undecidedAssignments}건 제외`] : []),
  ];
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

export function computeReport(data: Dataset, options: ValidateOptions = {}): CostReport {
  const lines = computeCostLines(data);
  const cells = computeCells(data, lines);
  const issues = validate(data, cells, lines, options);
  const errorCount = issues.filter((i) => i.level === 'error').length;
  return {
    isComplete: errorCount === 0,
    errorCount,
    warningCount: issues.filter((i) => i.level === 'warning').length,
    infoCount: issues.filter((i) => i.level === 'info').length,
    issues,
    total: sumCells(cells),
    projects: aggregateByProject(data, cells),
    persons: aggregateByPerson(cells),
    cells,
    excluded: computeExcludedMonths(data),
    undecided: computeUndecidedMonths(data),
    personMonths: computePersonMonthRates(data),
  };
}
