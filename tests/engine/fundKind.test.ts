/** 지급구분 제안(D77)과 과제 안의 재원 하나로(D78). 이름·금액은 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { Assignment, CapacityScenario, Dataset, FundSource } from '../../src/domain/types';
import { openSalaryRecord } from '../../src/engine/estimate';
import { DEFAULT_IN_KIND_POSITIONS, isInKindPosition, mixedFundPairs, suggestFundKind, unifyFund } from '../../src/engine/fundKind';
import { mainFundSource, setPairRate } from '../../src/engine/pairRate';
import { computeReview, reviewToProject } from '../../src/engine/projectReview';
import { computeReport } from '../../src/engine/report';
import { parseBackupValue } from '../../src/io/backup';
import { assignment, dataset, person, project } from './fixtures';

const YEARS = [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
];
const row = (id: string, projectId: string, year: 1 | 2, fundSource: FundSource, rate = 20): Assignment =>
  assignment({ id, personId: 'a', projectId, start: YEARS[year - 1]!.start, end: YEARS[year - 1]!.end, rate, fundSource, autoYear: year });
const base = (assignments: Assignment[]): Dataset =>
  dataset({ persons: [person({ id: 'a', name: '가상A', salaryHistory: [openSalaryRecord(48_000_000)] })], projects: ['x', 'y'].map((id) => project({ id, name: `과제${id.toUpperCase()}`, periods: YEARS })), assignments });
const mixed = (d: Dataset) => computeReport(d).issues.filter((i) => i.code === 'FUND_MIXED_IN_PROJECT');

describe('같은 사람·같은 과제의 재원은 하나 (FUND_MIXED_IN_PROJECT)', () => {
  it('1차 현물·2차 현금이면 경고 1건. 금액 확정 여부에는 영향 없음', () => {
    const d = base([row('1', 'x', 1, 'inKind'), row('2', 'x', 2, 'cashMinistry')]);
    expect(mixed(d)).toMatchObject([{ level: 'warning', personId: 'a', projectId: 'x' }]);
    expect(mixed(d)[0]!.message).toContain('2025-04~2025-12 현물, 2026-01~2026-12 현금-중앙행정기관 인정');
    expect(computeReport(d).isComplete).toBe(true);
  });
  it('과제X 현물·과제Y 현금이면 경고 없음', () => {
    expect(mixed(base([row('1', 'x', 1, 'inKind'), row('2', 'x', 2, 'inKind'), row('3', 'y', 1, 'cashMinistry'), row('4', 'y', 2, 'cashMinistry')]))).toEqual([]);
  });
  it('하나로 맞추기: 참여 일수의 합이 가장 긴 재원으로, 참여율·기간은 그대로. 다른 과제는 그대로, 이미 하나면 같은 목록', () => {
    const d = base([row('1', 'x', 1, 'inKind', 10), row('2', 'x', 2, 'cashMinistry', 30), row('3', 'y', 1, 'inKind')]);
    const next = unifyFund(d, 'a', 'x');
    expect(next).toEqual([{ ...d.assignments[0], fundSource: 'cashMinistry' }, d.assignments[1], d.assignments[2]]); // 275일 < 365일
    expect(mixedFundPairs(next)).toEqual([]);
    expect(unifyFund({ assignments: next }, 'a', 'x')).toBe(next);
    // 짧은 구간 둘을 더하면 더 긴 재원, 같은 길이면 먼저 시작한 쪽
    const part = (id: string, start: string, end: string, fundSource: FundSource) => assignment({ id, personId: 'a', projectId: 'x', start, end, rate: 10, fundSource });
    expect(mainFundSource([part('1', '2026-01', '2026-04', 'inKind'), part('2', '2026-05', '2026-10', 'cashMinistry'), part('3', '2026-11', '2027-02', 'inKind')])).toBe('inKind');
    expect(mainFundSource([part('2', '2027-01', '2027-12', 'cashMinistry'), part('1', '2026-01', '2026-12', 'inKind')])).toBe('inKind');
  });
  it('총 사업기간 하나로 합칠 때도 같은 기준', () => {
    const d = base([row('1', 'x', 1, 'inKind', 10), row('2', 'x', 2, 'cashMinistry', 30)]);
    expect(setPairRate(d, { personId: 'a', projectId: 'x', rate: 25, newId: () => 'n' }, true)).toMatchObject([{ id: '1', rate: 25, fundSource: 'cashMinistry' }]);
  });
});

describe('지급구분 제안', () => {
  it('직급: 기본 목록과 이어 붙인 직급은 현물, 일부만 겹치면 아님', () => {
    const is = (t: string) => isInKindPosition(t, DEFAULT_IN_KIND_POSITIONS);
    expect(['대표', '사장', '부사장', '전무', '상무', '이사', '연구소장', '대표이사', '대표 이사', '상무이사'].every(is)).toBe(true);
    expect(['책임연구원', '이사보', '수석', '부장', '연구소', ''].some(is)).toBe(false);
  });
  it('직급이 있으면 직급으로, 없으면 기존 과제로(모두 현물 → 현물, 하나라도 현금 → 현금, 없음 → 현물). 불참 0%는 보지 않음', () => {
    const of = (position: string, assignments: Assignment[] = [], inKindPositions?: string[]) => {
      const d = base(assignments);
      return suggestFundKind({ ...d, company: { ...d.company, ...(inKindPositions ? { inKindPositions } : {}) } }, { id: 'a', position });
    };
    const cash = row('1', 'x', 1, 'cashMinistry');
    const inKind = row('2', 'y', 1, 'inKind');
    expect(of('이사', [cash])).toEqual({ kind: 'inKind', why: "직급 '이사': 현물 우선 직급" });
    expect(of('책임연구원', [inKind])).toEqual({ kind: 'cash', why: "직급 '책임연구원': 현물 우선 직급 아님" });
    expect(of('이사', [], ['팀장']).kind).toBe('cash');
    expect(of('이사', [], []).kind).toBe('cash');
    expect(of(' ', [inKind])).toEqual({ kind: 'inKind', why: '직급 없음 · 기존 과제가 모두 현물' });
    expect(of('', [inKind, cash])).toEqual({ kind: 'cash', why: '직급 없음 · 기존 과제에 현금 있음' });
    expect(of('', [inKind, { ...cash, rate: 0 }]).kind).toBe('inKind');
    expect(of('')).toEqual({ kind: 'inKind', why: '직급·기존 과제 없음' });
  });
});

describe('신규 과제 검토의 지급구분', () => {
  const scenario = (over: Partial<CapacityScenario> = {}): CapacityScenario => ({ id: 's', name: '신규', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-23T09:00', ...over });
  const pay = { salaryHistory: [openSalaryRecord(12_000_000)] };
  const data = (specialistRegistered: boolean): Dataset =>
    dataset({
      company: { size: 'sme', specialistRegistered },
      persons: [person({ id: 'a', name: '가상A', position: '이사', ...pay }), person({ id: 'b', name: '가상B', position: '책임', ...pay }), person({ id: 'c', name: '가상C', position: '선임', hireDate: '2026-10-01', ...pay })],
    });
  const kinds = (d: Dataset, s = scenario()) => computeReview(d, s).persons.map((p) => [p.personId, p.fund, p.canCash]);

  it('기본은 제안값, 고르면 고른 값. 요약 합계도 그 값 기준', () => {
    expect(kinds(data(true))).toEqual([['a', 'inKind', true], ['b', 'cash', true], ['c', 'cash', true]]);
    expect(computeReview(data(true), scenario()).summary).toMatchObject({ inKind: 12_000_000, cash: 24_000_000 });
    const s = scenario({ funds: { a: 'cash', b: 'inKind', c: 'inKind' } });
    expect(kinds(data(true), s)).toEqual([['a', 'cash', true], ['b', 'inKind', true], ['c', 'inKind', true]]);
    expect(computeReview(data(true), s).summary).toMatchObject({ inKind: 24_000_000, cash: 12_000_000 });
  });
  it('현금 가능이 아닌 사람은 현금을 골라 두었어도 현물 고정, 제안도 없음', () => {
    const s = scenario({ announceDate: '2026-12-20', funds: { b: 'cash' } });
    expect(kinds(data(false), s)).toEqual([['a', 'inKind', false], ['b', 'inKind', false], ['c', 'cash', true]]);
    expect(computeReview(data(false), s).persons[1]!.suggested).toBeUndefined();
  });
  it('과제를 만들 때 반영: 신규채용 요건에 맞으면 현금-신규채용, 아니면 현금-전문연구사업자. 근거가 없으면 현물', () => {
    const picks = (['a', 'b', 'c'] as const).map((personId) => ({ personId, role: 'member' as const, rate: 10, fund: personId === 'a' ? ('inKind' as const) : ('cash' as const) }));
    let n = 0;
    const made = (d: Dataset) => reviewToProject(d, scenario({ announceDate: '2026-12-20' }), picks, { projectId: 'new', newId: () => `n${++n}` }).assignments.map((a) => a.fundSource);
    expect(made(data(true))).toEqual(['inKind', 'cashSpecialist', 'cashNewHire']);
    expect(made(data(false))).toEqual(['inKind', 'inKind', 'cashNewHire']);
  });
  it('백업에 고른 값과 현물 우선 직급이 남고, 잘못된 값은 거절', () => {
    const d: Dataset = { ...data(true), capacityScenarios: [scenario({ funds: { a: 'cash' } })] };
    d.company = { ...d.company, inKindPositions: ['팀장'] };
    const r = parseBackupValue(JSON.parse(JSON.stringify(d)));
    expect(r.ok && [r.data.capacityScenarios![0]!.funds, r.data.company.inKindPositions]).toEqual([{ a: 'cash' }, ['팀장']]);
    expect(parseBackupValue({ ...d, capacityScenarios: [{ ...scenario(), funds: { a: '현금' } }] }).ok).toBe(false);
  });
});
