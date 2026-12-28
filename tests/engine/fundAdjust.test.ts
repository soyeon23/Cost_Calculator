/** 신규 과제 검토에서 만드는 과제의 끝자리 조정 (D96). 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset, Project } from '../../src/domain/types';
import { applyTail, defaultTailPerson, tailsOf } from '../../src/engine/fundAdjust';
import { goalSeek } from '../../src/engine/goalSeek';
import { planResplit } from '../../src/engine/periods';
import { computeReview, reviewToProject, type ReviewPick } from '../../src/engine/projectReview';
import { computeReport } from '../../src/engine/report';
import { parseBackupJson, serializeBackup } from '../../src/io/backup';
import { removalEffect, removePeople } from '../../src/store/removePeople';
import { dataset, person, salary } from './fixtures';

const pay = (won: number) => [{ effectiveFrom: '2020-01', components: salary(won) }];
const base = (): Dataset => ({
  ...dataset({ persons: [person({ id: 'A', name: '가상A', salaryHistory: pay(60_000_000) }), person({ id: 'B', name: '가상B', salaryHistory: pay(48_000_000) })] }),
  company: { size: 'sme', specialistRegistered: true },
});
const scenario = (over: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '신규', start: '2027-01-01', end: '2029-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-28T09:00', plan: { method: 'target' }, ...over,
});
const cash = (personId: string, rate: number): ReviewPick => ({ personId, role: 'member', rate, fund: 'cash' });
const inKind = (personId: string, rate: number): ReviewPick => ({ personId, role: 'member', rate, fund: 'inKind' });
function make(s: CapacityScenario, picks: ReviewPick[], chosen?: { cash?: string; inKind?: string }) {
  const d = base();
  let n = 0;
  const built = reviewToProject(d, s, picks, { projectId: 'p', newId: () => `a${n++}` });
  const tails = tailsOf(d, s, built);
  const picked = chosen ?? Object.fromEntries(tails.map((t) => [t.kind, defaultTailPerson(d, t, built)]));
  const done = applyTail(d, tails, built, picked);
  const next: Dataset = { ...d, projects: [done.project], assignments: built.assignments };
  return { tails, picked, done, next, report: computeReport(next) };
}
const byYear = (r: ReturnType<typeof computeReport>, id: string) => r.cells.filter((c) => c.personId === id).map((c) => c.amount);

describe('기간 전체 목표', () => {
  // 가상A 18,000,000 × 3 + 가상B 9,600,000 × 3 = 82,800,000
  const s = scenario({ targetCash: 82_821_000 });
  const picks = [cash('A', 30), cash('B', 20)];

  it('21,000원 부족 → 기본은 배정 금액이 가장 큰 가상A, 마지막 연차에 더해 목표와 같음', () => {
    const x = make(s, picks);
    expect(x.tails).toMatchObject([{ kind: 'cash', short: 21_000, small: true, personIds: ['A', 'B'] }]);
    expect(x.picked).toEqual({ cash: 'A' });
    expect(x.report.total).toEqual({ cash: 82_821_000, inKind: 0, total: 82_821_000 });
    expect(byYear(x.report, 'A')).toEqual([18_000_000, 18_000_000, 18_021_000]);
    expect(x.done.changes).toEqual([{ kind: 'cash', year: 3, personId: 'A', added: 21_000, fromBp: 3000, toBp: 3004 }]);
    expect(x.done.project).toMatchObject({ costMethod: 'finalRate', fundAdjust: { 3: { cash: { target: 27_621_000, personId: 'A' } } } });
    expect(x.next.assignments.map((a) => a.rate)).toEqual([30, 20]); // 참여율은 그대로
    expect(x.report.personMonths.every((m) => m.totalBp === (m.personId === 'A' ? 3000 : 2000))).toBe(true);
    expect(x.report.issues.filter((i) => i.code === 'FINAL_RATE_MISMATCH')).toHaveLength(1);
    expect(x.report.issues.filter((i) => i.code === 'FINAL_RATE_ADJUST_FAILED')).toEqual([]);
  });

  it('다른 사람을 고르면 그 사람에게, 조정 안 함이면 과제도 금액도 그대로', () => {
    expect(byYear(make(s, picks, { cash: 'B' }).report, 'B')).toEqual([9_600_000, 9_600_000, 9_621_000]);
    const none = make(s, picks, {});
    expect(none.report.total.total).toBe(82_800_000);
    expect([none.done.project.costMethod, none.done.project.fundAdjust, none.done.left.cash]).toEqual([undefined, undefined, 21_000]);
  });

  it('천 원 단위가 아닌 목표도 원 단위로 맞음', () => {
    expect(make({ ...s, targetCash: 82_800_777 }, picks).report.total.total).toBe(82_800_777);
  });

  it('현금·현물은 각각, 서로의 금액은 그대로', () => {
    const x = make(scenario({ targetCash: 54_010_000, targetInKind: 28_805_000 }), [cash('A', 30), inKind('B', 20)]);
    expect(x.picked).toEqual({ cash: 'A', inKind: 'B' });
    expect(x.report.total).toEqual({ cash: 54_010_000, inKind: 28_805_000, total: 82_815_000 });
    const one = make(scenario({ targetCash: 54_010_000, targetInKind: 28_805_000 }), [cash('A', 30), inKind('B', 20)], { inKind: 'B' });
    expect(one.report.total).toEqual({ cash: 54_000_000, inKind: 28_805_000, total: 82_805_000 });
  });

  it('끝자리보다 크게 모자라면 기본은 조정 안 함, 고르면 연봉의 100%까지', () => {
    const far = { ...s, targetCash: 200_000_000 };
    const x = make(far, picks);
    expect([x.tails[0]!.small, x.picked.cash, x.report.total.total]).toEqual([false, undefined, 82_800_000]);
    const forced = make(far, picks, { cash: 'A' });
    expect(byYear(forced.report, 'A').at(-1)).toBe(60_000_000);
    expect(forced.done.left.cash).toBe(200_000_000 - 124_800_000);
    expect(forced.report.issues.filter((i) => i.code === 'FINAL_RATE_ADJUST_FAILED')).toHaveLength(1);
  });

  it('목표를 넘었거나 목표에 맞춰 배정이 아니면 조정할 것이 없음', () => {
    const over = make({ ...s, targetCash: 80_000_000 }, picks, { cash: 'A' });
    expect([over.tails[0]!.short, over.done.project.fundAdjust, over.report.total.total]).toEqual([0, undefined, 82_800_000]);
    expect(make({ ...s, plan: { method: 'max' } }, picks).tails).toEqual([]);
  });

  it('배정 금액이 가장 큰 사람이 이미 100%면 다음 사람이 기본', () => {
    // 180,000,000 + 28,800,000
    expect(make({ ...s, targetCash: 208_810_000 }, [cash('A', 100), cash('B', 20)]).picked).toEqual({ cash: 'B' });
  });
});

it('연차별 목표: 모자란 연차마다 그 연차에 더함', () => {
  const x = make(scenario({ targetByYear: { 1: { cash: 18_001_000 }, 3: { cash: 18_002_000 } } }), [cash('A', 30)]);
  expect(byYear(x.report, 'A')).toEqual([18_001_000, 18_000_000, 18_002_000]);
});

it('자동 배정(목표 맞추기)의 남은 금액은 늘 끝자리로 보고, 만든 과제의 합계가 목표와 같음', () => {
  for (const [order, targetCash, end] of [[undefined, 50_000_000, '2027-12-31'], ['salary', 123_456_000, '2028-09-15'], ['even', 77_777_000, '2029-12-31']] as const) {
    const s = scenario({ targetCash, end, plan: { method: 'target', ...(order ? { order } : {}) }, funds: { A: 'cash', B: 'cash' } });
    const proposal = computeReview(base(), s, '2026-12-28').proposal!;
    const x = make(s, proposal.map((p) => ({ ...p, fund: 'cash' as const })));
    expect(x.tails[0]!.small).toBe(true);
    expect(x.report.total.cash).toBe(targetCash);
  }
});

describe('저장된 조정을 다루는 곳', () => {
  const made = () => make(scenario({ targetCash: 82_821_000 }), [cash('A', 30), cash('B', 20)]).next;
  it('백업으로 저장하고 다시 읽음, 없는 사람이면 실패', () => {
    const r = parseBackupJson(serializeBackup(made()));
    expect(r.ok && r.data.projects[0]!.fundAdjust).toEqual({ 3: { cash: { target: 27_621_000, personId: 'A' } } });
    const bad = made();
    bad.projects[0]!.fundAdjust![3]!.cash!.personId = 'ZZ';
    expect(parseBackupJson(JSON.stringify(bad)).ok).toBe(false);
  });
  it('사람을 지우면 함께 풀림', () => {
    expect(removalEffect(made(), ['A']).adjustments).toBe(1);
    expect(removePeople(made(), ['A']).projects[0]).not.toHaveProperty('fundAdjust');
    expect(removePeople(made(), ['B']).projects[0]!.fundAdjust).toBeDefined();
  });
  it('연차가 없어지면 확인창에 알리고 지움', () => {
    const p: Project = made().projects[0]!;
    const plan = planResplit({ before: p.periods, after: p.periods.slice(0, 2), costByYear: {}, fundAdjust: p.fundAdjust! });
    expect([plan.removed, plan.fundAdjust]).toEqual([['3차 현금 끝자리 조정 (목표 27,621,000원)'], undefined]);
  });
  it('그 연차·재원에 목표 금액 맞추기를 하면 해제한다고 알림', () => {
    const seek = (projectYear: number) => goalSeek(made(), { projectId: 'p', projectYear, fundType: 'cash', from: `${2026 + projectYear}-01-01`, target: 27_000_000, mode: 'proportional', designated: [], maxRates: {}, manualRates: {} }, () => 'n');
    expect([seek(3), seek(2)].map((r) => r.ok && !!r.clearsFinalRateAdjust)).toEqual([true, false]);
  });
});
