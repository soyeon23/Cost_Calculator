/**
 * 계산기 요약의 과제별 표 (C10) + 연구수당 계상 한도 (B3, 고시 제26조①). 순수 함수, 금액은 모두 엔진 셀 값의 합.
 * - 현재 연차: 오늘이 들어 있는 연차. 시작 전이면 1차년도, 종료됐으면 마지막 연차의 값을 보여 주고 상태로 표시.
 * - 연구수당 한도 = 그 연차 인건비(현금 + 현물) × 프리셋 researchAllowanceRate(기본 0.2), 원 미만 절사.
 */
import type { Dataset, Project, ProjectPeriod } from '../../domain/types';
import { endDateOf, isYmOrDate, startDateOf } from '../../domain/yearMonth';
import type { CostReport } from '../../engine/report';
import { DEFAULT_PRESET, resolvePreset } from '../../rules';

export type YearState = 'current' | 'before' | 'after' | 'noPeriod';

export interface ProjectYearRow {
  year: number;
  start: string;
  end: string;
  /** 그 연차 계상액 (현금 + 현물) */
  amount: number;
  cash: number;
  inKind: number;
  cap?: number;
  /** 한도 대비 % (소수 첫째 자리 내림 표시용 원값) */
  capPct?: number;
  overCap: boolean;
  /** 연구수당 계상 한도 */
  allowance: number;
}

export interface ProjectTableRow {
  projectId: string;
  name: string;
  state: YearState;
  /** 표에 보여 줄 연차 (noPeriod면 없음) */
  current?: ProjectYearRow;
  /** 전체 기간 합계 */
  total: number;
}

export const allowanceRateOf = (d: Pick<Dataset, 'presets'>, p: Project) =>
  resolvePreset(d.presets, p.rulePresetId).researchAllowanceRate ?? DEFAULT_PRESET.researchAllowanceRate!;

/** 과제의 모든 연차 값 (과제 패널) */
export function projectYears(d: Pick<Dataset, 'presets'>, r: CostReport, p: Project): ProjectYearRow[] {
  const rate = allowanceRateOf(d, p);
  return [...p.periods]
    .filter((x: ProjectPeriod) => isYmOrDate(x.start) && isYmOrDate(x.end))
    .sort((a, b) => a.year - b.year)
    .map((x) => {
      const cells = r.cells.filter((c) => c.projectId === p.id && c.projectYear === x.year);
      const cash = cells.filter((c) => c.fundType === 'cash').reduce((s, c) => s + c.amount, 0);
      const inKind = cells.filter((c) => c.fundType === 'inKind').reduce((s, c) => s + c.amount, 0);
      const amount = cash + inKind;
      const cap = p.laborCostCapByYear?.[x.year];
      return {
        year: x.year,
        start: x.start,
        end: x.end,
        amount,
        cash,
        inKind,
        ...(cap !== undefined ? { cap, capPct: cap > 0 ? (amount / cap) * 100 : undefined } : {}),
        overCap: cap !== undefined && amount > cap,
        allowance: Math.floor(amount * rate),
      };
    });
}

/** 과제별 표: 등록 순. today = YYYY-MM-DD */
export function projectTable(d: Dataset, r: CostReport, today: string): ProjectTableRow[] {
  return d.projects.map((p) => {
    const years = projectYears(d, r, p);
    const total = r.projects.find((x) => x.projectId === p.id)?.total.total ?? 0;
    const base = { projectId: p.id, name: p.name || p.code || '(과제명 없음)', total };
    if (years.length === 0) return { ...base, state: 'noPeriod' as const };
    const cur = years.find((y) => startDateOf(y.start) <= today && today <= endDateOf(y.end));
    if (cur) return { ...base, state: 'current' as const, current: cur };
    if (today < startDateOf(years[0]!.start)) return { ...base, state: 'before' as const, current: years[0]! };
    if (today > endDateOf(years.at(-1)!.end)) return { ...base, state: 'after' as const, current: years.at(-1)! };
    // 연차 사이 빈 기간: 다음 연차
    return { ...base, state: 'before' as const, current: years.find((y) => today < startDateOf(y.start))! };
  });
}
