/**
 * 계산기 요약의 과제별 표 (C10) + 연구수당 계상 한도 (B3, 고시 제26조①). 순수 함수, 금액은 모두 엔진 셀 값의 합.
 * - 현재 연차: 오늘이 들어 있는 연차. 시작 전이면 1차년도, 종료됐으면 마지막 연차의 값을 보여 주고 상태로 표시.
 * - 연구수당 한도 = 그 연차 인건비(현금 + 현물) × 프리셋 researchAllowanceRate(기본 0.2), 원 미만 절사.
 */
import type { Dataset, Project, ProjectPeriod } from '../../domain/types';
import { endDateOf, isYmOrDate, startDateOf } from '../../domain/yearMonth';
import { compareLaborCost } from '../../engine/laborCost';
import { missingInputs, missingText, type CostReport } from '../../engine/report';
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
  /** 협약 인건비 합계 (현금 + 현물, 재원별 값이 다 없으면 기존 합계, D46) */
  cap?: number;
  /** 재원별 협약 인건비 (넣은 것만) */
  agreedCash?: number;
  agreedInKind?: number;
  /** 협약 대비 % (소수 첫째 자리 내림 표시용 원값) */
  capPct?: number;
  /** 재원 하나라도, 또는 합계가 협약 인건비를 넘음 */
  overCap: boolean;
  /** 넘은 재원: '현금 초과' · '현물 초과' · '현금·현물 초과' (재원별 값이 있을 때만) */
  overText?: string;
  /** 연구수당 계상 한도 */
  allowance: number;
  /** 그 연차 금액에서 빠진 미입력: '연봉 미입력 1명 제외 · 참여율 미정 2건 제외' */
  missing?: string;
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

/** 협약 인건비 칸 글자: 합계 / 한쪽만 넣었으면 '현금 N' / 없으면 undefined(미입력) */
export function agreedText(y: ProjectYearRow): string | undefined {
  const n = (v: number) => v.toLocaleString('ko-KR');
  if (y.cap !== undefined) return n(y.cap);
  if (y.agreedCash !== undefined) return `현금 ${n(y.agreedCash)}`;
  if (y.agreedInKind !== undefined) return `현물 ${n(y.agreedInKind)}`;
  return undefined;
}

/** 재원별 비교 설명 (마우스를 올리면) */
export function agreedDetail(y: ProjectYearRow): string | undefined {
  const n = (v: number) => v.toLocaleString('ko-KR');
  const parts = [
    ...(y.agreedCash !== undefined ? [`현금 ${n(y.cash)} / 협약 ${n(y.agreedCash)}`] : []),
    ...(y.agreedInKind !== undefined ? [`현물 ${n(y.inKind)} / 협약 ${n(y.agreedInKind)}`] : []),
  ];
  return parts.length > 0 ? parts.join('\n') : undefined;
}

/** 과제의 모든 연차 값 (과제 패널) */
export function projectYears(d: Pick<Dataset, 'presets' | 'assignments'>, r: CostReport, p: Project): ProjectYearRow[] {
  const rate = allowanceRateOf(d, p);
  return [...p.periods]
    .filter((x: ProjectPeriod) => isYmOrDate(x.start) && isYmOrDate(x.end))
    .sort((a, b) => a.year - b.year)
    .map((x) => {
      const cells = r.cells.filter((c) => c.projectId === p.id && c.projectYear === x.year);
      const cash = cells.filter((c) => c.fundType === 'cash').reduce((s, c) => s + c.amount, 0);
      const inKind = cells.filter((c) => c.fundType === 'inKind').reduce((s, c) => s + c.amount, 0);
      const amount = cash + inKind;
      const missing = missingText(missingInputs(d, r, { projectId: p.id, projectYear: x.year }));
      const c = compareLaborCost(p, x.year, { cash, inKind });
      const cap = c.total;
      const overFunds = [c.over.cash && '현금', c.over.inKind && '현물'].filter(Boolean).join('·');
      return {
        year: x.year,
        start: x.start,
        end: x.end,
        amount,
        cash,
        inKind,
        ...(cap !== undefined ? { cap, capPct: cap > 0 ? (amount / cap) * 100 : undefined } : {}),
        ...(c.cash !== undefined ? { agreedCash: c.cash } : {}),
        ...(c.inKind !== undefined ? { agreedInKind: c.inKind } : {}),
        overCap: c.over.cash || c.over.inKind || c.over.total,
        ...(overFunds ? { overText: `${overFunds} 초과` } : {}),
        allowance: Math.floor(amount * rate),
        ...(missing ? { missing } : {}),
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
