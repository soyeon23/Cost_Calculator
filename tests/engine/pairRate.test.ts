/** 총 사업기간 참여율 1개 (개편 4차 G1, D65). 이름·금액은 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { Assignment, Dataset } from '../../src/domain/types';
import { datasetSchema } from '../../src/domain/schema';
import { openSalaryRecord } from '../../src/engine/estimate';
import { pairRate, pairRateAt, removePair, setPairRate, type PairEdit } from '../../src/engine/pairRate';
import { computeReport } from '../../src/engine/report';
import { splitAt } from '../../src/engine/split';
import { refitAuto, setYearRate } from '../../src/engine/yearRates';
import { assignment, dataset, person, project } from './fixtures';

const YEARS = [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-12' },
];
const base = (assignments: Assignment[] = [], hire = '2020-01-01', resign?: string): Dataset =>
  dataset({
    persons: [person({ id: 'a', name: '가상A', hireDate: hire, ...(resign ? { resignDate: resign } : {}), salaryHistory: [openSalaryRecord(48_000_000)] })],
    projects: [project({ id: 'x', name: '과제X', periods: YEARS })],
    assignments,
  });
let n = 0;
const ref = { personId: 'a', projectId: 'x' };
const edit = (rate: number | null, more: Partial<PairEdit> = {}): PairEdit => ({ ...ref, rate, newId: () => `n${++n}`, ...more });
const years = (...rates: (number | null | undefined)[]) =>
  rates.flatMap((rate, i) => (rate === undefined ? [] : [assignment({ id: `y${i + 1}`, personId: 'a', projectId: 'x', start: YEARS[i]!.start, end: YEARS[i]!.end, rate, autoYear: i + 1 })]));
const spans = (list: readonly Assignment[]) => list.map((a) => [a.start, a.end, a.rate, a.autoSpan, a.autoYear]);
const after = (d: Dataset, assignments: Assignment[] | null): Dataset => ({ ...d, assignments: assignments! });

describe('총기간 참여율 넣기', () => {
  it('배정 한 줄, 기간 = 과제 전체 기간 ∩ 재직 기간', () => {
    expect(spans(setPairRate(base(), edit(51))!)).toEqual([['2025-04', '2027-12', 51, true, undefined]]);
    const d = base([], '2026-04-10', '2027-06-15');
    const next = setPairRate(d, edit(18))!;
    expect(spans(next)).toEqual([['2026-04-10', '2027-06-15', 18, true, undefined]]);
    expect(pairRate(after(d, next), ref)).toMatchObject({ kind: 'single', rate: 18, auto: true });
    expect(datasetSchema.safeParse(after(d, next)).success).toBe(true);
  });

  it('미정·0%·빼기, 같은 값이면 그대로', () => {
    const d = after(base(), setPairRate(base(), edit(null)));
    expect(pairRate(d, ref)).toMatchObject({ kind: 'single', rate: null });
    expect(setPairRate(d, edit(null))).toBe(d.assignments);
    expect(setPairRate(d, edit(0))!.map((a) => [a.id, a.rate])).toEqual([[d.assignments[0]!.id, 0]]);
    expect(removePair(d, ref)).toEqual([]);
    expect(pairRate(base(), ref).kind).toBe('none');
    expect(removePair(base(), ref)).toEqual([]);
  });

  it('참여 시작·종료를 직접 정하면 자동으로 맞추지 않고, 되돌리면 다시 자동', () => {
    const d = after(base(), setPairRate(base(), edit(30, { span: { start: '2026-03-02', end: '2027-12' } })));
    expect(spans(d.assignments)).toEqual([['2026-03-02', '2027-12', 30, undefined, undefined]]);
    expect(pairRate(d, ref)).toMatchObject({ kind: 'single', auto: false });
    expect(spans(setPairRate(d, edit(40))!)).toEqual([['2026-03-02', '2027-12', 40, undefined, undefined]]); // 참여율만 고치면 기간 유지
    expect(spans(setPairRate(d, edit(30, { span: null }))!)).toEqual([['2025-04', '2027-12', 30, true, undefined]]);
    expect(spans(setPairRate(d, edit(30, { span: { start: '2025-04-01', end: '2027-12-31' } }))!)[0]![3]).toBe(true); // 자동 기간과 같으면 자동
  });

  it('과제 기간·입사일이 바뀌면 자동 배정만 다시 맞춤. 새 연차까지 늘어남', () => {
    const d = after(base(), setPairRate(base(), edit(51)));
    const longer = { ...d, projects: [project({ id: 'x', periods: [...YEARS, { year: 4, start: '2028-01', end: '2028-06' }] })] };
    expect(spans(refitAuto(longer))).toEqual([['2025-04', '2028-06', 51, true, undefined]]);
    const late = { ...d, persons: [{ ...d.persons[0]!, hireDate: '2026-02-01' }] };
    expect(spans(refitAuto(late))[0]!.slice(0, 2)).toEqual(['2026-02', '2027-12']);
    const gone = { ...d, persons: [{ ...d.persons[0]!, resignDate: '2024-12-31' }] };
    expect(spans(refitAuto(gone))[0]!.slice(0, 2)).toEqual(['2025-04', '2027-12']); // 참여율은 남기고 퇴사 후 오류로
    expect(refitAuto({ ...gone, assignments: gone.assignments.map((a) => ({ ...a, rate: null })) })).toEqual([]);
    const own = { ...longer, assignments: setPairRate(base(), edit(30, { span: { start: '2026-03', end: '2027-12' } }))! };
    expect(refitAuto(own)).toBe(own.assignments);
  });
});

describe('이전 연차별 배정 읽기', () => {
  it('모두 같고 이어지면 숫자 하나. 고치면 한 줄로 합침 (계상액은 같은 참여율의 연차별 배정과 같음)', () => {
    const d = base(years(51, 51, 51));
    expect(pairRate(d, ref)).toMatchObject({ kind: 'single', rate: 51, auto: true });
    const one = setPairRate(d, edit(40))!;
    expect(spans(one)).toEqual([['2025-04', '2027-12', 40, true, undefined]]);
    expect(one[0]!.id).toBe('y1');
    expect(computeReport(after(d, one)).total).toEqual(computeReport(base(years(40, 40, 40))).total);
  });

  it('줄마다 역할·재원이 다르면 줄은 그대로, 참여율만', () => {
    const rows = years(51, 51, 51).map((a, i) => (i === 2 ? { ...a, fundSource: 'cashNewHire' as const } : a));
    expect(setPairRate(base(rows), edit(40))!.map((a) => [a.id, a.rate, a.fundSource])).toEqual([['y1', 40, 'inKind'], ['y2', 40, 'inKind'], ['y3', 40, 'cashNewHire']]);
  });

  it("연차마다 다르면 '연차별' + 기간 가중평균, 덮어쓰지 않음", () => {
    const d = base(years(30, 30, 60));
    const p = pairRate(d, ref);
    // 2025-04~2026-12 = 640일 30%, 2027년 = 365일 60% → 40.8955…%
    expect(p).toMatchObject({ kind: 'byYear', averageBp: 4090, undecided: false });
    expect([pairRateAt(p, '2026-12-23'), pairRateAt(p, '2027-01-01'), pairRateAt(p, '2028-01-01')]).toEqual([30, 60, undefined]);
    expect(setPairRate(d, edit(40))).toBeNull();
    expect(spans(setPairRate(d, edit(40), true)!)).toEqual([['2025-04', '2027-12', 40, true, undefined]]);
  });

  it('일부 미정·빈 연차·겹친 배정', () => {
    expect(pairRate(base(years(null, 40, 40)), ref)).toMatchObject({ kind: 'byYear', averageBp: 4000, undecided: true });
    expect(pairRate(base(years(40, undefined, 40)), ref)).toMatchObject({ kind: 'byYear', averageBp: 4000, undecided: false });
    const both = [...years(undefined, 30), assignment({ id: 'p', personId: 'a', projectId: 'x', start: '2026-01', end: '2026-12', rate: 20 })];
    const p = pairRate(base(both), ref);
    expect(p).toMatchObject({ kind: 'byYear', averageBp: 5000 });
    expect(pairRateAt(p, '2026-05-01')).toBe(50);
    expect(pairRateAt(pairRate(base(years(null)), ref), '2025-05-01')).toBeNull();
  });
});

describe('연차별로 다르게로 바꾸기', () => {
  it('한 연차를 고치거나 나누면 자동 기간 표시(autoSpan)가 남지 않음', () => {
    const d = after(base(), setPairRate(base(), edit(51)));
    const next = setYearRate(d, { ...ref, year: 3, rate: 20, newId: () => 'c' })!;
    expect(spans(next)).toEqual([['2025-04', '2026-12', 51, undefined, undefined], ['2027-01', '2027-12', 20, undefined, 3]]);
    expect(splitAt(d.assignments[0]!, '2026-07', 'z')!.some((a) => 'autoSpan' in a)).toBe(false);
  });
});
