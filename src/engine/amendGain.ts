/**
 * 연봉 인상 시 협약변경으로 확보 가능한 참여율 (D93, 참고값). 순수 함수.
 * - 과제마다 새 참여율 = 기존 참여율 × 협약 당시 연봉 ÷ 현재 연봉 (0.01% 올림: 인건비가 협약 때보다 모자라지 않게). 확보 = 기존 − 새 참여율
 * - 협약 당시 연봉 = 급여 이력에서 과제 시작월에 적용되는 연봉, 현재 연봉 = 기준일의 연봉. 이력이 없거나 같거나 내렸으면 없음
 * - 기준일에 진행 중인 내부 과제만. 외부 과제는 다른 기관의 협약이라 뺌. 미정은 뺌
 * - 잔여·추가 가능 인건비·신규 과제 검토에는 넣지 않는다
 */
import type { Dataset } from '../domain/types';
import { endDateOf, isYmOrDate, startDateOf, ymOf } from '../domain/yearMonth';
import { annualTotal, rateToBp, salaryForMonth } from './cost';
import { presenceAt } from './rateStatus';

export interface AmendGain {
  /** 확보 가능한 참여율 합 (bp) */
  bp: number;
  projects: { projectId: string; name: string; fromBp: number; toBp: number }[];
}

export function computeAmendGain(d: Dataset, date: string): Map<string, AmendGain> {
  const out = new Map<string, AmendGain>();
  for (const p of d.persons) {
    const now = salaryForMonth(p, ymOf(date));
    const annual = now && annualTotal(now.components);
    if (!annual || presenceAt(p, date) !== 'active') continue;
    const projects = d.projects.flatMap((x) => {
      const start = x.periods.map((y) => y.start).filter(isYmOrDate).map(startDateOf).sort()[0];
      const agreed = start && salaryForMonth(p, ymOf(start));
      const before = agreed ? annualTotal(agreed.components) : 0;
      if (before <= 0 || before >= annual) return [];
      const fromBp = d.assignments
        .filter((a) => a.personId === p.id && a.projectId === x.id && isYmOrDate(a.start) && isYmOrDate(a.end) && startDateOf(a.start) <= date && date <= endDateOf(a.end))
        .reduce((n, a) => n + rateToBp(a.rate ?? 0), 0);
      const toBp = Number((BigInt(fromBp) * BigInt(before) + BigInt(annual) - 1n) / BigInt(annual));
      return toBp < fromBp ? [{ projectId: x.id, name: x.name || x.code, fromBp, toBp }] : [];
    });
    if (projects.length > 0) out.set(p.id, { bp: projects.reduce((n, x) => n + x.fromBp - x.toBp, 0), projects });
  }
  return out;
}
