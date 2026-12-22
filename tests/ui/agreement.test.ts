/** 협약 기간 → 연차 자동 분할 (C11) */
import { describe, expect, it } from 'vitest';
import { splitAgreement } from '../../src/engine/periods';
import { splitAgreement as fromPanel } from '../../src/ui/panels/agreement';

it('과제 패널 쪽 이름은 엔진 함수와 같은 것 (엔진으로 옮김, D44)', () => expect(fromPanel).toBe(splitAgreement));

const p = (start: string, end: string) => splitAgreement(start, end)?.map((x) => [x.year, x.start, x.end]);

describe('12개월 단위 분할', () => {
  it('월로 넣으면 월로: 2026-04~2028-12 → 3개 연차, 마지막은 협약 종료까지', () => {
    expect(p('2026-04', '2028-12')).toEqual([
      [1, '2026-04', '2027-03'],
      [2, '2027-04', '2028-03'],
      [3, '2028-04', '2028-12'],
    ]);
    expect(p('2026-01', '2026-12')).toEqual([[1, '2026-01', '2026-12']]);
  });
  it('1일 시작: 2026-04-01 → 1차 2026-04-01~2027-03-31 (1일·말일 날짜는 월로 씀)', () => {
    expect(p('2026-04-01', '2027-03-31')).toEqual([[1, '2026-04', '2027-03']]);
    expect(p('2026-04-01', '2028-03-31')).toEqual([
      [1, '2026-04', '2027-03'],
      [2, '2027-04', '2028-03'],
    ]);
  });
  it('월 중 시작: 2026-07-16 → 1차 2026-07-16~2027-07-15 (부록 과제 2026-07-16~2026-12-31)', () => {
    expect(p('2026-07-16', '2026-12-31')).toEqual([[1, '2026-07-16', '2026-12']]);
    expect(p('2026-07-16', '2028-07-15')).toEqual([
      [1, '2026-07-16', '2027-07-15'],
      [2, '2027-07-16', '2028-07-15'],
    ]);
  });
  it('윤년 2월 29일 시작: 1차 2028-02-29~2029-02-28, 2차 2029-03-01~ (1년 뒤 전날까지)', () => {
    expect(p('2028-02-29', '2031-02-28')).toEqual([
      [1, '2028-02-29', '2029-02'],
      [2, '2029-03', '2030-02'],
      [3, '2030-03', '2031-02'],
    ]);
  });
  it('항상 다음 연차 시작 = 이전 연차 종료 + 1일 (겹침·빈틈 없음), 마지막 연차 종료 = 협약 종료', () => {
    const days = (s: string, kind: 'start' | 'end') =>
      s.length === 10 ? s : kind === 'start' ? `${s}-01` : `${s}-${String(new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')}`;
    const next = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    for (const start of ['2026-01-31', '2026-02-28', '2027-03-01', '2028-02-29', '2026-07-16', '2026-12-31']) {
      const ps = splitAgreement(start, '2033-06-30')!;
      expect(days(ps[0]!.start, 'start')).toBe(start);
      for (let i = 1; i < ps.length; i++) expect(days(ps[i]!.start, 'start')).toBe(next(days(ps[i - 1]!.end, 'end')));
      expect(days(ps.at(-1)!.end, 'end')).toBe('2033-06-30');
    }
  });
  it('잘못된 입력·거꾸로 된 기간은 null', () => {
    expect(splitAgreement('2026-13', '2027-01')).toBeNull();
    expect(splitAgreement('2027-01', '2026-12')).toBeNull();
    expect(splitAgreement('', '2026-12')).toBeNull();
  });
});
