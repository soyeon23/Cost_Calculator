/** 검토안을 가정으로 포함 (수정 묶음 5 · 6번, D80). 부록 8명, 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset, ReviewPick } from '../../src/domain/types';
import { assumedScenarios, assumptionProblems, withAssumptions, type AssumedScenario } from '../../src/engine/assumptions';
import { computeReview } from '../../src/engine/projectReview';
import { computeRateStatus } from '../../src/engine/rateStatus';
import { computeReport } from '../../src/engine/report';
import { parseBackupValue } from '../../src/io/backup';
import { assumedText, assumeBlock, periodText } from '../../src/ui/capacity/review';
import { appendixData, TODAY } from './rateFixture';

const scenario = (id: string, over: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id, name: `신규${id}`, start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-23T09:00', ...over,
});
const pick = (personId: string, rate: number, role: ReviewPick['role'] = 'member', fund: ReviewPick['fund'] = 'inKind'): ReviewPick => ({ personId, rate, role, fund });
const A = scenario('A', { assumed: [pick('E', 30, 'PI'), pick('C', 20)] });
const B = scenario('B', { assumed: [pick('E', 25), pick('B', 40)] });
const withS = (...list: CapacityScenario[]): Dataset => ({ ...appendixData(), capacityScenarios: list });
/** 검토안을 볼 때와 같은 계산 → 사람 id: [투입 가능 %, 동시수행, 책임] */
const view = (d: Dataset, s: CapacityScenario) => Object.fromEntries(computeReview(withAssumptions(d, s.id), s).persons.map((p) => [p.personId, [p.usableBp / 100, p.concurrent, p.pi]]));

describe('다른 검토안에 반영', () => {
  it('신규A(가상E 30%·가상C 20%)를 포함하고 신규B 검토: E 70%, C 62%, 동시수행 +1씩. 나머지는 그대로', () => {
    const b = scenario('B');
    const before = view(withS({ ...A, assumed: undefined } as never, b), b);
    const after = view(withS(A, b), b);
    expect([before.E, before.C]).toEqual([[100, 0, 0], [82, 1, 0]]);
    expect([after.E, after.C]).toEqual([[70, 1, 1], [62, 2, 0]]);
    for (const id of ['A', 'B', 'D', 'F', 'G', 'H']) expect(after[id]).toEqual(before[id]);
  });

  it('신규A·신규B를 모두 켬: 신규C에는 둘 다, A를 볼 때는 B만, B를 볼 때는 A만', () => {
    const c = scenario('C');
    const d = withS(A, B, c);
    const inC = view(d, c);
    expect([inC.E, inC.C, inC.B]).toEqual([[45, 2, 1], [62, 2, 0], [20, 3, 0]]);
    const inA = view(d, A);
    expect([inA.E, inA.C, inA.B]).toEqual([[75, 1, 0], [82, 1, 0], [20, 3, 0]]);
    const inB = view(d, B);
    expect([inB.E, inB.C, inB.B]).toEqual([[70, 1, 1], [62, 2, 0], [60, 2, 0]]);
    expect(assumedText(assumedScenarios(d, 'C'))).toBe('신규A(2027-01~12), 신규B(2027-01~12)');
    // 켠 순서와 상관없이 같음
    expect(view(withS(c, B, A), c)).toEqual(inC);
  });

  it('기간이 겹치지 않으면 영향 없음, 3책5공 미산입 가정은 과제 수에 넣지 않음', () => {
    const later = scenario('B', { start: '2028-01-01', end: '2028-12-31' });
    expect(view(withS(A, later), later).E).toEqual([100, 0, 0]);
    const b = scenario('B');
    expect(view(withS({ ...A, countsTowardLimit: false }, b), b).E).toEqual([70, 0, 0]);
  });

  it('값은 켤 때 그대로: 다른 가정이나 필요 인력이 바뀌어도 고정한 참여율을 씀', () => {
    const b = scenario('B');
    const changed = { ...A, staffing: { kind: 'roles', pi: { count: 1, minRate: 90 } } as const, funds: { E: 'cash' as const } };
    expect(view(withS(changed, b), b).E).toEqual([70, 1, 1]);
  });
});

describe('참여율 현황', () => {
  it('가상E 합계 0% → 30%(기준 시점이 과제 기간 안일 때), 시작 전이면 그대로', () => {
    const d = withS(A);
    expect(computeRateStatus(d, '2027-01-01').get('E')).toMatchObject({ totalBp: 0, concurrent: 0 });
    expect(computeRateStatus(withAssumptions(d), '2027-01-01').get('E')).toMatchObject({ totalBp: 3000, remainingBp: 7000, concurrent: 1, pi: 1 });
    expect(computeRateStatus(withAssumptions(d), TODAY).get('E')).toMatchObject({ totalBp: 0, concurrent: 0 });
  });
});

describe('실제 데이터는 그대로', () => {
  it('켜도 원본을 바꾸지 않고, 보고서·금액은 켜기 전과 같음. 켜진 것이 없으면 같은 데이터', () => {
    const d = withS(A, B);
    const copy = structuredClone(d);
    const merged = withAssumptions(d);
    expect(d).toEqual(copy);
    expect(merged.projects.slice(0, d.projects.length)).toEqual(d.projects);
    expect(merged.assignments).toHaveLength(d.assignments.length + 4);
    expect(computeReport(d)).toEqual(computeReport(appendixData()));
    const off = withS(scenario('A'));
    expect(withAssumptions(off)).toBe(off);
    expect(withAssumptions(withS(A), 'A').projects).toHaveLength(d.projects.length);
  });
  it('백업 왕복, 잘못된 값은 거절, 이전 백업(값 없음)은 꺼진 상태', () => {
    const r = parseBackupValue(JSON.parse(JSON.stringify(withS(A, scenario('B')))));
    expect(r.ok && r.data.capacityScenarios!.map((s) => s.assumed)).toEqual([A.assumed, undefined]);
    expect(parseBackupValue(withS({ ...A, assumed: [{ personId: 'E', role: 'member', rate: 130 }] })).ok).toBe(false);
  });
});

describe('켤 수 있는지 · 다시 확인 필요', () => {
  it('제안이 없거나 필요 인력이 모자라면 이유', () => {
    const of = (over: Partial<CapacityScenario>) => assumeBlock(computeReview(appendixData(), scenario('A', over)));
    expect(of({})).toBe('배정 제안 없음 · 필요 인력을 넣고 저장하세요');
    expect(of({ staffing: { kind: 'roles', member: { count: 9, minRate: 20 } } })).toBe('부족: 참여연구원 3명');
    expect(of({ staffing: { kind: 'roles', member: { count: 2, minRate: 20 } } })).toBeUndefined();
  });
  it('맞으면 없음. 참여율 넘음·3책5공·퇴사·지운 사람·현금 근거 없음을 사람마다', () => {
    const of = (d: Dataset, s: CapacityScenario) => assumptionProblems(d, s as AssumedScenario).map((x) => [x.personId, x.kind]);
    expect(of(withS(A, B), A)).toEqual([]);
    const full = scenario('B', { assumed: [pick('E', 80)] });
    expect(of(withS(A, full), A)).toEqual([['E', 'over']]);
    expect(of(withS(A, full), full)).toEqual([['E', 'over']]);
    const bad = scenario('A', { assumed: [pick('G', 5), pick('H', 5, 'PI'), pick('H', 5), pick('Z', 10), pick('E', 10, 'member', 'cash')] });
    expect(of(withS(bad), bad)).toEqual([['G', 'limit'], ['H', 'limit'], ['Z', 'missing'], ['E', 'fund']]);
    const gone = { ...withS(A), persons: appendixData({ persons: (p) => (p.id === 'E' ? { ...p, resignDate: '2026-12-31' } : p) }).persons };
    expect(of(gone, A)).toEqual([['E', 'absent']]);
    // 지운 사람은 계산에서 빠질 뿐 오류가 나지 않음
    expect(withAssumptions(withS(bad)).assignments.filter((a) => a.personId === 'Z')).toEqual([]);
  });
  it('기간 글자: 같은 해는 월만, 해를 넘기면 모두, 한 달이면 한 번', () => {
    expect([['2027-01-01', '2027-12-31'], ['2027-04', '2028-12-31'], ['2027-04', '2027-04']].map(([start, end]) => periodText({ start: start!, end: end! }))).toEqual(['2027-01~12', '2027-04~2028-12', '2027-04']);
  });
});
