/**
 * 사람별 배정 창의 연도별 합계 (수정 묶음 3, D61·D63). 순수 함수.
 * 그 해 월별 참여율 합계(외부 과제 포함) 중 가장 높은 달. 값과 초과 판정은 엔진 보고서(personMonths, RATE_OVER) 그대로.
 * (첫 화면 '참여율 현황'의 합계는 기준일 하루 기준이라 rateStatus.ts를 쓴다)
 */
import type { YearMonth } from '../domain/types';
import { ymYear } from '../domain/yearMonth';
import type { CostReport } from './report';

export interface YearTotal {
  /** 가장 높은 달의 참여율 합계 (bp, 미정은 0%) */
  maxBp: number;
  /** 그 달 (처음 나오는 달) */
  month?: YearMonth;
  /** 그 해에 참여율 미정 배정이 있음 */
  undecided: boolean;
  /** 상한을 넘은 달(엔진 RATE_OVER)과 그 달에 참여율이 있는 과제 */
  overMonths: YearMonth[];
  overProjects: Set<string>;
}

export const NO_TOTAL: YearTotal = { maxBp: 0, undecided: false, overMonths: [], overProjects: new Set() };

/** 사람마다 그 해의 합계. 참여가 없는 사람은 들어 있지 않음(NO_TOTAL) */
export function yearTotals(r: Pick<CostReport, 'personMonths' | 'issues'>, year: number): Map<string, YearTotal> {
  const over = new Set(r.issues.filter((i) => i.code === 'RATE_OVER' && i.personId && i.month).map((i) => `${i.personId}|${i.month}`));
  const out = new Map<string, YearTotal>();
  for (const m of r.personMonths) {
    if (ymYear(m.month) !== year) continue;
    const t = out.get(m.personId) ?? { maxBp: 0, undecided: false, overMonths: [], overProjects: new Set<string>() };
    if (m.totalBp > t.maxBp) Object.assign(t, { maxBp: m.totalBp, month: m.month });
    if (m.items.some((i) => i.undecided)) t.undecided = true;
    if (over.has(`${m.personId}|${m.month}`)) {
      t.overMonths.push(m.month);
      for (const i of m.items) if (i.kind === 'project' && i.rateBp > 0) t.overProjects.add(i.id);
    }
    out.set(m.personId, t);
  }
  return out;
}

/** '77%', 미정이 있으면 '40%+' */
export const totalText = (t: YearTotal) => `${t.maxBp / 100}%${t.undecided ? '+' : ''}`;
