/** 추가 과제 여력 화면용 순수 함수 (D44) */
import { describe, expect, it } from 'vitest';
import { tagText } from '../../src/ui/calculator/tags';
import { diffText, fmtBp, newDraft, newScenario, periodError, scenarioErrors, scenarioTags } from '../../src/ui/capacity/model';
import { appendixData, appendixScenario } from '../engine/capacityFixture';

describe('입력 점검', () => {
  it('새 가상 과제: 이름·기간이 비어 있으면 저장 안 됨, 계산은 기간이 있어야', () => {
    const s = newScenario('cs1');
    expect(scenarioErrors(s)).toEqual(['가상 과제명을 입력하세요', '과제 기간(시작일~종료일)을 입력하세요']);
    expect(periodError({ start: '2027-07-01', end: '2027-06-30' })).toBe('시작일이 종료일보다 늦음');
    expect(periodError({ start: '2027-1', end: '2027-06' })).toBe('과제 기간: 날짜 형식을 확인하세요(예: 2025-04-01)');
    expect(periodError({ start: '2027-01', end: '2027-06' })).toBeUndefined();
  });

  it('가정 신규 채용: 월급여·입사일 형식', () => {
    const s = appendixScenario({ newHire: { monthlyPay: 0, hireDate: '2027', count: 1 }, announceDate: '2026-12' });
    expect(scenarioErrors(s)).toEqual(['공고일은 YYYY-MM-DD 형식', '신규 채용 가정: 월급여를 입력하세요', '신규 채용 가정: 입사일은 YYYY-MM 또는 YYYY-MM-DD 형식']);
  });
});

describe('이름표 (기본값과 다른 항목만)', () => {
  it('새 가상 과제는 새 과제와 같이 월 중 계산·반올림 이름표와 최소 참여율(설정의 기본값, 0이면 없음)', () => {
    expect(scenarioTags(newScenario('x'), []).map(tagText)).toEqual(['월 중 계산: 일할', '반올림: 천 원 · 구간 행별', '최소 참여율: 10%']);
    expect([newDraft('x', {}).minRate, newDraft('x', { newMinRate: 15 }).minRate, 'minRate' in newDraft('x', { newMinRate: 0 })]).toEqual([10, 15, false]);
  });

  it('부록 예시 설정', () => {
    const d = appendixData();
    const s = appendixScenario({
      piPersonId: 'B',
      minRate: 10,
      personIds: ['A', 'B'],
      newHire: { monthlyPay: 3_500_000, hireDate: '2027-01-01', count: 1 },
      raise: { rate: 5, target: 'activeAtStart' },
    });
    expect(scenarioTags(s, d.persons).map(tagText)).toEqual([
      '반올림: 원 · 월별',
      '공고일: 2026-12-01',
      '대상 인력: 2명',
      '연구책임자: 가상B',
      '최소 참여율: 10%',
      '가정: 신규 채용: 1명 · 월 3,500,000원',
      '가정: 연봉 인상: 5% · 가상 과제 시작일 기준 재직자',
    ]);
  });
});

it('표시', () => {
  expect([fmtBp(2000), fmtBp(3333), fmtBp(0)]).toEqual(['20%', '33.33%', '0%']);
  expect([diffText(-6_000_000), diffText(720_000), diffText(0)]).toEqual(['부족 6,000,000원', '남음 720,000원', '목표와 같음']);
});
