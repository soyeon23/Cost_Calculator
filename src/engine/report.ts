/**
 * 계상 결과 + 검증 결과를 묶은 최종 보고서 (순수 함수)
 *
 * 검증 오류(error)가 1건이라도 있으면 isComplete = false. warning·info는 영향 없음.
 * 오류가 있는 배정의 일부 달은 계상에서 빠지므로(과제 기간 밖, 입사 전, 급여 미입력),
 * 이 상태의 금액을 확정값으로 다루면 안 된다.
 */
import type { Dataset, Issue } from '../domain/types';
import { computeCostLines } from './cost';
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
import { validate } from './validate';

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
}

export function computeReport(data: Dataset): CostReport {
  const cells = computeCells(data, computeCostLines(data));
  const issues = validate(data, cells);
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
  };
}
