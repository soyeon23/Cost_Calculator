/** 이름표: 기본값이면 숨기고 다르면 '항목: 값' (단계 C1) */
import { describe, expect, it } from 'vitest';
import { assignmentTags, fullRange, personTags, projectTags, tagText } from '../../src/ui/calculator/tags';
import { assignment, person, project } from '../engine/fixtures';

const pj = project({ id: 'pj', periods: [{ year: 1, start: '2026-01', end: '2026-12' }, { year: 2, start: '2027-01', end: '2027-12' }] });
const texts = (ts: { label: string; value: string }[]) => ts.map(tagText);

describe('배정 이름표', () => {
  it('과제 전체 기간 · 참여연구원 · 현물이면 없음', () => {
    expect(assignmentTags(assignment({ id: 'a', personId: 'p', projectId: 'pj', start: '2026-01', end: '2027-12', role: 'member', fundSource: 'inKind' }), pj)).toEqual([]);
  });
  it('다른 항목만, 줄이지 않은 글자로', () => {
    const a = assignment({ id: 'a', personId: 'p', projectId: 'pj', start: '2027-03', end: '2027-06', role: 'PI', fundSource: 'cashNewHire' });
    expect(texts(assignmentTags(a, pj))).toEqual(['기간: 2027-03~2027-06', '역할: 연구책임자', '재원: 현금-신규채용']);
    expect(texts(assignmentTags({ ...a, start: '2026-07-16', end: '2026-12-31', role: 'member', fundSource: 'cashMinistry' }, pj))).toEqual([
      '기간: 2026-07-16~2026-12-31',
      '재원: 현금-중앙행정기관 인정',
    ]);
  });
});

describe('과제 이름표', () => {
  it('값이 없는 이전 과제는 없음', () => {
    expect(projectTags(pj, [])).toEqual([]);
  });
  it('새 과제 기본값(일할 · 천 원 구간 행별)은 보임, 한 달은 숨김', () => {
    expect(texts(projectTags({ ...pj, partialMonth: 'daily', roundingOverride: { unit: 1000, position: 'row' } }, []))).toEqual([
      '월 중 계산: 일할',
      '반올림: 천 원 · 구간 행별',
    ]);
    expect(projectTags({ ...pj, partialMonth: 'full' }, [])).toEqual([]);
  });
  it('최종 참여율 · 끝자리 조정', () => {
    const p = { ...pj, partialMonth: 'half' as const, roundingOverride: { unit: 1, position: 'month' as const }, costMethod: 'finalRate' as const, finalRateAdjust: { 1: { target: 1, personId: 'B' } } };
    expect(texts(projectTags(p, [person({ id: 'B', name: '가상B' })]))).toEqual(['월 중 계산: 반월', '반올림: 원 · 월별', '표기: 최종 참여율', '끝자리 조정: 1차년도 가상B']);
  });
});

describe('인력 이름표', () => {
  it('퇴사일과 휴직 유형 · 기간', () => {
    const p = person({ id: 'p', resignDate: '2027-06-30', leaves: [{ start: '2027-01', end: '2027-03', type: '육아휴직' }] });
    expect(texts(personTags(p))).toEqual(['퇴사: 2027-06-30', '휴직: 육아휴직 2027-01~2027-03']);
    expect(personTags(person({ id: 'p' }))).toEqual([]);
  });
  it('기간은 줄이지 않음', () => {
    expect(fullRange({ start: '2027-01', end: '2027-06' })).toBe('2027-01~2027-06');
    expect(fullRange({ start: '2027-01', end: '2027-01' })).toBe('2027-01');
  });
});
