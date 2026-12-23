// @vitest-environment jsdom
/** 인원·참여율 표 (수정 묶음 3, D61). 이름·금액은 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assignment, Dataset } from '../../src/domain/types';
import { openSalaryRecord } from '../../src/engine/estimate';
import { createSampleDataset } from '../../src/sample/sampleData';
import { appStore } from '../../src/store';
import { CalcPage } from '../../src/ui/cards/CalcPage';
import { navStore } from '../../src/ui/nav';
import { RateSheetPage } from '../../src/ui/sheet/RateSheetPage';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const YEARS = [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-12' },
];
const current = () => appStore.getState().dataset;
const asg = (projectId: string, year: number, rate: number | null, extra: Partial<Assignment> = {}) =>
  assignment({ personId: 'a', projectId, start: YEARS[year - 1]!.start, end: YEARS[year - 1]!.end, rate, autoYear: year, ...extra });
const base = (over: Partial<Dataset> = {}) =>
  dataset({
    persons: [person({ id: 'a', name: '가상A', salaryHistory: [openSalaryRecord(48_000_000)] }), person({ id: 'b', name: '가상B', salaryHistory: [openSalaryRecord(36_000_000)] })],
    projects: [project({ id: 'x', name: '과제X', periods: YEARS }), project({ id: 'y', name: '과제Y', periods: YEARS })],
    ...over,
  });
const open = (d: Dataset, sheet: Partial<ReturnType<typeof navStore.getState>['sheet']> = {}) => {
  act(() => {
    appStore.getState().replaceDataset(d);
    navStore.setState({ sheet: { shown: [], ...sheet } });
  });
  render(<RateSheetPage />);
};
const heads = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
const text = (id: string) => screen.getByTestId(id).textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23) });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ tab: 'sheet', panel: undefined, showSecrets: false });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('표 보기', () => {
  it('열: 이름 · 연봉 · 그 해 연차 · 합계 · 잔여 · 잔여 금액 · 상태, 연도·과제·열 설정', () => {
    open(base());
    expect(heads()).toEqual(['이름', '연봉', '과제X2차', '과제Y2차', '합계', '잔여', '잔여 금액', '상태']);
    fireEvent.change(screen.getByLabelText('기준 연도'), { target: { value: '2027' } });
    fireEvent.change(screen.getByLabelText('과제로 거르기'), { target: { value: 'y' } });
    expect(heads().slice(2, 4)).toEqual(['과제Y3차', '합계']);
    for (const c of ['직급', '입사일', '퇴사일']) fireEvent.click(screen.getByLabelText(c));
    expect(heads().slice(0, 6)).toEqual(['이름', '직급', '입사일', '연봉', '퇴사일', '과제Y3차']);
  });

  it('사용자 예시: 2027년 과제X 51% · 과제Y 26% → 합계 77%, 잔여 23%, 11,040,000. 연봉은 가림', () => {
    open(base({ assignments: [asg('x', 3, 51), asg('y', 3, 26)] }), { year: 2027 });
    expect(text('total-a')).toBe('77%');
    expect(text('left-a')).toBe('23%');
    expect(text('left-amount-a')).toBe('11,040,000');
    expect(text('state-a')).toContain('참여 중');
    expect(document.body.innerHTML).not.toContain('48,000,000');
  });

  it("미정은 합계에 '+', 연도 중간에 바뀌면 30→50%, 상한을 넘으면 빨강", () => {
    open(
      base({
        assignments: [
          assignment({ personId: 'a', projectId: 'x', start: '2027-01', end: '2027-06', rate: 30 }),
          assignment({ personId: 'a', projectId: 'x', start: '2027-07', end: '2027-12', rate: 50 }),
          asg('y', 3, null),
          asg('x', 3, 80, { personId: 'b' }),
          asg('y', 3, 30, { personId: 'b' }),
        ],
      }),
      { year: 2027 },
    );
    expect(text('total-a')).toBe('50%+');
    expect(within(screen.getByTestId('sheet-row-a')).getByText('30→50%')).toBeTruthy();
    expect(text('state-a')).toContain('참여율 미정');
    expect(text('left-amount-a')).toContain('미정 포함');
    expect(text('total-b')).toBe('110%');
    expect(screen.getByTestId('total-b').className).toContain('text-red-700');
  });

  it('합계 이외의 값(잔여·3책5공·상태)이 계산기 목록과 같음: 예시 데이터 + 동시수행 상한', () => {
    const d = createSampleDataset();
    const ps = [1, 2, 3, 4, 5].map((n) => project({ id: `p${n}`, name: `상한${n}`, periods: [{ year: 1, start: '2026-01', end: '2026-12' }] }));
    const full: Dataset = {
      ...d,
      persons: [...d.persons, person({ id: 'limit', name: '가상상한', salaryHistory: [openSalaryRecord(48_000_000)] })],
      projects: [...d.projects, ...ps],
      assignments: [...d.assignments, ...ps.map((p, i) => assignment({ personId: 'limit', projectId: p.id, start: '2026-01', end: '2026-12', rate: i === 4 ? null : 20 }))],
    };
    open(full);
    const values = full.persons.map((p) => {
      const rate = text(`left-${p.id}`)!;
      const amount = text(`left-amount-${p.id}`)!;
      return [rate.replace('3책5공 상한', ''), amount.replace('미정 포함', ''), rate.includes('3책5공 상한')];
    });
    const tag = within(screen.getByTestId('left-limit')).getByRole('button', { name: '3책5공 상한' });
    fireEvent.focus(tag);
    expect(screen.getByRole('tooltip').textContent).toContain('새 과제에 추가 참여 불가(동시수행 5개)');
    cleanup();
    render(<CalcPage />);
    const more = screen.queryByRole('button', { name: /^정상 \d+명 더 보기$/ });
    if (more) fireEvent.click(more);
    full.persons.forEach((p, i) => {
      const [rate, amount, limit] = values[i]!;
      const cell = screen.getByTestId(`remaining-${p.id}`).textContent!;
      expect(cell.includes('3책5공 상한')).toBe(limit);
      expect(cell.replace('3책5공 상한', '').replace('미정 포함', '')).toBe(rate === '-' ? '-' : `${rate}${amount}`);
    });
    expect(values.at(-1)).toEqual(['20%', '800,000', true]);
  });

  it("설정 '인건비 금액도 가리기'를 켜면 잔여 금액도 가림", async () => {
    await act(() => appStore.getState().setHideAmounts(true));
    open(base({ assignments: [asg('x', 3, 51), asg('y', 3, 26)] }), { year: 2027 });
    expect(text('left-amount-a')).toContain('금액 가림');
    expect(document.body.innerHTML).not.toContain('11,040,000');
    await act(() => appStore.getState().setHideAmounts(false));
  });

  it('연봉 미입력, 항목별 연봉은 합계로', () => {
    open(base({ persons: [person({ id: 'a', name: '가상A', salaryHistory: [] }), person({ id: 'b', name: '가상B', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(30_000_000, { bonus: 5_000_000 }) }] })] }), { year: 2027 });
    expect(text('left-a')).toBe('100%');
    expect(text('left-amount-a')).toBe('연봉 미입력');
    expect(text('left-amount-b')).toBe('35,000,000');
  });
});
