/** 계산기 목록 도구: 통합 검색 · 상태별 인원 수 · 정렬 (C6~C9) */
import { describe, expect, it } from 'vitest';
import { computeReport } from '../../src/engine/report';
import { employmentOf } from '../../src/ui/cards/employment';
import { personStatus, rateSummary } from '../../src/ui/cards/model';
import { employmentCounts, inProject, matchesQuery, sortItems } from '../../src/ui/cards/listTools';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const d = dataset({
  persons: [
    person({ id: 'a', name: '김가상', position: '책임연구원', salaryByYear: { 2026: salary(60_000_000) } }),
    person({ id: 'b', name: '이예시', position: '연구원', salaryByYear: { 2026: salary(40_000_000) } }),
    person({ id: 'c', name: '박샘플', position: '선임연구원', salaryByYear: { 2026: salary(50_000_000) } }),
    person({ id: 'z', name: '정임시', position: '연구원', resignDate: '2026-03-31' }),
  ],
  projects: [
    project({ id: 'p1', name: '가상 과제 가', code: 'RS-0000-00000001', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] }),
    project({ id: 'p2', name: '가상 과제 나', code: 'RS-0000-00000002', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] }),
  ],
  assignments: [
    assignment({ id: 'x1', personId: 'a', projectId: 'p1', start: '2026-01', end: '2026-12', rate: 70, role: 'PI', fundSource: 'cashNewHire' }),
    assignment({ id: 'x2', personId: 'a', projectId: 'p2', start: '2026-01', end: '2026-12', rate: 40 }),
    assignment({ id: 'x3', personId: 'b', projectId: 'p2', start: '2026-01', end: '2026-12', rate: 20 }),
  ],
});
const r = computeReport(d);
const items = d.persons.map((p, index) => {
  const rate = rateSummary(d, r, p.id);
  const status = personStatus(d, r, p, rate);
  return { person: p, rate, status, idle: !d.assignments.some((a) => a.personId === p.id), reasonRank: 0, index, emp: employmentOf(d, p, { start: '2026-06', end: '2026-06' }).status };
});
const find = (q: string) => items.filter((x) => matchesQuery(d, x.person, x.status, x.emp, q)).map((x) => x.person.id);

describe('통합 검색', () => {
  it('이름 · 직급 · 과제명 · 과제번호 · 역할 · 재원 · 상태', () => {
    expect(find('김가')).toEqual(['a']);
    expect(find('선임')).toEqual(['c']);
    expect(find('과제 나')).toEqual(['a', 'b']);
    expect(find('00000001')).toEqual(['a']);
    expect(find('연구책임자')).toEqual(['a']);
    expect(find('신규채용')).toEqual(['a']);
    expect(find('참여율 초과')).toEqual(['a']);
    expect(find('퇴사')).toEqual(['z']);
    expect(find('미배정')).toEqual(['c']);
    expect(find('')).toEqual(['a', 'b', 'c', 'z']);
  });
  it('띄어 쓴 낱말은 모두 맞아야 함', () => {
    expect(find('연구원 과제')).toEqual(['a', 'b']); // 책임연구원도 '연구원'
    expect(find('연구원 00000001')).toEqual(['a']);
    expect(find('정임시 과제')).toEqual([]);
  });
});

describe('상태별 인원 수 · 과제 거르기', () => {
  it('겹치지 않게 셈', () => {
    expect(employmentCounts(items.map((x) => x.emp))).toEqual({ total: 4, '참여 중': 2, 대기: 0, 미배정: 1, 휴직: 0, 퇴사: 1 });
  });
  it('과제에 배정이 있는 사람', () => {
    expect(d.persons.filter((p) => inProject(d, p.id, 'p1')).map((p) => p.id)).toEqual(['a']);
  });
});

describe('정렬', () => {
  const cost = (id: string) => r.persons.find((p) => p.personId === id)?.total.total ?? 0;
  const ids = (k: Parameters<typeof sortItems>[1]) => sortItems(items, k, cost).map((x) => x.person.id);
  it('배정 없음은 항상 맨 아래, 같은 값은 등록 순', () => {
    expect(ids('problem')).toEqual(['a', 'b', 'c', 'z']);
    expect(ids('name')).toEqual(['a', 'b', 'c', 'z']);
    expect(ids('cost')).toEqual(['a', 'b', 'c', 'z']);
    expect(ids('rate')).toEqual(['a', 'b', 'c', 'z']);
  });
  it('이름순은 가나다', () => {
    const named = items.map((x) => ({ ...x, idle: false }));
    expect(sortItems(named, 'name', cost).map((x) => x.person.name)).toEqual(['김가상', '박샘플', '이예시', '정임시']);
    expect(sortItems(named, 'cost', cost).map((x) => x.person.id)).toEqual(['a', 'b', 'c', 'z']);
    expect(sortItems(named, 'rate', cost).map((x) => x.person.id)).toEqual(['a', 'b', 'c', 'z']);
  });
});
