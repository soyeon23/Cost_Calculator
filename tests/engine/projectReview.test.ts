/** 신규 과제 검토 (개편 4차 G3 부록, D68). 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset, Person } from '../../src/domain/types';
import { computeCapacity } from '../../src/engine/capacity';
import { openSalaryRecord } from '../../src/engine/estimate';
import { computeReview, reviewToProject } from '../../src/engine/projectReview';
import { computeReport } from '../../src/engine/report';
import { parseBackupValue } from '../../src/io/backup';
import { laterText } from '../../src/ui/capacity/review';
import { assignment, external, preset } from './fixtures';
import { appendixData } from './rateFixture';

const ROLES = { kind: 'roles', pi: { count: 1, minRate: 30 }, member: { count: 3, minRate: 20 } } as const;
const scenario = (over: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '2027 신규 과제(검토)', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', staffing: ROLES, piPersonId: 'E', savedAt: '2026-12-23T09:00', ...over,
});
const review = (d: Dataset = appendixData(), over: Partial<CapacityScenario> = {}) => {
  const r = computeReview(d, scenario(over));
  return { ...r, of: (id: string) => r.persons.find((p) => p.personId === id)! };
};
const only = (id: string, patch: Partial<Person>) => appendixData({ persons: (p) => (p.id === id ? { ...p, ...patch } : p) });
let seq = 0;
const newId = () => `n${++seq}`;

describe('부록 검토 1: 2027-01-01~2027-12-31, 책임 1명 × 30% + 참여 3명 × 20%', () => {
  it('투입 가능 참여율과 늘어나는 시점', () => {
    expect(review().persons.map((p) => [p.personId, p.usableBp / 100, ...p.later.map((x) => `${x.from} ${x.bp / 100}`)])).toEqual([
      ['A', 1, '2027-09 36'], ['B', 60, '2027-09 70'], ['C', 82, '2027-09 100'], ['D', 23, '2027-09 49'],
      ['E', 100], ['F', 25, '2027-09 40'], ['G', 40, '2027-09 50'], ['H', 70, '2027-09 80'],
    ]);
  });
  it('제외 사유와 역할: A 여유 부족, G 3책5공, D·F·H는 참여연구원만', () => {
    const r = review();
    expect(r.persons.map((p) => [p.personId, p.reason, p.canPI, p.canMember])).toEqual([
      ['A', 'low', false, false], ['B', undefined, true, true], ['C', undefined, true, true], ['D', undefined, false, true],
      ['E', undefined, true, true], ['F', undefined, false, true], ['G', 'limit', false, false], ['H', undefined, false, true],
    ]);
    expect(r.of('G')).toMatchObject({ concurrent: 5, limit: { concurrent: 5 } });
    expect(r.of('H')).toMatchObject({ pi: 3, limit: { pi: 3 } });
  });
  it('요약 360%(3.6명분), 충족, 제안 = 책임 E, 참여 C·H·B에 최소 참여율', () => {
    const r = review();
    expect(r.summary).toMatchObject({ people: 6, usableBp: 36_000, inKind: 28_800_000, cash: 0, noSalary: 5 });
    expect(r.verdict).toEqual({ ok: true, short: { pi: 0, member: 0, rateBp: 0 } });
    expect(r.proposal).toEqual([
      { personId: 'E', role: 'PI', rate: 30 }, { personId: 'C', role: 'member', rate: 20 }, { personId: 'H', role: 'member', rate: 20 }, { personId: 'B', role: 'member', rate: 20 },
    ]);
  });
  it('편성 가능 인건비: 가상B 48,000,000 × 60% × 12개월 → 28,800,000. 연봉이 없으면 없음', () => {
    expect(review().of('B').amount).toBe(28_800_000);
    expect(review().of('E').amount).toBeUndefined();
  });
});

describe('기존 과제 종료 시점과 과제 이름 (D88)', () => {
  /** 가상E가 과제X·Y에 참여. 새 과제 2027-01~2028-12 */
  const later = (rows: [projectId: string, start: string, end: string, rate: number | null][]) => {
    const d = appendixData();
    const x = { ...d, assignments: rows.map(([projectId, start, end, rate], i) => assignment({ id: `e${i}`, personId: 'E', projectId, start, end, rate })) };
    return laterText(review(x, { end: '2028-12-31' }).of('E')).replaceAll('협약변경 시 최대 ', '');
  };
  it('다른 달에 끝나면 두 줄, 하나면 한 줄. 과제 이름은 항상', () => {
    expect(later([['y', '2026-01', '2027-08', 11], ['x', '2026-01', '2027-12', 20]])).toBe('2027-09~ 80% (과제Y)\n2028-01~ 100% (과제X)');
    expect(later([['y', '2026-01', '2027-08', 11]])).toBe('2027-09~ 100% (과제Y)');
  });
  it('같은 달에 끝나면 한 줄에 두 과제. 끝나는 날이 달라도 마지막 날 기준', () => {
    expect(later([['x', '2026-01', '2027-08', 20], ['y', '2026-01', '2027-08', 11]])).toBe('2027-09~ 100% (과제X·과제Y)');
    expect(later([['x', '2026-01', '2027-08-15', 20], ['y', '2026-01', '2027-08-31', 11]])).toBe('2027-09~ 100% (과제X·과제Y)');
  });
  it('끝나지 않고 참여율만 줄면 종료와 구분, 미정 과제는 이유가 아님', () => {
    expect(later([['x', '2026-01', '2027-06', 50], ['x', '2027-07', '2028-12', 20]])).toBe('2027-07~ 80% (과제X 참여율 감소)');
    expect(later([['x', '2026-01', '2027-08', 20], ['y', '2026-01', '2027-08', null]])).toBe('2027-09~ 100% (과제X)');
  });
});

describe('부록 검토 2: 2027-09-01~2028-08-31', () => {
  it('과제Y가 끝난 뒤라 G도 가능, H는 책임도 가능', () => {
    const r = review(undefined, { start: '2027-09-01', end: '2028-08-31' });
    expect(r.persons.map((p) => p.usableBp / 100)).toEqual([36, 70, 100, 49, 100, 40, 50, 80]);
    expect(r.of('G')).toMatchObject({ concurrent: 4, canMember: true });
    expect(r.of('G').reason).toBeUndefined();
    expect(r.of('H')).toMatchObject({ pi: 2, canPI: true });
  });
});

describe('필요 인력', () => {
  it('부족한 역할과 인원, 제안 없음', () => {
    const r = review(undefined, { staffing: { kind: 'roles', pi: { count: 4, minRate: 50 }, member: { count: 9, minRate: 20 } } });
    expect(r.verdict).toEqual({ ok: false, short: { pi: 0, member: 4, rateBp: 0 } }); // 책임은 고른 E 한 명(D81), 참여 B·C·H·F·D
    expect(r.proposal).toBeUndefined();
  });
  it('총 필요 참여율: 큰 순서로 채우고 마지막 사람은 나머지만. 모자라면 부족한 참여율', () => {
    const ok = review(undefined, { staffing: { kind: 'total', rate: 300 } });
    expect(ok.proposal!.map((x) => [x.personId, x.rate])).toEqual([['E', 100], ['C', 82], ['H', 70], ['B', 48]]);
    const short = review(undefined, { staffing: { kind: 'total', rate: 400 } });
    expect(short.of('A').reason).toBeUndefined(); // 최소 참여율이 없으면 1%도 가능
    expect(short.verdict).toEqual({ ok: false, short: { pi: 0, member: 0, rateBp: 3900 } });
  });
  it('책임자는 고른 사람으로만 판정: E를 고르면 참여가 C 1명뿐, B(60%)를 고르면 충족', () => {
    const staffing = { kind: 'roles', pi: { count: 1, minRate: 50 }, member: { count: 2, minRate: 80 } } as const;
    expect(review(undefined, { staffing }).verdict).toEqual({ ok: false, short: { pi: 0, member: 1, rateBp: 0 } });
    const r = review(undefined, { staffing, piPersonId: 'B' });
    expect(r.proposal!.map((x) => [x.personId, x.role])).toEqual([['B', 'PI'], ['E', 'member'], ['C', 'member']]);
  });
  it('책임자만 필요하면 책임 상한에 닿은 사람은 3책5공으로 제외', () => {
    const r = review(undefined, { staffing: { kind: 'roles', pi: { count: 1, minRate: 30 } } });
    expect([r.of('H').reason, r.of('D').reason, r.of('B').reason]).toEqual(['limit', 'low', undefined]);
  });
  it('필요 인력이 없으면 판정하지 않음, 3책5공 미산입이면 상한을 보지 않음, 대상 인원', () => {
    const r = review(undefined, { staffing: undefined, countsTowardLimit: false, personIds: ['G', 'H'] });
    expect(r.persons.map((p) => [p.personId, p.reason, p.limit])).toEqual([['G', undefined, undefined], ['H', undefined, undefined]]);
    expect([r.verdict, r.proposal]).toEqual([undefined, undefined]);
  });
});

describe('재직·휴직·금액', () => {
  const B = { salaryHistory: [openSalaryRecord(48_000_000)] };
  it('입사 전·퇴사 후는 제외, 기간 일부만 재직하면 그 기간으로 계산', () => {
    expect(review(only('B', { ...B, hireDate: '2028-01-01' })).of('B')).toMatchObject({ reason: 'beforeHire', usableBp: 0, canMember: false });
    expect(review(only('B', { ...B, resignDate: '2026-12-31' })).of('B').reason).toBe('afterResign');
    const late = review(only('B', { ...B, hireDate: '2027-09-01' })).of('B');
    expect(late).toMatchObject({ usableBp: 7000, later: [], span: { start: '2027-09', end: '2027-12' }, amount: 11_200_000 }); // 48,000,000 × 70% × 4/12
  });
  it('휴직인 달은 투입·금액에서 빼고, 내내 휴직이면 제외', () => {
    const leave = (start: string, end: string) => ({ ...B, leaves: [{ start, end, type: '육아휴직' as const }] });
    expect(review(only('B', leave('2027-01', '2027-12'))).of('B').reason).toBe('leave');
    expect(review(only('B', leave('2027-01', '2027-08'))).of('B')).toMatchObject({ usableBp: 7000, amount: 11_200_000 });
  });
  it('월 중 시작·종료는 일할, 연봉이 바뀌면 달마다 그때 연봉, 천 원 미만 버림', () => {
    expect(review(only('B', B), { start: '2027-04-16', end: '2027-05-31' }).of('B').amount).toBe(3_600_000); // 2,400,000 × (15/30 + 1)
    const raised = { salaryHistory: [openSalaryRecord(48_000_000, '2026-01'), { ...openSalaryRecord(60_000_000, '2027-07'), openStart: undefined }] as Person['salaryHistory'] };
    expect(review(only('B', raised)).of('B').amount).toBe(32_400_000);
    expect(review(only('B', { salaryHistory: [openSalaryRecord(50_001_234)] })).of('B').amount).toBe(30_000_000);
  });
  it('공고일 6개월 전 이후 입사자만 현금 가능. 공고일이 없으면 모두 현물', () => {
    const d = only('B', { ...B, hireDate: '2026-08-01' });
    expect(review(d).of('B').fund).toBe('inKind');
    const r = review(d, { announceDate: '2026-12-20' });
    expect(r.persons.filter((p) => p.fund === 'cash').map((p) => p.personId)).toEqual(['B']);
    expect(r.summary).toMatchObject({ inKind: 0, cash: 28_800_000 });
  });
  it('전문연구사업자 신고: 입사일·공고일이 없어도 재직자 전원 현금 가능. 끄면 현물 (D76)', () => {
    const d = only('B', { ...B, hireDate: undefined });
    const on = (x: Dataset): Dataset => ({ ...x, company: { ...x.company, specialistRegistered: true } });
    expect(review(d).of('B')).toMatchObject({ fund: 'inKind' });
    expect(review(d).of('B').specialist).toBeUndefined();
    const r = review(on(d));
    expect(r.of('B')).toMatchObject({ fund: 'cash', specialist: true, fundReason: '전문연구사업자 신고 · 고시 제65조④제2호' });
    expect(r.persons.every((p) => p.fund === 'cash')).toBe(true);
    expect(r.summary).toMatchObject({ inKind: 0, cash: 28_800_000 });
    // 신규채용 요건에도 맞으면 근거에 둘 다, 과제 기간에 재직하지 않으면 판정하지 않음, 대기업이어도 신고 기준
    const both = review(on(only('B', { ...B, hireDate: '2026-08-01' })), { announceDate: '2026-12-20' }).of('B').fundReason!;
    expect(both).toContain('제65조④제2호');
    expect(both).toContain('제65조④제1호');
    expect(review(on(only('B', { ...B, resignDate: '2026-12-31' }))).of('B').fund).toBe('inKind');
    // 이 검토의 판정일 뿐, 만든 과제의 배정 재원은 그대로 현물
    expect(reviewToProject(on(d), scenario(), [{ personId: 'B', role: 'member', rate: 20 }], { projectId: 'new', newId }).assignments[0]!.fundSource).toBe('inKind');
  });
  it('외부 과제 포함, 미정은 0%로 보고 표시, 가장 엄격한 프리셋', () => {
    const d = appendixData();
    const x = { ...d, externalParticipations: [external({ personId: 'E', start: '2027-06', end: '2027-06', rate: 40 })], assignments: d.assignments.map((a) => (a.id === 'B-x' ? { ...a, rate: null } : a)) };
    expect(review(x).of('E')).toMatchObject({ usableBp: 6000, later: [{ from: '2027-07', bp: 10_000, projects: [{ name: expect.any(String) }] }], concurrent: 1 });
    expect(review(x).of('B')).toMatchObject({ usableBp: 9000, undecided: true, concurrent: 2 });
    const strict = { ...d, presets: [...d.presets, preset({ id: 's', maxTotalRate: 90, maxConcurrentProjects: 2 })], projects: d.projects.map((p) => (p.id === 'y' ? { ...p, rulePresetId: 's' } : p)) };
    expect(review(strict).of('B')).toMatchObject({ usableBp: 5000, maxConcurrent: 2, reason: 'limit' });
  });
  it('내내 참여율이 같으면 기존 여력 계산(월 단위)의 참여율·금액과 같음', () => {
    const over = { start: '2027-01', end: '2027-08', staffing: undefined };
    const month = computeCapacity(appendixData(), scenario(over));
    const r = review(undefined, over);
    for (const p of month.persons.filter((x) => x.personId !== 'G')) expect([p.personId, r.of(p.personId).usableBp]).toEqual([p.personId, p.months[0]!.usableBp]);
    expect(r.of('B').amount).toBe(month.persons.find((p) => p.personId === 'B')!.amount);
  });
});

describe('과제 만들기와 저장', () => {
  it('제안대로 만들면 사람마다 총 사업기간 배정 한 줄, 참여율·3책5공 오류 없음. 원래 데이터는 그대로', () => {
    const d = only('E', { hireDate: '2027-03-02' });
    const before = JSON.stringify(d);
    const { project, assignments } = reviewToProject(d, scenario({ announceDate: '2026-12-20' }), review().proposal!, { projectId: 'new', newId });
    expect(project).toMatchObject({ id: 'new', name: '2027 신규 과제(검토)', countsTowardLimit: true, periods: [{ year: 1, start: '2027-01', end: '2027-12' }] });
    expect(assignments.map((a) => [a.personId, a.role, a.rate, a.start, a.end, a.fundSource, a.autoSpan])).toEqual([
      ['E', 'PI', 30, '2027-03-02', '2027-12', 'cashNewHire', true],
      ['C', 'member', 20, '2027-01', '2027-12', 'inKind', true],
      ['H', 'member', 20, '2027-01', '2027-12', 'inKind', true],
      ['B', 'member', 20, '2027-01', '2027-12', 'inKind', true],
    ]);
    expect(JSON.stringify(d)).toBe(before);
    const codes = computeReport({ ...d, projects: [...d.projects, project], assignments: [...d.assignments, ...assignments] }).issues.map((i) => i.code);
    expect(codes.filter((c) => ['RATE_OVER', 'CONCURRENT_OVER', 'PI_OVER', 'BEFORE_HIRE', 'OUT_OF_PERIOD'].includes(c))).toEqual([]);
  });
  it('필요 인력은 백업에 저장되고, 잘못된 값은 거절', () => {
    const d = { ...appendixData(), capacityScenarios: [scenario(), scenario({ id: 't', staffing: { kind: 'total', rate: 300 } })] };
    const ok = parseBackupValue(JSON.parse(JSON.stringify(d)));
    expect(ok.ok && ok.data.capacityScenarios?.map((s) => s.staffing)).toEqual([ROLES, { kind: 'total', rate: 300 }]);
    const bad = { ...d, capacityScenarios: [scenario({ staffing: { kind: 'roles', member: { count: 0, minRate: 20 } } })] };
    expect(parseBackupValue(bad).ok).toBe(false);
  });
  it('기간이 없거나 잘못되면 빈 결과', () => {
    expect(review(undefined, { start: '', end: '' }).persons).toEqual([]);
  });
});
