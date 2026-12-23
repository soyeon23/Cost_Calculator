/**
 * '인원·참여율' 표의 열과 사람별 합계 (수정 묶음 3, D61). 순수 함수, 오늘 날짜는 화면에서 받는다.
 * - 열은 항상 연차 단위: 그 해에 걸친 연차마다 한 열. 해를 걸치는 연차는 두 해에서 같은 칸이 보인다.
 * - 합계: 그 해 월별 참여율 합계(외부 과제 포함) 중 가장 높은 달. 값과 초과 판정은 엔진 보고서(personMonths, RATE_OVER) 그대로.
 * - 잔여·잔여 금액은 계산기 '잔여' 열과 같은 함수(yearView.computeRemaining)를 화면에서 부른다.
 */
import type { Dataset, YearMonth } from '../domain/types';
import { isYmOrDate, startDateOf, ymOf, ymYear } from '../domain/yearMonth';
import type { CostReport } from './report';

export interface SheetColumn {
  key: string;
  projectId: string;
  projectYear: number;
  start: string;
  end: string;
  /** 연차가 그 해 안에 다 들어 있지 않음: 다른 해에도 같은 칸이 보임 */
  crosses: boolean;
}

/** 그 해에 진행하는 과제의 연차 열. 과제 등록 순 → 연차 순 */
export function sheetColumns(d: Pick<Dataset, 'projects'>, year: number, projectId?: string): SheetColumn[] {
  return d.projects
    .filter((p) => projectId === undefined || p.id === projectId)
    .flatMap((p) =>
      p.periods
        .filter((x) => isYmOrDate(x.start) && isYmOrDate(x.end) && ymYear(ymOf(x.start)) <= year && ymYear(ymOf(x.end)) >= year)
        .sort((a, b) => (startDateOf(a.start) < startDateOf(b.start) ? -1 : 1))
        .map((x) => ({
          key: `${p.id}|${x.year}`,
          projectId: p.id,
          projectYear: x.year,
          start: x.start,
          end: x.end,
          crosses: ymYear(ymOf(x.start)) !== year || ymYear(ymOf(x.end)) !== year,
        })),
    );
}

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
