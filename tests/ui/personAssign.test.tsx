// @vitest-environment jsdom
/** 사람별 배정 창 (수정 묶음 3, D63). 이름·금액은 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { openSalaryRecord } from '../../src/engine/estimate';
import { computeReport } from '../../src/engine/report';
import { appStore } from '../../src/store';
import { navStore, type AssignRequest } from '../../src/ui/nav';
import { cutLines, halve, lineError, mergeLines, moveEdge } from '../../src/ui/sheet/lines';
import { PersonAssignDialog } from '../../src/ui/sheet/PersonAssignDialog';
import { RateSheetPage } from '../../src/ui/sheet/RateSheetPage';
import { assignment, dataset, external, person, project } from '../engine/fixtures';

const X = [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-12' },
];
const Y = [
  { year: 1, start: '2025-09', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-08' },
];
const base = (over: Partial<Dataset> = {}) =>
  dataset({
    persons: [person({ id: 'a', name: '가상A', salaryHistory: [openSalaryRecord(48_000_000)] })],
    projects: [project({ id: 'x', name: '과제X', periods: X }), project({ id: 'y', name: '과제Y', periods: Y })],
    ...over,
  });
const current = () => appStore.getState().dataset;
const openTotal = (d: Dataset, req: Partial<AssignRequest> = {}) => {
  act(() => {
    appStore.getState().replaceDataset(d);
    navStore.getState().openAssign({ personId: 'a', ...req });
  });
  render(<PersonAssignDialog />);
};
/** 모든 과제를 '연차별로 다르게'로 */
const allYears = () => screen.queryAllByRole('button', { name: /연차별로 다르게$/ }).forEach((b) => fireEvent.click(b));
const open = (d: Dataset, req: Partial<AssignRequest> = {}) => {
  openTotal(d, req);
  allYears();
};
const dialog = () => screen.queryByRole('dialog', { name: '가상A 배정' });
const input = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const type = (el: HTMLElement, value: string) => {
  act(() => el.focus());
  fireEvent.change(el, { target: { value } });
  fireEvent.blur(el);
};
const total = (y: number) => screen.getByTestId(`assign-total-${y}`).textContent!.trim();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23) });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(async () => {
  cleanup();
  await act(() => appStore.getState().setSettlement(false));
  act(() => navStore.setState({ assign: undefined, sheet: { shown: [] } }));
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('총 사업기간 참여율 하나 (개편 4차 G1)', () => {
  const rows = () => current().assignments.map((a) => [a.projectId, a.start, a.end, a.rate, a.autoSpan ?? false]);

  it('과제마다 숫자 하나 → 자동 기간 배정 한 줄씩. 참여율 현황 표에 넣은 것과 같음', () => {
    openTotal(base());
    expect(screen.queryByLabelText('과제X 참여 시작')).toBeNull(); // 참여율을 넣어야 기간이 생김
    type(input('과제X 참여율'), '51');
    type(input('과제Y 참여율'), '26');
    expect([input('과제X 참여 시작').value, input('과제X 참여 종료').value]).toEqual(['2025-04', '2027-12']);
    expect([total(2025), total(2026), total(2027)]).toEqual(['2025년 77%', '2026년 77%', '2027년 77%']);
    expect(current().assignments).toEqual([]); // 적용 전
    fireEvent.click(button('적용'));
    expect(rows()).toEqual([['x', '2025-04', '2027-12', 51, true], ['y', '2025-09', '2027-08', 26, true]]);
    const byDialog = current().assignments.map(({ id: _, ...a }) => a);
    cleanup();
    act(() => appStore.getState().replaceDataset(base()));
    render(<RateSheetPage />);
    type(input('가상A 과제X 참여율'), '51');
    type(input('가상A 과제Y 참여율'), '26');
    expect(current().assignments.map(({ id: _, ...a }) => a)).toEqual(byDialog);
  });

  it('참여 시작·종료(선택): 직접 정하면 자동 기간이 풀리고, 과제 기간 밖·거꾸로는 받지 않음. 자동 기간으로 되돌리기', () => {
    openTotal(base({ assignments: [assignment({ id: 'k', personId: 'a', projectId: 'x', start: '2025-04', end: '2027-12', rate: 30, autoSpan: true })] }));
    type(input('과제X 참여 시작'), '20260302');
    type(input('과제X 참여 종료'), '2028-02');
    expect(screen.getByText(/과제 기간\(2025-04~2027-12\) 안에서/)).toBeTruthy();
    fireEvent.click(button('적용'));
    expect(dialog()).toBeTruthy();
    type(input('과제X 참여 종료'), '2027-06');
    fireEvent.click(button('적용'));
    expect(rows()).toEqual([['x', '2026-03-02', '2027-06', 30, false]]);
    act(() => navStore.getState().openAssign({ personId: 'a' }));
    fireEvent.click(button('자동 기간으로'));
    fireEvent.click(button('적용'));
    expect(rows()).toEqual([['x', '2025-04', '2027-12', 30, true]]);
  });

  it('연차별로 다르게 ↔ 총 사업기간 하나: 다르면 평균을 보이고 확인, 취소하면 그대로', () => {
    openTotal(
      base({
        assignments: [
          assignment({ id: 'p', personId: 'a', projectId: 'x', start: '2026-01', end: '2026-12', rate: 30, autoYear: 2 }),
          assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2027-01', end: '2027-12', rate: 50, autoYear: 3 }),
        ],
      }),
    );
    expect(input('과제X 2차 2026년 참여율').value).toBe('30%'); // 이미 다르면 연차 칸으로 시작
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(button('과제X 총 사업기간 하나로'));
    expect(vi.mocked(window.confirm).mock.lastCall![0]).toContain('합친 값: 기간 가중평균 40%');
    expect(screen.queryByLabelText('과제X 참여율')).toBeNull();
    fireEvent.click(button('과제X 총 사업기간 하나로'));
    expect(input('과제X 참여율').value).toBe('40%');
    fireEvent.click(button('적용'));
    expect(rows()).toEqual([['x', '2026-01', '2027-12', 40, false]]);
  });

  it('비우면 이 과제 참여 빼기, 초과는 빨강. 급여 정산을 끄면 지급구분(현물·현금)만, 켰을 때의 안내는 없음', () => {
    openTotal(base({ assignments: [assignment({ personId: 'a', projectId: 'y', start: '2025-09', end: '2027-08', rate: 30, autoSpan: true })] }));
    type(input('과제X 참여율'), '71');
    expect(input('과제X 참여율').className).toContain('text-red-700');
    const kind = input('과제X 지급구분') as unknown as HTMLSelectElement;
    expect([...kind.options].map((o) => o.textContent)).toEqual(['현물', '현금']);
    fireEvent.change(kind, { target: { value: 'cash' } });
    expect(screen.queryByLabelText('과제X 재원')).toBeNull();
    expect(dialog()!.textContent).not.toMatch(/신규채용|재원 확인/);
    type(input('과제Y 참여율'), '');
    fireEvent.click(button('이 과제 참여 빼기'));
    fireEvent.click(button('적용'));
    expect(current().assignments).toMatchObject([{ projectId: 'x', rate: 71, fundSource: 'cashMinistry' }]);
  });

  it('배정 전에 고른 재원을 넣은 뒤 다시 바꾸면 마지막에 고른 값이 남음', () => {
    openTotal(base());
    fireEvent.change(input('과제X 지급구분'), { target: { value: 'cash' } });
    type(input('과제X 참여율'), '10');
    fireEvent.change(input('과제X 지급구분'), { target: { value: 'inKind' } });
    type(input('과제X 참여율'), '20');
    fireEvent.click(button('적용'));
    expect(current().assignments).toMatchObject([{ rate: 20, fundSource: 'inKind' }]);
  });
});

describe('연차별로 다르게: 한 번에 여러 과제 × 연차', () => {
  it('사용자 예시: 과제X 3차 51%, 과제Y 2차 26%·3차 26% → 배정 3줄, 2027년 77%', () => {
    open(base());
    type(input('과제X 3차 2027년 참여율'), '51');
    type(input('과제Y 2차 2026년 참여율'), '26');
    type(input('과제Y 3차 2027년 참여율'), '26%');
    expect([total(2025), total(2026), total(2027)]).toEqual(['2025년 0%', '2026년 26%', '2027년 77%']);
    expect(current().assignments).toEqual([]); // 적용 전
    fireEvent.click(button('적용'));
    expect(dialog()).toBeNull();
    const byDialog = current();
    expect(byDialog.assignments.map((a) => [a.projectId, a.autoYear, a.start, a.end, a.rate])).toEqual([
      ['x', 3, '2027-01', '2027-12', 51],
      ['y', 2, '2026-01', '2026-12', 26],
      ['y', 3, '2027-01', '2027-08', 26],
    ]);
    expect(computeReport(byDialog).total.total).toBeGreaterThan(0);
  });

  it('취소는 전부 취소, 고친 것이 있을 때 Esc·바깥 누르기는 확인', () => {
    open(base());
    type(input('과제X 3차 2027년 참여율'), '51');
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.keyDown(dialog()!, { key: 'Escape' });
    expect(window.confirm).toHaveBeenCalledWith('적용하지 않은 변경이 있습니다.\n저장하지 않고 닫을까요?');
    expect(dialog()).toBeTruthy();
    fireEvent.click(button('취소'));
    expect(dialog()).toBeNull();
    expect(current().assignments).toEqual([]);
    vi.mocked(window.confirm).mockClear();
    act(() => navStore.getState().openAssign({ personId: 'a' }));
    fireEvent.mouseDown(dialog()!.parentElement!);
    expect(dialog()).toBeNull();
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('100% 초과는 빨강(외부 과제 포함), 3책5공 상한은 표와 같은 이름표', () => {
    const ext = Array.from({ length: 4 }, (_, i) => external({ id: `e${i}`, personId: 'a', title: `외부${i}`, start: '2027-01', end: '2027-12', rate: 10 }));
    open(base({ externalParticipations: ext }));
    expect(within(screen.getByTestId('assign-total-2027')).queryByText('3책5공 상한')).toBeNull();
    type(input('과제X 3차 2027년 참여율'), '61');
    expect(total(2027)).toContain('101%');
    expect(within(screen.getByTestId('assign-total-2027')).getByText('101%').className).toContain('text-red-700');
    expect(input('과제X 3차 2027년 참여율').className).toContain('text-red-700');
    expect(within(screen.getByTestId('assign-total-2027')).getByText('3책5공 상한')).toBeTruthy();
    expect(screen.getByTestId('assign-issues').textContent).toContain('101%');
  });

  it('재원·역할(급여 정산 켬): 과제의 모든 연차에 적용, 배정 전에 골라도 적용, 섞여 있으면 하나로 맞추기', async () => {
    await act(() => appStore.getState().setSettlement(true));
    const rows = [1, 2, 3].map((y) => assignment({ id: `r${y}`, personId: 'a', projectId: 'x', start: X[y - 1]!.start, end: X[y - 1]!.end, rate: 10, autoYear: y, fundSource: y === 3 ? 'cashNewHire' : 'inKind' }));
    open(base({ assignments: rows }));
    const fund = input('과제X 재원') as unknown as HTMLSelectElement;
    expect(fund.selectedOptions[0]!.textContent).toBe('연차마다 다름');
    fireEvent.click(button('과제X 지급구분 하나로 맞추기')); // 두 연차의 현물이 더 김 (D78)
    expect((input('과제X 재원') as unknown as HTMLSelectElement).value).toBe('inKind');
    expect(screen.queryByRole('button', { name: '과제X 지급구분 하나로 맞추기' })).toBeNull();
    fireEvent.change(input('과제X 역할'), { target: { value: 'PI' } });
    fireEvent.change(input('과제Y 재원'), { target: { value: 'cashMinistry' } });
    type(input('과제Y 3차 2027년 참여율'), '?');
    fireEvent.click(button('적용'));
    expect(current().assignments.map((a) => [a.projectId, a.role, a.fundSource, a.rate])).toEqual([
      ['x', 'PI', 'inKind', 10],
      ['x', 'PI', 'inKind', 10],
      ['x', 'PI', 'inKind', 10],
      ['y', 'member', 'cashMinistry', null],
    ]);
  });

  it('과제 단위 경고(현금 비율)는 이 사람만으로 판정할 수 없어 보이지 않음', () => {
    open(base({ projects: [project({ id: 'x', name: '과제X', periods: X, cashRatioMin: 10 })], assignments: [assignment({ personId: 'a', projectId: 'x', start: '2027-01', end: '2027-12', rate: 10 })] }));
    expect(computeReport(current()).issues.map((i) => i.code)).toContain('CASH_RATIO');
    expect(screen.queryByTestId('assign-issues')).toBeNull();
  });

  it('종료 과제는 접어 두고, 그 과제로 열면 펼침', () => {
    const d = base({ projects: [project({ id: 'old', name: '지난 과제', periods: [{ year: 1, start: '2024-01', end: '2024-12' }] }), ...base().projects] });
    open(d);
    expect(screen.queryByRole('region', { name: '지난 과제' })).toBeNull();
    fireEvent.click(button('종료 과제 보기 (1)'));
    expect(screen.getByRole('region', { name: '지난 과제' })).toBeTruthy();
    cleanup();
    open(d, { projectId: 'old' });
    expect(input('지난 과제 1차 2024년 참여율')).toBeTruthy();
    cleanup();
    openTotal(d, { projectId: 'old' });
    expect(document.activeElement).toBe(input('지난 과제 참여율'));
  });

  it('방향키로 칸 이동, 읽지 못한 값이나 고르지 않은 비우기가 있으면 적용하지 않음', () => {
    open(base({ assignments: [assignment({ personId: 'a', projectId: 'x', start: '2027-01', end: '2027-12', rate: 30, autoYear: 3 })] }), { projectId: 'x', year: 2 });
    const x2 = input('과제X 2차 2026년 참여율');
    expect(document.activeElement).toBe(x2);
    fireEvent.keyDown(x2, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(input('과제X 3차 2027년 참여율'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(input('과제Y 3차 2027년 참여율'));
    type(input('과제Y 3차 2027년 참여율'), '많이');
    fireEvent.click(button('적용'));
    expect(screen.getAllByRole('alert').map((e) => e.textContent)).toContain('고칠 칸이 있음 · 빨간 칸을 고친 뒤 적용하세요');
    fireEvent.keyDown(input('과제Y 3차 2027년 참여율'), { key: 'Escape' });
    expect(dialog()).toBeTruthy(); // 입력만 취소
    type(input('과제X 3차 2027년 참여율'), '');
    fireEvent.click(button('적용'));
    expect(current().assignments).toHaveLength(1);
    fireEvent.click(button('이 해 참여 빼기'));
    fireEvent.click(button('적용'));
    expect(current().assignments).toEqual([]);
  });
});

describe('기간 나누기 · 기간 직접 정하기', () => {
  const one = base({ assignments: [assignment({ id: 'k', personId: 'a', projectId: 'x', start: '2027-01', end: '2027-12', rate: 30, autoYear: 3 })] });

  it('칸 옆 기간 나누기 → 뒤 기간 50% → 30→50%, 경계를 옮기면 앞 줄도 함께', () => {
    open(one);
    fireEvent.click(button('과제X 3차 기간 나누기'));
    expect([1, 2].map((i) => [input(`과제X 3차 ${i}번째 시작`).value, input(`과제X 3차 ${i}번째 종료`).value, input(`과제X 3차 ${i}번째 참여율`).value])).toEqual([
      ['2027-01', '2027-06', '30%'],
      ['2027-07', '2027-12', '30%'],
    ]);
    type(input('과제X 3차 2번째 참여율'), '50');
    expect(button('과제X 3차 2027년 참여율 30→50%')).toBeTruthy();
    type(input('과제X 3차 2번째 시작'), '20270916');
    expect(input('과제X 3차 1번째 종료').value).toBe('2027-09-15');
    fireEvent.click(button('적용'));
    expect(current().assignments.map((a) => [a.id === 'k', a.start, a.end, a.rate, a.autoYear])).toEqual([
      [true, '2027-01', '2027-09-15', 30, undefined],
      [false, '2027-09-16', '2027-12', 50, undefined],
    ]);
  });

  it('펼쳐 보기만 하고 적용하면 나뉘지 않음, 나누기 취소는 자동 기간으로', () => {
    open(one, { projectId: 'x', year: 3, split: true });
    const before = current();
    expect(input('과제X 3차 2번째 시작').value).toBe('2027-07');
    fireEvent.click(button('적용'));
    expect(current()).toBe(before);
    act(() => navStore.getState().openAssign({ personId: 'a', projectId: 'x', year: 3, split: true }));
    type(input('과제X 3차 2번째 참여율'), '50');
    fireEvent.click(button('나누기 취소'));
    fireEvent.click(button('적용'));
    expect(current().assignments).toMatchObject([{ start: '2027-01', end: '2027-12', rate: 30, autoYear: 3 }]);
  });

  it('기간 직접 정하기: 시작·종료는 눌러야 보임. 연차 밖·거꾸로면 적용하지 않음', () => {
    open(one);
    expect(screen.queryByLabelText('과제X 3차 시작')).toBeNull();
    fireEvent.click(button('기간 직접 정하기'));
    type(input('과제X 3차 종료'), '2028-02');
    expect(screen.getByText('연차 기간(2027-01~2027-12) 안에서 정하세요')).toBeTruthy();
    fireEvent.click(button('적용'));
    expect(dialog()).toBeTruthy();
    type(input('과제X 3차 종료'), '2027-05-10');
    fireEvent.click(button('적용'));
    const [a] = current().assignments;
    expect([a!.id, a!.start, a!.end, a!.rate, a!.autoYear]).toEqual(['k', '2027-01', '2027-05-10', 30, undefined]);
  });

  it('여러 연차에 걸친 배정은 연차마다 같은 값, 한 칸만 고치면 그 연차만 나뉨', () => {
    open(base({ assignments: [assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2025-04', end: '2027-12', rate: 30 })] }));
    expect(['1차 2025', '2차 2026', '3차 2027'].map((y) => input(`과제X ${y}년 참여율`).value)).toEqual(['30%', '30%', '30%']);
    type(input('과제X 2차 2026년 참여율'), '40');
    fireEvent.click(button('적용'));
    expect(current().assignments.map((a) => [a.start, a.end, a.rate])).toEqual([
      ['2025-04', '2025-12', 30],
      ['2026-01', '2026-12', 40],
      ['2027-01', '2027-12', 30],
    ]);
  });

  it('초과 기간만 나누기: 초과 구간 앞뒤로 나눈 줄을 펼치고, 적용 전에는 저장하지 않음', () => {
    open(one, { overRanges: [{ start: '2027-04', end: '2027-06' }] });
    expect([1, 2, 3].map((i) => input(`과제X 3차 ${i}번째 시작`).value)).toEqual(['2027-01', '2027-04', '2027-07']);
    expect(screen.getByText('참여율 초과 기간')).toBeTruthy();
    type(input('과제X 3차 2번째 참여율'), '10');
    expect(current().assignments).toHaveLength(1);
    fireEvent.click(button('적용'));
    expect(current().assignments.map((a) => a.rate)).toEqual([30, 10, 30]);
  });

  it('과제 기간 밖 배정은 알리고 빼기', () => {
    open(base({ assignments: [assignment({ personId: 'a', projectId: 'y', start: '2027-01', end: '2027-12', rate: 20 })] }));
    expect(screen.getByText(/과제 기간 밖 2027-09~2027-12 20%/)).toBeTruthy();
    fireEvent.click(button('과제 기간 밖 빼기'));
    fireEvent.click(button('적용'));
    expect(current().assignments[0]).toMatchObject({ start: '2027-01', end: '2027-08', rate: 20 });
  });
});

describe('표에서 열기', () => {
  const both = (d: Dataset) => {
    act(() => appStore.getState().replaceDataset(d));
    render(
      <>
        <RateSheetPage />
        <PersonAssignDialog />
      </>,
    );
  };

  it("칸 메뉴에서 열어 3차를 60%로 바꿔 적용하면 표 칸이 바로 '평균'과 '연차별'로 바뀜", () => {
    both(base({ assignments: [assignment({ personId: 'a', projectId: 'x', start: '2025-04', end: '2027-12', rate: 50 })] }));
    const cell = () => screen.getByTestId('sheet-row-a').querySelector('[data-cell$="-1"]')!.textContent;
    fireEvent.contextMenu(input('가상A 과제X 참여율'));
    fireEvent.click(screen.getByRole('menuitem', { name: '참여 기간 · 연차별로 다르게' }));
    fireEvent.click(button('과제X 연차별로 다르게'));
    type(input('과제X 3차 2027년 참여율'), '60');
    expect(input('가상A 과제X 참여율').value).toBe('50%'); // 적용 전: 창에만 보이고 표는 그대로
    fireEvent.click(button('적용'));
    expect(current().assignments.map((a) => [a.start, a.end, a.rate])).toEqual([['2025-04', '2026-12', 50], ['2027-01', '2027-12', 60]]);
    expect(cell()).toContain('평균 ');
    expect(cell()).toContain('연차별 · 기준일 50%');
    expect(screen.getByTestId('total-a').textContent).toBe('50%');
  });

  it("'연차별' 칸을 누르면 배정 창이 그 과제에서 열림", () => {
    both(
      base({
        assignments: [
          assignment({ personId: 'a', projectId: 'x', start: '2027-01', end: '2027-06', rate: 30 }),
          assignment({ personId: 'a', projectId: 'x', start: '2027-07', end: '2027-12', rate: 50 }),
        ],
      }),
    );
    fireEvent.click(button(/^가상A 과제X 참여율 평균/));
    expect(button('과제X 3차 2027년 참여율 30→50%')).toBeTruthy();
  });
});

describe('기간 – 참여율 줄 (순수 함수)', () => {
  const l = (start: string, end: string, rate: number | null = 30, id = 'k') => ({ id, start, end, rate });
  it('가운데에서 나누기: 달, 한 달 안이면 16일, 하루면 못 나눔', () => {
    expect(halve(l('2027-01', '2027-12'))?.map((x) => [x.start, x.end])).toEqual([['2027-01', '2027-06'], ['2027-07', '2027-12']]);
    expect(halve(l('2027-03', '2027-03'))?.map((x) => [x.start, x.end])).toEqual([['2027-03', '2027-03-15'], ['2027-03-16', '2027-03']]);
    expect(halve(l('2027-03-16', '2027-03-16'))).toBeNull();
  });
  it('이어진 줄만 경계를 함께 옮김', () => {
    const a = [l('2027-01', '2027-06'), l('2027-07', '2027-12')];
    expect(moveEdge(a, 0, { end: '2027-03' })[1]!.start).toBe('2027-04');
    const gap = [l('2027-01', '2027-05'), l('2027-07', '2027-12')];
    expect(moveEdge(gap, 1, { start: '2027-08' })[0]!.end).toBe('2027-05');
  });
  it('합치기는 나눈 새 줄끼리만 (원래 두 배정은 그대로)', () => {
    expect(mergeLines([l('2027-01', '2027-06'), l('2027-07', '2027-12')])).toEqual({ lines: [l('2027-01', '2027-12')], groups: [0, 0] });
    expect(mergeLines([l('2027-01', '2027-06'), l('2027-07', '2027-12', 30, 'm')]).lines).toHaveLength(2);
    expect(cutLines([l('2027-01', '2027-12')], [{ start: '2027-01', end: '2027-12' }])).toHaveLength(1);
    expect(lineError(l('2027-06', '2027-05'), { start: '2027-01', end: '2027-12' })).toBe('종료가 시작보다 뒤여야 함');
  });
});
