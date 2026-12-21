/**
 * 규정 검증 (순수 함수). 규정 수치는 모두 RulePreset에서 읽는다.
 *
 * 인력×월 단위 규정(RATE_OVER, CONCURRENT_OVER, PI_OVER)은 그 달에 참여한 과제들의
 * 프리셋 중 가장 엄격한 값(최솟값)을 적용한다.
 */
import type { Assignment, Dataset, Issue, Person, Project, RulePreset, YearMonth } from '../domain/types';
import { compareYm, dateToYm, monthRange, ymToIndex, ymYear } from '../domain/yearMonth';
import { resolvePreset } from '../rules';
import { rateToBp } from './cost';
import { computeCellsFromData, sumCells, type CostCell } from './aggregate';

const fmtWon = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const fmtRate = (bp: number) => `${(bp / 100).toString()}%`;

interface PersonMonthEntry {
  assignment: Assignment;
  preset: RulePreset;
}

function validatePersonMonths(data: Dataset, persons: Map<string, Person>, projects: Map<string, Project>): Issue[] {
  const issues: Issue[] = [];
  // personId → month → entries
  const table = new Map<string, Map<YearMonth, PersonMonthEntry[]>>();
  for (const a of data.assignments) {
    const project = projects.get(a.projectId);
    if (!project || !persons.has(a.personId)) continue;
    const preset = resolvePreset(data.presets, project.rulePresetId);
    let byMonth = table.get(a.personId);
    if (!byMonth) table.set(a.personId, (byMonth = new Map()));
    for (const month of monthRange(a.start, a.end)) {
      const entries = byMonth.get(month);
      if (entries) entries.push({ assignment: a, preset });
      else byMonth.set(month, [{ assignment: a, preset }]);
    }
  }

  for (const [personId, byMonth] of table) {
    const name = persons.get(personId)?.name ?? personId;
    const months = [...byMonth.keys()].sort(compareYm);
    for (const month of months) {
      const entries = byMonth.get(month)!;
      const maxRate = Math.min(...entries.map((e) => e.preset.maxTotalRate));
      const maxConcurrent = Math.min(...entries.map((e) => e.preset.maxConcurrentProjects));
      const maxPI = Math.min(...entries.map((e) => e.preset.maxPIProjects));

      const totalBp = entries.reduce((sum, e) => sum + rateToBp(e.assignment.rate), 0);
      if (totalBp > rateToBp(maxRate)) {
        issues.push({
          level: 'error',
          code: 'RATE_OVER',
          message: `${name}: ${month} 참여율 합계 ${fmtRate(totalBp)} (상한 ${maxRate}%)`,
          personId,
          month,
        });
      }

      const projectIds = new Set(entries.map((e) => e.assignment.projectId));
      if (projectIds.size > maxConcurrent) {
        issues.push({
          level: 'warning',
          code: 'CONCURRENT_OVER',
          message: `${name}: ${month} 동시 참여 과제 ${projectIds.size}개 (상한 ${maxConcurrent}개)`,
          personId,
          month,
        });
      }

      const piProjectIds = new Set(entries.filter((e) => e.assignment.role === 'PI').map((e) => e.assignment.projectId));
      if (piProjectIds.size > maxPI) {
        issues.push({
          level: 'warning',
          code: 'PI_OVER',
          message: `${name}: ${month} 책임자 과제 ${piProjectIds.size}개 (상한 ${maxPI}개)`,
          personId,
          month,
        });
      }
    }
  }
  return issues;
}

function validateAssignment(a: Assignment, person: Person, project: Project): Issue[] {
  const issues: Issue[] = [];
  const base = { personId: person.id, projectId: project.id, assignmentId: a.id };
  const months = monthRange(a.start, a.end);

  const periodIdx = project.periods.map((p) => [ymToIndex(p.start), ymToIndex(p.end)] as const);
  const outMonths = months.filter((m) => {
    const i = ymToIndex(m);
    return !periodIdx.some(([s, e]) => s <= i && i <= e);
  });
  if (outMonths.length > 0) {
    issues.push({
      level: 'error',
      code: 'OUT_OF_PERIOD',
      message: `${person.name}: [${project.name}] 배정 기간 중 과제 기간 밖 ${outMonths.length}개월 (${outMonths[0]} 등)`,
      month: outMonths[0],
      ...base,
    });
  }

  const hireYm = dateToYm(person.hireDate);
  if (compareYm(a.start, hireYm) < 0) {
    issues.push({
      level: 'error',
      code: 'BEFORE_HIRE',
      message: `${person.name}: [${project.name}] 배정 시작 ${a.start}이(가) 입사일 ${person.hireDate}보다 앞섬`,
      month: a.start,
      ...base,
    });
  }

  const years = [...new Set(months.map(ymYear))];
  for (const year of years) {
    if (person.salaryByYear[year] === undefined) {
      issues.push({
        level: 'error',
        code: 'NO_SALARY',
        message: `${person.name}: ${year}년 급여 미입력 ([${project.name}] 배정)`,
        month: months.find((m) => ymYear(m) === year),
        ...base,
      });
    }
  }
  return issues;
}

function validateProjectTotals(data: Dataset, cells: readonly CostCell[]): Issue[] {
  const issues: Issue[] = [];
  for (const project of data.projects) {
    const projectCells = cells.filter((c) => c.projectId === project.id);

    // 연차별 한도 (기본)
    const caps = project.laborCostCapByYear ?? {};
    for (const period of [...project.periods].sort((a, b) => a.year - b.year)) {
      const cap = caps[period.year];
      if (cap === undefined) {
        issues.push({
          level: 'info',
          code: 'CAP_NOT_SET',
          message: `[${project.name}] ${period.year}차년도 인건비 한도 미입력`,
          projectId: project.id,
          projectYear: period.year,
        });
        continue;
      }
      const total = sumCells(projectCells.filter((c) => c.projectYear === period.year)).total;
      if (total > cap) {
        issues.push({
          level: 'warning',
          code: 'CAP_OVER',
          message: `[${project.name}] ${period.year}차년도 인건비 ${fmtWon(total)} > 한도 ${fmtWon(cap)}`,
          projectId: project.id,
          projectYear: period.year,
        });
      }
    }

    // 전체 기간 한도 (선택)
    if (project.laborCostCap !== undefined) {
      const total = sumCells(projectCells).total;
      if (total > project.laborCostCap) {
        issues.push({
          level: 'warning',
          code: 'CAP_OVER',
          message: `[${project.name}] 전체 기간 인건비 ${fmtWon(total)} > 한도 ${fmtWon(project.laborCostCap)}`,
          projectId: project.id,
        });
      }
    }

    if (project.cashRatioMin !== undefined) {
      const { cash, total } = sumCells(projectCells);
      // cash / total < min% ⇔ cash × 10000 < minBp × total (정수 비교)
      const cashN = BigInt(cash);
      const totalN = BigInt(total);
      if (totalN > 0n && cashN * 10000n < BigInt(rateToBp(project.cashRatioMin)) * totalN) {
        const ratioBp = Number((cashN * 10000n) / totalN);
        issues.push({
          level: 'warning',
          code: 'CASH_RATIO',
          message: `[${project.name}] 현금 비율 ${fmtRate(ratioBp)} < 최소 ${project.cashRatioMin}%`,
          projectId: project.id,
        });
      }
    }
  }
  return issues;
}

/**
 * 규정 검증. 한도·현금 비율은 계상표와 같은 금액(반올림된 셀의 합)으로 판정한다.
 * cells를 넘기지 않으면 data로부터 계산한다.
 */
export function validate(data: Dataset, cells: readonly CostCell[] = computeCellsFromData(data)): Issue[] {
  const persons = new Map(data.persons.map((p) => [p.id, p]));
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  const issues: Issue[] = [];

  for (const a of data.assignments) {
    const person = persons.get(a.personId);
    const project = projects.get(a.projectId);
    if (person && project) issues.push(...validateAssignment(a, person, project));
  }
  issues.push(...validatePersonMonths(data, persons, projects));
  issues.push(...validateProjectTotals(data, cells));
  return issues;
}
