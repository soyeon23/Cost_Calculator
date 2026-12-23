/** 재직·참여 상태: 화면 '기준' 기간에 맞춘 판정 (수정 묶음 2, D59) */
import { describe, expect, it } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { scopeOptions } from '../../src/engine/yearView';
import { employmentOf, employmentReason, statusScope } from '../../src/ui/cards/employment';
import { assignment, dataset, person, project } from '../engine/fixtures';

const periods = [2025, 2026, 2027].map((y, i) => ({ year: i + 1, start: y === 2025 ? '2025-04' : `${y}-01`, end: `${y}-12` }));
const A = (personId: string, start: string, end: string, rate: number | null) => assignment({ personId, projectId: 'x', start, end, rate });
const years = (id: string, rates: (number | null)[]) => rates.map((r, i) => A(id, periods[i]!.start, periods[i]!.end, r));
const base = (extra: Partial<Dataset> = {}) => dataset({ persons: [person({ id: 'a' })], projects: [project({ id: 'x', periods })], ...extra });
const NOW = '2026-12';
/** 화면 '기준'에서 key를 고른 것과 같은 판정 */
const at = (d: Dataset, key: string, id = 'a', projectId?: string) => {
  const o = scopeOptions(d, projectId, `${NOW}-23`).options.find((x) => x.key === key)!;
  const e = employmentOf(d, d.persons.find((p) => p.id === id)!, statusScope(o, NOW));
  return e.undecided ? `${e.status} [참여율 미정]` : e.status;
};

describe('상태를 보는 기간', () => {
  const pick = (key: string, projectId?: string) => statusScope(scopeOptions(base(), projectId, `${NOW}-23`).options.find((x) => x.key === key), NOW);
  it('기준월이 들어 있는 연도·연차는 이번 달, 다른 기간은 전체, 전체 기간은 항상 전체', () => {
    expect(pick('y2026')).toMatchObject({ start: '2026-12', end: '2026-12', thisMonth: true });
    expect(pick('p2', 'x')).toMatchObject({ start: '2026-12', end: '2026-12', thisMonth: true });
    expect(pick('y2027')).toMatchObject({ start: '2027-01', end: '2027-12', label: '2027년', thisMonth: false });
    expect(pick('p1', 'x')).toMatchObject({ start: '2025-04', end: '2025-12', label: '1차', thisMonth: false });
    expect(pick('all')).toMatchObject({ start: '2025-04', end: '2027-12', thisMonth: false });
  });
  it('과제 기간이 없으면 이번 달', () => {
    expect(statusScope(undefined, NOW)).toMatchObject({ start: NOW, end: NOW, thisMonth: true });
  });
});

describe('참여율 미정도 참여 중', () => {
  it('사용자 예시: 1·2차 미정, 3차 51% → 2026년 참여 중 [참여율 미정], 2027년 참여 중', () => {
    const d = base({ assignments: years('a', [null, null, 51]) });
    expect(at(d, 'y2026')).toBe('참여 중 [참여율 미정]');
    expect(at(d, 'y2027')).toBe('참여 중');
    expect(at(d, 'all')).toBe('참여 중 [참여율 미정]');
  });
  it('사용자 예시: 1·2차 0%, 3차 51% → 2026년 대기, 2027년 참여 중', () => {
    const d = base({ assignments: years('a', [0, 0, 51]) });
    expect(at(d, 'y2026')).toBe('대기');
    expect(at(d, 'y2027')).toBe('참여 중');
  });
  it('0%(불참)만 있으면 미배정, 배정이 없어도 미배정', () => {
    expect(at(base({ assignments: years('a', [0, 0, 0]) }), 'y2026')).toBe('미배정');
    expect(at(base(), 'y2026')).toBe('미배정');
  });
  it('숫자 배정과 미정이 함께 있으면 참여 중 [참여율 미정], 외부 참여 과제도 참여', () => {
    const d = base({
      persons: [person({ id: 'a' }), person({ id: 'b' })],
      assignments: [A('a', '2026-01', '2026-12', 30), A('a', '2026-07', '2026-12', null)],
      externalParticipations: [{ id: 'e', personId: 'b', title: '외부', organization: '', role: 'member', start: '2027-03', end: '2027-03', rate: 10 }],
    });
    expect(at(d, 'y2026')).toBe('참여 중 [참여율 미정]');
    expect(at(d, 'y2026', 'b')).toBe('대기');
    expect(at(d, 'y2027', 'b')).toBe('참여 중');
  });
});

describe('상태 이유', () => {
  const why = (d: Dataset, key: string) => employmentReason(d, d.persons[0]!, statusScope(scopeOptions(d, undefined, `${NOW}-23`).options.find((x) => x.key === key), NOW));
  it('대기: 참여 없음(또는 불참) + 다음 참여, 다음이 없으면 마지막 참여', () => {
    expect(why(base({ assignments: [A('a', '2027-01', '2027-12', 51)] }), 'y2026')).toBe('2026-12 참여 없음 · 2027-01부터 참여');
    expect(why(base({ assignments: years('a', [0, 0, 51]) }), 'y2026')).toBe('2026-12 불참(0%) · 2027-01부터 참여');
    expect(why(base({ assignments: [A('a', '2025-04', '2026-06', 51)] }), 'y2027')).toBe('2027년 참여 없음 · 2026-06까지 참여');
  });
  it('참여율 미정 건수', () => {
    const d = base({ assignments: years('a', [null, null, 51]) });
    expect(why(d, 'y2025')).toBe('2025년 참여율 미정 1건');
    expect(why(d, 'y2026')).toBe('2026-12 참여율 미정 1건');
    expect(why(d, 'all')).toBe('전체 기간 참여율 미정 2건');
    expect(why(d, 'y2027')).toBe('2027년 참여 중');
  });
  it('입사 전 · 퇴사 · 휴직 · 미배정', () => {
    const p = (x: object, assignments = years('a', [30, 30, 30])) => base({ persons: [person({ id: 'a', ...x })], assignments });
    expect(why(p({ hireDate: '2027-03-26' }), 'y2026')).toBe('2027-03-26 입사 전 · 2027-03부터 참여');
    expect(why(p({ hireDate: '2027-03-26' }, []), 'y2026')).toBe('2027-03-26 입사 전 · 배정 없음');
    expect(why(p({ resignDate: '2026-06-30' }), 'y2027')).toBe('2026-06-30 퇴사');
    expect(why(p({ leaves: [{ start: '2026-10', end: '2027-03', type: '육아휴직' }] }), 'y2026')).toBe('육아휴직 2026-10~2027-03');
    expect(why(p({}, []), 'y2026')).toBe('배정 없음');
    expect(why(p({}, years('a', [0, 0, 0])), 'y2026')).toBe('모두 불참(0%)');
  });
});

describe('다른 기간은 한 달이라도 해당하면 그 상태 (참여 > 휴직 > 대기)', () => {
  it('참여가 한 달이라도 있으면 참여 중, 휴직만 있으면 휴직', () => {
    const leave = (start: string, end: string) => person({ id: 'a', leaves: [{ start, end, type: '육아휴직' }] });
    const some = base({ persons: [leave('2027-02', '2027-12')], assignments: years('a', [30, 30, 30]) });
    expect(at(some, 'y2027')).toBe('참여 중');
    // 배정이 있어도 한 해 내내 휴직이면 휴직
    expect(at(base({ persons: [leave('2027-01', '2027-12')], assignments: years('a', [30, 30, 30]) }), 'y2027')).toBe('휴직');
    expect(at(base({ persons: [leave('2027-06', '2027-06')], assignments: years('a', [30, 30, 0]) }), 'y2027')).toBe('휴직');
  });
  it('이번 달 기준이면 이번 달만 봄', () => {
    const d = base({ persons: [person({ id: 'a', leaves: [{ start: '2026-12', end: '2026-12', type: '병가' }] })], assignments: years('a', [30, 30, 30]) });
    expect(at(d, 'y2026')).toBe('휴직');
    expect(at(base({ assignments: [A('a', '2026-01', '2026-11', 30)] }), 'y2026')).toBe('대기');
  });
  it('퇴사는 그 기간 전체가 퇴사 후일 때만', () => {
    const d = base({ persons: [person({ id: 'a', resignDate: '2027-01-31' })], assignments: years('a', [30, 30, 30]) });
    expect(at(d, 'y2027')).toBe('참여 중');
    const e = base({ persons: [person({ id: 'a', resignDate: '2026-12-31' })], assignments: years('a', [30, 30, 30]) });
    expect([at(e, 'y2026'), at(e, 'y2027'), at(e, 'all')]).toEqual(['참여 중', '퇴사', '참여 중']);
  });
  it('입사 전 달의 배정은 참여로 세지 않음', () => {
    const d = base({ persons: [person({ id: 'a', hireDate: '2027-03-02' })], assignments: years('a', [30, 30, 30]) });
    expect([at(d, 'y2026'), at(d, 'y2027')]).toEqual(['대기', '참여 중']);
  });
  it('과제의 연차를 골라도 다른 과제 참여를 함께 봄', () => {
    const d = base({
      projects: [project({ id: 'x', periods }), project({ id: 'y', periods })],
      assignments: [{ ...A('a', '2025-04', '2025-12', 20), projectId: 'y' }, A('a', '2027-01', '2027-12', 20)],
    });
    expect(at(d, 'p1', 'a', 'x')).toBe('참여 중');
  });
});
