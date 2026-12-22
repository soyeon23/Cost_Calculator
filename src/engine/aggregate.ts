/**
 * 과제·연차·인원별 집계 (순수 함수)
 *
 * 반올림 위치 (D38, 과제마다 effectiveRounding)
 * - 셀별(기본·기존 동작): 월별 정확값(RawAmount)을 '과제 × 인원 × 연차 × 재원' 셀(CostCell) 단위로 합산한 뒤
 *   (재원은 현물 / 현금-신규채용 / 현금-전문연구사업자 / 현금-중앙행정기관 인정. 현금 = 현금 재원 셋의 합)
 *   셀마다 1회만 반올림한다.
 * - 구간 행별: 셀 안을 행(배정 × 연차 × 같은 급여가 이어지는 구간)으로 나눠 행마다 반올림하고, 셀 금액 = 행 금액의 합.
 * - 월별: 월 계상액마다 반올림하고, 셀 금액 = 월 금액의 합.
 * - 그보다 위의 모든 합계(인원 합계, 연차 합계, 과제 합계, 현금+현물 합계)는
 *   반올림된 셀 금액의 단순 합이다. 따라서 항상
 *   '합계 = 현금 + 현물', '과제 합계 = 인원별 금액의 합 = 연차별 금액의 합'이 성립한다.
 */
import type { Dataset, FundSource, FundType } from '../domain/types';
import { resolvePreset } from '../rules';
import { applyRounding, computeCostLines, effectiveRounding, FINE_SCALE, type CostLine, type RawAmount } from './cost';
import { compareYm, ymToIndex } from '../domain/yearMonth';
import type { RoundingRule, YearMonth } from '../domain/types';

/** 구간 행: 배정 × 연차 × 같은 급여(또는 출산전후휴가 지급액)가 이어지는 달 (D38) */
export interface CostRow {
  assignmentId: string;
  projectId: string;
  personId: string;
  projectYear: number;
  fundType: FundType;
  fundSource: FundSource;
  salaryFrom: YearMonth;
  start: YearMonth;
  end: YearMonth;
  /** 계상 개월 (계상 비율의 합, 예: 2.5) */
  months: number;
  raw: RawAmount;
  /** 과제 반올림 단위로 행마다 반올림한 금액 */
  amount: number;
}

function roundingFor(data: Pick<Dataset, 'projects' | 'presets'>): Map<string, Required<RoundingRule>> {
  return new Map(data.projects.map((p) => [p.id, effectiveRounding(p, resolvePreset(data.presets, p.rulePresetId))]));
}

/** 월별 계상 내역을 구간 행으로 묶음 (배정 순서 · 월 순서) */
export function computeRows(data: Pick<Dataset, 'projects' | 'presets'>, lines: readonly CostLine[]): CostRow[] {
  const rules = roundingFor(data);
  const order = new Map<string, number>();
  for (const l of lines) if (!order.has(l.assignmentId)) order.set(l.assignmentId, order.size);
  const sorted = [...lines].sort((a, b) => order.get(a.assignmentId)! - order.get(b.assignmentId)! || compareYm(a.month, b.month));
  const rows: (Omit<CostRow, 'amount' | 'months'> & { fine: bigint; leavePay: boolean })[] = [];
  for (const l of sorted) {
    const last = rows.at(-1);
    const leavePay = !!l.leavePay;
    if (
      last &&
      last.assignmentId === l.assignmentId &&
      last.projectYear === l.projectYear &&
      last.salaryFrom === l.salaryFrom &&
      last.fundSource === l.fundSource &&
      last.leavePay === leavePay &&
      ymToIndex(l.month) === ymToIndex(last.end) + 1
    ) {
      last.end = l.month;
      last.raw += l.raw;
      last.fine += l.fraction;
    } else {
      rows.push({
        assignmentId: l.assignmentId,
        projectId: l.projectId,
        personId: l.personId,
        projectYear: l.projectYear,
        fundType: l.fundType,
        fundSource: l.fundSource,
        salaryFrom: l.salaryFrom,
        start: l.month,
        end: l.month,
        raw: l.raw,
        fine: l.fraction,
        leavePay,
      });
    }
  }
  return rows.map(({ fine, leavePay: _lp, ...r }) => {
    const rule = rules.get(r.projectId);
    if (!rule) throw new Error(`과제를 찾을 수 없음: ${r.projectId}`);
    return { ...r, months: Number(fine) / Number(FINE_SCALE), amount: applyRounding(r.raw, rule) };
  });
}

/** 반올림 1회 적용 단위 */
export interface CostCell {
  projectId: string;
  personId: string;
  projectYear: number;
  /** 현금 / 현물 */
  fundType: FundType;
  /** 재원 (현금은 근거별로 셀을 나눔) */
  fundSource: FundSource;
  /** 셀 안 월별 정확값의 합 */
  raw: RawAmount;
  /** 반올림된 금액(원) */
  amount: number;
}

export interface CostSummary {
  cash: number;
  inKind: number;
  /** 항상 cash + inKind */
  total: number;
}

export const EMPTY_SUMMARY: CostSummary = { cash: 0, inKind: 0, total: 0 };

/** 월별 계상 내역을 셀로 묶고, 과제 프리셋의 반올림을 셀마다 1회 적용 */
export function computeCells(
  data: Pick<Dataset, 'projects' | 'presets'>,
  lines: readonly CostLine[],
): CostCell[] {
  const rules = roundingFor(data);
  const cellKey = (x: { projectId: string; personId: string; projectYear: number; fundSource: FundSource }) =>
    JSON.stringify([x.projectId, x.personId, x.projectYear, x.fundSource]);
  const cells = new Map<string, CostCell>();
  for (const l of lines) {
    const rule = rules.get(l.projectId);
    if (!rule) throw new Error(`과제를 찾을 수 없음: ${l.projectId}`);
    const key = cellKey(l);
    const monthAmount = rule.position === 'month' ? applyRounding(l.raw, rule) : 0;
    const cell = cells.get(key);
    if (cell) {
      cell.raw += l.raw;
      cell.amount += monthAmount;
    } else
      cells.set(key, {
        projectId: l.projectId,
        personId: l.personId,
        projectYear: l.projectYear,
        fundType: l.fundType,
        fundSource: l.fundSource,
        raw: l.raw,
        amount: monthAmount,
      });
  }
  // 구간 행별: 셀 금액 = 행 금액의 합
  const rowSums = new Map<string, number>();
  if ([...rules.values()].some((r) => r.position === 'row')) {
    const rowLines = lines.filter((l) => rules.get(l.projectId)!.position === 'row');
    for (const r of computeRows(data, rowLines)) rowSums.set(cellKey(r), (rowSums.get(cellKey(r)) ?? 0) + r.amount);
  }
  return [...cells.entries()].map(([key, c]) => {
    const rule = rules.get(c.projectId)!;
    if (rule.position === 'cell') return { ...c, amount: applyRounding(c.raw, rule) };
    if (rule.position === 'row') return { ...c, amount: rowSums.get(key) ?? 0 };
    return c;
  });
}

/** 반올림된 셀 금액의 단순 합 */
export function sumCells(cells: readonly CostCell[]): CostSummary {
  let cash = 0;
  let inKind = 0;
  for (const c of cells) {
    if (c.fundType === 'cash') cash += c.amount;
    else inKind += c.amount;
  }
  return { cash, inKind, total: cash + inKind };
}

function groupBy<K, T>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const bucket = map.get(k);
    if (bucket) bucket.push(item);
    else map.set(k, [item]);
  }
  return map;
}

export interface PersonTotal {
  personId: string;
  total: CostSummary;
}

export interface ProjectYearReport {
  projectYear: number;
  total: CostSummary;
  byPerson: PersonTotal[];
}

export interface ProjectReport {
  projectId: string;
  total: CostSummary;
  byYear: ProjectYearReport[];
  byPerson: PersonTotal[];
}

const personTotals = (cells: readonly CostCell[]): PersonTotal[] =>
  [...groupBy(cells, (c) => c.personId)].map(([personId, pc]) => ({ personId, total: sumCells(pc) }));

/** 과제별 → 연차별 → 인원별 계상표 */
export function aggregateByProject(data: Pick<Dataset, 'projects'>, cells: readonly CostCell[]): ProjectReport[] {
  const byProject = groupBy(cells, (c) => c.projectId);
  return data.projects.map((project) => {
    const projectCells = byProject.get(project.id) ?? [];
    const byYearMap = groupBy(projectCells, (c) => c.projectYear);
    const byYear = [...project.periods]
      .sort((a, b) => a.year - b.year)
      .map((period) => {
        const yc = byYearMap.get(period.year) ?? [];
        return { projectYear: period.year, total: sumCells(yc), byPerson: personTotals(yc) };
      });
    return {
      projectId: project.id,
      total: sumCells(projectCells),
      byYear,
      byPerson: personTotals(projectCells),
    };
  });
}

export interface PersonReport {
  personId: string;
  total: CostSummary;
  byProject: { projectId: string; total: CostSummary }[];
}

/** 인원별 → 과제별 집계 (반올림된 셀의 합) */
export function aggregateByPerson(cells: readonly CostCell[]): PersonReport[] {
  return [...groupBy(cells, (c) => c.personId)].map(([personId, pc]) => ({
    personId,
    total: sumCells(pc),
    byProject: [...groupBy(pc, (c) => c.projectId)].map(([projectId, ppc]) => ({
      projectId,
      total: sumCells(ppc),
    })),
  }));
}

/** 데이터셋 → 셀 (월별 전개 + 셀 반올림) */
export function computeCellsFromData(data: Dataset): CostCell[] {
  return computeCells(data, computeCostLines(data));
}
