/** 협약 기간 → 연차 자동 분할 (1월~12월), '+ 연차', 다시 나누기 (D40, fix-batch-3) */
import { describe, expect, it } from 'vitest';
import type { ProjectPeriod } from '../../src/domain/types';
import { endDateOf, startDateOf } from '../../src/domain/yearMonth';
import { nextPeriod, planResplit, resplitMessage, samePeriods, splitAgreement } from '../../src/engine/periods';

const p = (start: string, end: string) => splitAgreement(start, end)?.map((x) => [x.year, x.start, x.end]);
const years = (...list: [string, string][]): ProjectPeriod[] => list.map(([start, end], i) => ({ year: i + 1, start, end }));

describe('1월~12월 단위 분할', () => {
  it('2025-04-01~2027-12-31 → 1차 2025-04~12, 2차 2026년, 3차 2027년 (월로 넣어도 같음)', () => {
    const want = [
      [1, '2025-04', '2025-12'],
      [2, '2026-01', '2026-12'],
      [3, '2027-01', '2027-12'],
    ];
    expect(p('2025-04-01', '2027-12-31')).toEqual(want);
    expect(p('2025-04', '2027-12')).toEqual(want);
  });
  it('월 중 시작·종료: 2025-04-16~2027-06-30은 첫 연차가 16일부터, 마지막은 6월까지. 2027-06-15면 그날까지', () => {
    expect(p('2025-04-16', '2027-06-30')).toEqual([
      [1, '2025-04-16', '2025-12'],
      [2, '2026-01', '2026-12'],
      [3, '2027-01', '2027-06'],
    ]);
    expect(p('2025-04-16', '2027-06-15')!.at(-1)).toEqual([3, '2027-01', '2027-06-15']);
  });
  it('윤년 2월 29일 시작·종료', () => {
    expect(p('2028-02-29', '2029-02-28')).toEqual([
      [1, '2028-02-29', '2028-12'],
      [2, '2029-01', '2029-02'],
    ]);
    expect(p('2027-03-01', '2028-02-29')!.at(-1)).toEqual([2, '2028-01', '2028-02']);
    expect(p('2027-03-01', '2028-02-28')!.at(-1)).toEqual([2, '2028-01', '2028-02-28']);
  });
  it('1월 1일 시작, 12월 시작, 12월 31일 하루', () => {
    expect(p('2026-01-01', '2027-12-31')).toEqual([[1, '2026-01', '2026-12'], [2, '2027-01', '2027-12']]);
    expect(p('2026-12-01', '2027-11-30')).toEqual([[1, '2026-12', '2026-12'], [2, '2027-01', '2027-11']]);
    expect(p('2026-12-31', '2027-01-31')).toEqual([[1, '2026-12-31', '2026-12'], [2, '2027-01', '2027-01']]);
  });
  it('같은 해 안에서 끝나면 연차 1개', () => {
    expect(p('2026-07-16', '2026-12-31')).toEqual([[1, '2026-07-16', '2026-12']]);
    expect(p('2026-03', '2026-10-15')).toEqual([[1, '2026-03', '2026-10-15']]);
  });
  it('항상 겹침·빈틈 없음, 처음 = 협약 시작, 마지막 = 협약 종료', () => {
    const next = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    for (const start of ['2026-01-01', '2026-01-31', '2027-03-01', '2028-02-29', '2026-07-16', '2026-12-31']) {
      for (const end of ['2033-06-30', '2033-01-01', '2032-02-29', '2033-12-31']) {
        const ps = splitAgreement(start, end)!;
        expect(startDateOf(ps[0]!.start)).toBe(start);
        for (let i = 1; i < ps.length; i++) expect(startDateOf(ps[i]!.start)).toBe(next(endDateOf(ps[i - 1]!.end)));
        expect(endDateOf(ps.at(-1)!.end)).toBe(end);
      }
    }
  });
  it('잘못된 입력·없는 날짜·거꾸로 된 기간은 null', () => {
    for (const [s, e] of [['2026-13', '2027-01'], ['2027-01', '2026-12'], ['', '2026-12'], ['20250401', '20271231'], ['2025-02-30', '2026-12'], ['2026-01', '2027-02-29']] as const) {
      expect(splitAgreement(s, e), `${s}~${e}`).toBeNull();
    }
  });
});

describe("'+ 연차' (nextPeriod)", () => {
  const agreement = { start: '2025-04-01', end: '2027-06-30' };
  it('마지막 연차 다음 해 1월~12월, 협약 종료일에서 자름, 다 나뉘었으면 full', () => {
    const one = years(['2025-04', '2025-12']);
    expect(nextPeriod([], agreement)).toEqual({ year: 1, start: '2025-04', end: '2025-12' });
    expect(nextPeriod(one, agreement)).toEqual({ year: 2, start: '2026-01', end: '2026-12' });
    expect(nextPeriod([...one, { year: 2, start: '2026-01', end: '2026-12' }], agreement)).toEqual({ year: 3, start: '2027-01', end: '2027-06' });
    expect(nextPeriod(splitAgreement('2025-04-01', '2027-06-30')!, agreement)).toBe('full');
  });
  it('12개월 연차 뒤에는 빈틈 없이 그해 12월까지', () => {
    expect(nextPeriod(years(['2025-04', '2026-03']), agreement)).toEqual({ year: 2, start: '2026-04', end: '2026-12' });
    expect(nextPeriod(years(['2025-04', '2026-03-15']), agreement)).toEqual({ year: 2, start: '2026-03-16', end: '2026-12' });
  });
  it('협약 기간이 비었거나 마지막 연차를 읽을 수 없으면 추가 안 함', () => {
    expect(nextPeriod([], { start: '', end: '' })).toBe('agreement');
    expect(nextPeriod(years(['2025-04', '']), agreement)).toBe('last');
  });
});

describe('다시 나누기 (planResplit)', () => {
  const old = years(['2025-04', '2026-03'], ['2026-04', '2027-03'], ['2027-04', '2028-03']);
  const after = splitAgreement('2025-04-01', '2028-03-31')!;

  it('2025-04-01~2028-03-31: 12개월 3개 → 1월~12월 4개, 차수별 전 → 후, 값 있는 연차만 확인 필요', () => {
    const plan = planResplit({ before: old, after, costByYear: { 1: '30,000,000원', 2: '50,000,000원' } });
    expect(plan).toMatchObject({ reviewYears: [1, 2], removed: [] });
    const msg = resplitMessage(plan, false);
    expect(msg).toContain('1차 2025-04~2026-03 → 2025-04~2025-12');
    expect(msg).toContain('2차 2026-04~2027-03 → 2026-01~2026-12');
    expect(msg).toContain('3차 2027-04~2028-03 → 2027-01~2027-12');
    expect(msg).toContain('4차 (없음) → 2028-01~2028-03');
    expect(msg).toContain("1차 · 2차의 협약 인건비는 값을 그대로 두고 '확인 필요'로 표시합니다.");
    expect(msg).not.toContain('협약 기준과');
    expect(resplitMessage(plan, true)).toContain('협약 기준과 연차 기간이 달라집니다. 협약 변경 승인 후 새 협약 기준을 저장하세요');
  });
  it('기간이 같은 연차는 목록에도 확인 필요에도 없음 (표기만 다른 것 포함)', () => {
    const same = years(['2026-01-01', '2026-12-31'], ['2027-01', '2027-12']);
    const plan = planResplit({ before: same, after: splitAgreement('2026-01', '2027-06')!, costByYear: { 1: '1원', 2: '2원' } });
    expect([plan.changes.map((c) => c.year), plan.reviewYears]).toEqual([[2], [2]]);
    expect(samePeriods(same, splitAgreement('2026-01', '2027-12')!)).toBe(true);
  });
  it('없어지는 연차의 협약 인건비·끝자리 조정·단계를 목록으로 보이고 지움', () => {
    const plan = planResplit({
      before: old,
      after: splitAgreement('2025-04', '2025-12')!,
      costByYear: { 3: '70,000,000원' },
      finalRateAdjust: { 1: { target: 1000, personId: 'a' }, 2: { target: 26_499_000, personId: 'a' } },
      stages: [{ name: '1단계', fromYear: 1, toYear: 2 }, { name: '2단계', fromYear: 3, toYear: 3 }],
    });
    expect(plan.removed).toEqual(['2차 끝자리 조정 (목표 26,499,000원)', '3차 협약 인건비 70,000,000원', "단계 '1단계'의 2~2차 (끝 연차를 1차로)", "단계 '2단계' (3~3차)"]);
    expect(plan.finalRateAdjust).toEqual({ 1: { target: 1000, personId: 'a' } });
    expect(plan.stages).toEqual([{ name: '1단계', fromYear: 1, toYear: 1 }]);
    const msg = resplitMessage(plan, false);
    expect(msg).toContain('없어지는 연차의 값 (확인하면 지웁니다)');
    expect(msg).toContain('- 3차 협약 인건비 70,000,000원');
    expect(msg).toContain('3차 2027-04~2028-03 → (없어짐)');
  });
});
