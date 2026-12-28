/**
 * '참여율 현황' (개편 4차 G2, D66): 기준일 하루의 사람별 합계·잔여·3책5공과 추가 가능 인건비. 순수 함수, 기준일은 화면에서 받는다.
 * - 합계 = 기준일에 진행 중인 과제의 참여율 합(외부 과제 포함, 미정은 0%). 잔여 = 참여율 상한 − 합계 (음수 가능).
 * - 추가 가능 인건비 = 기준일에 적용되는 연봉 × 잔여(음수면 0) ÷ 100, 12개월 기준. 프리셋 반올림 규칙(기본 천 원 미만 버림).
 * - 상한은 기준일에 참여한 내부 과제들의 프리셋 중 가장 엄격한 값 (검증과 같은 규칙).
 * - 이미 넣은 배정이 나중에 시작하거나 끝나 잔여가 바뀌면 그날들을 steps로, 지금보다 낮아지면 drop·lowest로 함께 준다 (D101).
 * - 월 단위 100% 초과는 여기서 판정하지 않는다(보고서의 RATE_OVER).
 */
import type { Dataset, Person } from '../domain/types';
import { endDateOf, isYmOrDate, startDateOf, ymOf } from '../domain/yearMonth';
import { resolvePreset } from '../rules';
import { excludedLeave, limitReached, type LimitReached } from './capacity';
import { annualTotal, applyRounding, RAW_DENOMINATOR, rateToBp, salaryForMonth } from './cost';
import { pairRate } from './pairRate';
import { dayAfter } from './split';
import { strictestLimits } from './validate';

export type Presence = 'active' | 'beforeHire' | 'afterResign' | 'leave';

export interface RateStatus {
  presence: Presence;
  totalBp: number;
  /** 합계 중 외부 과제 몫 */
  externalBp: number;
  /** 상한 − 합계. 음수면 초과 */
  remainingBp: number;
  /** 기준일에 참여율 미정 배정이 있음 (0%로 보고 합산) */
  undecided: boolean;
  concurrent: number;
  pi: number;
  maxConcurrent: number;
  maxPI: number;
  /** 과제를 하나 더하면 3책5공 상한을 넘음 (추가 과제 여력과 같은 판정, D58) */
  limit?: LimitReached;
  /** 기준일에 적용되는 연간 금액(원). 없으면 연봉 미입력 */
  annual?: number;
  /** 잔여 기준 연간 추가 가능 인건비(원) */
  amount?: number;
  /** 연차별 참여율 확인 권장 (참고): 합계가 CHECK_YEARS_BP 이상이거나 '연차별로 다르게'를 씀 */
  checkYears: boolean;
  /** 기준일 뒤에 잔여가 바뀌는 날들 (이미 넣은 배정·외부 과제의 시작·종료, 퇴사일까지). 없으면 빈 배열 (D101) */
  steps: RateStep[];
  /** 기준일의 잔여보다 처음으로 낮아지는 때 */
  drop?: RateStep;
  /** 기준일보다 낮아지는 사람만: 앞으로 가장 낮은 때(같은 값이면 처음)와 그 잔여의 연간 추가 가능 인건비(기준일 연봉) */
  lowest?: RateStep & { amount?: number };
}

/** 잔여가 바뀌는 날과 그 이유가 된 과제의 참여율 (직전 → 그날부터) */
export interface RateStep {
  from: string;
  remainingBp: number;
  causes: { name: string; fromBp: number; toBp: number }[];
}

/** 참고 표시 기준(규정 수치 아님): 합계가 이 값 이상이면 특정 해에 100%를 넘기 쉬움 */
export const CHECK_YEARS_BP = 9500;

const on = (x: { start: string; end: string }, date: string) => isYmOrDate(x.start) && isYmOrDate(x.end) && startDateOf(x.start) <= date && date <= endDateOf(x.end);

export function presenceAt(p: Person, date: string): Presence {
  if (p.hireDate && date < p.hireDate) return 'beforeHire';
  if (p.resignDate && date > p.resignDate) return 'afterResign';
  return excludedLeave(p, ymOf(date)) ? 'leave' : 'active';
}

/** 연간 금액 × 참여율, 프리셋 반올림 */
export function annualShare(d: Pick<Dataset, 'presets'>, annual: number, bp: number): number {
  return applyRounding((BigInt(annual) * BigInt(Math.max(0, bp)) * RAW_DENOMINATOR) / 10_000n, resolvePreset(d.presets, undefined).rounding);
}

export function computeRateStatus(d: Dataset, date: string): Map<string, RateStatus> {
  const projects = new Map(d.projects.map((p) => [p.id, p]));
  return new Map(
    d.persons.map((p): [string, RateStatus] => {
      const mine = d.assignments.filter((a) => a.personId === p.id && projects.has(a.projectId));
      const others = d.externalParticipations.filter((x) => x.personId === p.id);
      const dayAt = (day: string) => {
        const now = mine.filter((a) => on(a, day));
        const externals = others.filter((x) => on(x, day));
        const limits = strictestLimits((now.length > 0 ? now.map((a) => projects.get(a.projectId)!.rulePresetId) : [undefined]).map((id) => resolvePreset(d.presets, id)));
        const externalBp = externals.reduce((s, x) => s + rateToBp(x.rate), 0);
        const totalBp = externalBp + now.reduce((s, a) => s + rateToBp(a.rate ?? 0), 0);
        return { now, externals, limits, externalBp, totalBp, remainingBp: rateToBp(limits.maxRate) - totalBp };
      };
      const today = dayAt(date);
      const { now, externals, limits, externalBp, totalBp, remainingBp } = today;
      // 3책5공: 미산입 과제와 0%(불참)는 빼고, 미정은 넣는다 (검증과 같음)
      const counted = [
        ...now.filter((a) => a.rate !== 0 && projects.get(a.projectId)!.countsTowardLimit).map((a) => ({ key: `p:${a.projectId}`, role: a.role })),
        ...externals.filter((x) => x.rate > 0).map((x) => ({ key: `x:${x.id}`, role: x.role })),
      ];
      const concurrent = new Set(counted.map((c) => c.key)).size;
      const pi = new Set(counted.filter((c) => c.role === 'PI').map((c) => c.key)).size;
      const limit = limitReached({ concurrent, pi }, limits);
      // 이미 넣은 배정 때문에 앞으로 바뀌는 잔여 (D101). 그날 재직하지 않으면 넣을 수 있는 참여율이 아니라 뺀다
      const days = [...new Set([...mine, ...others].filter((x) => isYmOrDate(x.start) && isYmOrDate(x.end)).flatMap((x) => [startDateOf(x.start), dayAfter(endDateOf(x.end))]))]
        .filter((day) => day > date && presenceAt(p, day) !== 'beforeHire' && presenceAt(p, day) !== 'afterResign')
        .sort();
      const byProject = (x: typeof today) => {
        const out = new Map<string, { name: string; bp: number }>();
        const add = (key: string, name: string, bp: number) => out.set(key, { name, bp: bp + (out.get(key)?.bp ?? 0) });
        for (const a of x.now) add(`p:${a.projectId}`, projects.get(a.projectId)!.name || projects.get(a.projectId)!.code || '(과제명 없음)', rateToBp(a.rate ?? 0));
        for (const e of x.externals) add(`x:${e.id}`, e.title || '외부 과제', rateToBp(e.rate));
        return out;
      };
      const steps: RateStep[] = [];
      let before = today;
      for (const day of days) {
        const then = dayAt(day);
        if (then.remainingBp === before.remainingBp) continue;
        const [a, b] = [byProject(before), byProject(then)];
        const causes = [...new Set([...a.keys(), ...b.keys()])].map((key) => ({ name: (b.get(key) ?? a.get(key))!.name, fromBp: a.get(key)?.bp ?? 0, toBp: b.get(key)?.bp ?? 0 })).filter((c) => c.fromBp !== c.toBp);
        steps.push({ from: day, remainingBp: then.remainingBp, causes });
        before = then;
      }
      const drop = steps.find((x) => x.remainingBp < remainingBp);
      const lowest = drop && steps.reduce((m, x) => (x.remainingBp < m.remainingBp ? x : m), drop);
      const salary = salaryForMonth(p, ymOf(date));
      const annual = salary && annualTotal(salary.components);
      const byYear = [...new Set(mine.map((a) => a.projectId))].some((projectId) => pairRate(d, { personId: p.id, projectId }).kind === 'byYear');
      return [
        p.id,
        {
          presence: presenceAt(p, date),
          totalBp,
          externalBp,
          remainingBp,
          undecided: now.some((a) => a.rate === null),
          concurrent,
          pi,
          maxConcurrent: limits.maxConcurrent,
          maxPI: limits.maxPI,
          ...(limit ? { limit } : {}),
          ...(annual !== undefined ? { annual, amount: annualShare(d, annual, remainingBp) } : {}),
          checkYears: byYear || totalBp >= CHECK_YEARS_BP,
          steps,
          ...(drop && lowest ? { drop, lowest: { ...lowest, ...(annual !== undefined ? { amount: annualShare(d, annual, lowest.remainingBp) } : {}) } } : {}),
        },
      ];
    }),
  );
}

export interface RateSummary {
  /** 합계에 넣은 인원(기준일 재직, 휴직 아님)과 뺀 인원 */
  people: number;
  left: number;
  /** 잔여 참여율 합 (초과한 사람은 0). 인원 환산 = 합 ÷ 100% */
  remainingBp: number;
  /** 연봉 있는 인원 수와 추가 가능 인건비 합 */
  withSalary: number;
  amount: number;
  /** 연봉 없는 인원 수와 잔여 합 */
  noSalary: number;
  noSalaryBp: number;
  /** 동시수행 상한이라 새 과제에 참여할 수 없는 인원과 그 잔여·금액 (위 합계에 들어 있음) */
  limited: { people: number; remainingBp: number; amount: number };
  /** 앞으로 잔여가 줄어드는 인원과, 사람마다 가장 낮은 때의 잔여를 더한 합·금액 (줄지 않는 사람은 지금 값, D101) */
  later: { people: number; remainingBp: number; amount: number };
}

export function summarizeRates(status: Iterable<RateStatus>): RateSummary {
  const out: RateSummary = { people: 0, left: 0, remainingBp: 0, withSalary: 0, amount: 0, noSalary: 0, noSalaryBp: 0, limited: { people: 0, remainingBp: 0, amount: 0 }, later: { people: 0, remainingBp: 0, amount: 0 } };
  for (const s of status) {
    if (s.presence !== 'active') {
      out.left++;
      continue;
    }
    const bp = Math.max(0, s.remainingBp);
    out.people++;
    out.remainingBp += bp;
    if (s.lowest) out.later.people++;
    out.later.remainingBp += Math.max(0, (s.lowest ?? s).remainingBp);
    out.later.amount += (s.lowest ?? s).amount ?? 0;
    if (s.amount === undefined) {
      out.noSalary++;
      out.noSalaryBp += bp;
    } else {
      out.withSalary++;
      out.amount += s.amount;
    }
    if (s.limit?.concurrent !== undefined) {
      out.limited.people++;
      out.limited.remainingBp += bp;
      out.limited.amount += s.amount ?? 0;
    }
  }
  return out;
}
