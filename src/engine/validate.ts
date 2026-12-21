/**
 * 규정 검증 (순수 함수). 규정 수치는 모두 RulePreset에서 읽는다.
 *
 * 인력×월 단위 규정(RATE_OVER, CONCURRENT_OVER, PI_OVER)
 * - 내부 배정과 외부 참여 과제를 함께 본다. 외부 참여 과제는 금액 계산 없이 이 검증에만 쓴다.
 * - 참여율 합계: 모든 배정·외부 과제 포함 (3책5공 미산입 과제, 0% 배정 포함).
 * - 과제 수(동시수행·책임자): 3책5공 미산입 과제(countsTowardLimit=false)와 참여율 0%는 제외.
 * - 상한은 그 달 참여한 내부 과제들의 프리셋 중 가장 엄격한 값(최솟값). 외부 과제는 기본 프리셋으로 본다.
 */
import type { Assignment, Dataset, Issue, Person, Project, RulePreset, YearMonth } from '../domain/types';
import { compareYm, dateToYm, monthRange, ymToIndex } from '../domain/yearMonth';
import { resolvePreset } from '../rules';
import { findPeriod, isAfterResign, isBeforeHire, leaveAt, rateToBp, salaryForMonth } from './cost';
import { computeCellsFromData, sumCells, type CostCell } from './aggregate';

const fmtWon = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const fmtRate = (bp: number) => `${(bp / 100).toString()}%`;

interface PersonMonthEntry {
  /** 내부 과제 id 또는 'ext:' + 외부 과제 id (과제 수 집계 키) */
  key: string;
  role: Assignment['role'];
  rateBp: number;
  /** 동시수행·책임자 과제 수에 산입 */
  counts: boolean;
  external: boolean;
  preset: RulePreset;
}

function validatePersonMonths(data: Dataset, persons: Map<string, Person>, projects: Map<string, Project>): Issue[] {
  const issues: Issue[] = [];
  const defaultPreset = resolvePreset(data.presets, undefined);
  // personId → month → entries
  const table = new Map<string, Map<YearMonth, PersonMonthEntry[]>>();
  const add = (personId: string, start: YearMonth, end: YearMonth, entry: PersonMonthEntry) => {
    let byMonth = table.get(personId);
    if (!byMonth) table.set(personId, (byMonth = new Map()));
    for (const month of monthRange(start, end)) {
      const entries = byMonth.get(month);
      if (entries) entries.push(entry);
      else byMonth.set(month, [entry]);
    }
  };

  for (const a of data.assignments) {
    const project = projects.get(a.projectId);
    if (!project || !persons.has(a.personId)) continue;
    const rateBp = rateToBp(a.rate);
    add(a.personId, a.start, a.end, {
      key: project.id,
      role: a.role,
      rateBp,
      counts: project.countsTowardLimit && rateBp > 0,
      external: false,
      preset: resolvePreset(data.presets, project.rulePresetId),
    });
  }
  for (const x of data.externalParticipations) {
    if (!persons.has(x.personId)) continue;
    const rateBp = rateToBp(x.rate);
    add(x.personId, x.start, x.end, {
      key: `ext:${x.id}`,
      role: x.role,
      rateBp,
      counts: rateBp > 0,
      external: true,
      preset: defaultPreset,
    });
  }

  for (const [personId, byMonth] of table) {
    const name = persons.get(personId)?.name ?? personId;
    const months = [...byMonth.keys()].sort(compareYm);
    for (const month of months) {
      const entries = byMonth.get(month)!;
      const internal = entries.filter((e) => !e.external);
      const presets = (internal.length > 0 ? internal : entries).map((e) => e.preset);
      const maxRate = Math.min(...presets.map((p) => p.maxTotalRate));
      const maxConcurrent = Math.min(...presets.map((p) => p.maxConcurrentProjects));
      const maxPI = Math.min(...presets.map((p) => p.maxPIProjects));
      const extNote = entries.some((e) => e.external) ? ', 외부 과제 포함' : '';

      const totalBp = entries.reduce((sum, e) => sum + e.rateBp, 0);
      if (totalBp > rateToBp(maxRate)) {
        issues.push({
          level: 'error',
          code: 'RATE_OVER',
          message: `${name}: ${month} 참여율 합계 ${fmtRate(totalBp)} (상한 ${maxRate}%${extNote})`,
          personId,
          month,
        });
      }

      const counted = entries.filter((e) => e.counts);
      const projectKeys = new Set(counted.map((e) => e.key));
      if (projectKeys.size > maxConcurrent) {
        issues.push({
          level: 'warning',
          code: 'CONCURRENT_OVER',
          message: `${name}: ${month} 동시수행 과제 ${projectKeys.size}개 (상한 ${maxConcurrent}개${extNote})`,
          personId,
          month,
        });
      }

      const piKeys = new Set(counted.filter((e) => e.role === 'PI').map((e) => e.key));
      if (piKeys.size > maxPI) {
        issues.push({
          level: 'warning',
          code: 'PI_OVER',
          message: `${name}: ${month} 책임자 과제 ${piKeys.size}개 (상한 ${maxPI}개${extNote})`,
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
  const tag = `${person.name}: [${project.name}]`;

  const outMonths = months.filter((m) => !findPeriod(project, m));
  if (outMonths.length > 0) {
    issues.push({
      level: 'error',
      code: 'OUT_OF_PERIOD',
      message: `${tag} 배정 기간 중 과제 기간 밖 ${outMonths.length}개월 (${outMonths[0]} 등)`,
      month: outMonths[0],
      ...base,
    });
  }

  const hireYm = dateToYm(person.hireDate);
  if (compareYm(a.start, hireYm) < 0) {
    issues.push({
      level: 'error',
      code: 'BEFORE_HIRE',
      message: `${tag} 배정 시작 ${a.start}이(가) 입사일 ${person.hireDate}보다 앞섬`,
      month: a.start,
      ...base,
    });
  }

  const afterResign = months.filter((m) => isAfterResign(person, m));
  if (afterResign.length > 0) {
    issues.push({
      level: 'error',
      code: 'AFTER_RESIGN',
      message: `${tag} 퇴사일 ${person.resignDate} 이후 배정 ${afterResign.length}개월 (${afterResign[0]}부터, 계상 제외)`,
      month: afterResign[0],
      ...base,
    });
  }

  for (const leave of person.leaves) {
    const s = ymToIndex(leave.start);
    const e = ymToIndex(leave.end);
    const overlap = months.filter((m) => s <= ymToIndex(m) && ymToIndex(m) <= e);
    if (overlap.length > 0) {
      issues.push({
        level: 'error',
        code: 'ON_LEAVE',
        message: `${tag} ${leave.type} 기간(${leave.start}~${leave.end}) 중 배정 ${overlap.length}개월 (계상 제외)`,
        month: overlap[0],
        ...base,
      });
    }
  }

  // 급여는 계상 대상이 될 달(과제 기간 안, 재직, 휴직 아님)에만 요구한다
  const noSalary = months.filter(
    (m) =>
      findPeriod(project, m) &&
      !isBeforeHire(person, m) &&
      !isAfterResign(person, m) &&
      !leaveAt(person, m) &&
      !salaryForMonth(person, m),
  );
  if (noSalary.length > 0) {
    issues.push({
      level: 'error',
      code: 'NO_SALARY',
      message: `${tag} 적용할 급여 없음 ${noSalary.length}개월 (${noSalary[0]}부터, 계상 제외)`,
      month: noSalary[0],
      ...base,
    });
  }

  if (rateToBp(a.rate) === 0) {
    issues.push({
      level: 'info',
      code: 'ZERO_RATE',
      message: `${tag} 참여율 0% 배정 (과제 수 산정 제외, 계상액 0원)`,
      ...base,
    });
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
  for (const x of data.externalParticipations) {
    const person = persons.get(x.personId);
    if (person && rateToBp(x.rate) === 0) {
      issues.push({
        level: 'info',
        code: 'ZERO_RATE',
        message: `${person.name}: 외부 과제 [${x.title}] 참여율 0% (과제 수 산정 제외)`,
        personId: person.id,
        externalId: x.id,
      });
    }
  }
  issues.push(...validatePersonMonths(data, persons, projects));
  issues.push(...validateProjectTotals(data, cells));
  return issues;
}
