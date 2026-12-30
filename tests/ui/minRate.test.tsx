// @vitest-environment jsdom
/** 과제별 최소 참여율 화면 (D99): 신규 과제 검토 → 과제 정보 → 참여율 현황, 설정 기본값. 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { rateStatusSheet } from '../../src/io/rateExcel';
import { appStore } from '../../src/store';
import { parseSettings } from '../../src/store/storage';
import { App } from '../../src/ui/App';
import { navStore } from '../../src/ui/nav';
import { assignment, dataset, person, project } from '../engine/fixtures';

const MIN = '최소 참여율 (공고 기준)';
const YEARS = [{ year: 1, start: '2026-01', end: '2027-12' }];
const data = (minRate?: number): Dataset =>
  dataset({
    persons: [person({ id: 'a', name: '가상A' }), person({ id: 'b', name: '가상B' }), person({ id: 'c', name: '가상C' })],
    projects: [project({ id: 'x', name: '과제X', periods: YEARS, ...(minRate ? { minRate } : {}) })],
    assignments: [5, 10, 0].map((rate, i) => assignment({ id: `r${i}`, personId: 'abc'[i]!, projectId: 'x', start: '2026-01', end: '2027-12', rate, autoSpan: true })),
  });
const current = () => appStore.getState().dataset;
const type = (label: string, value: string) => {
  const el = screen.getByLabelText(label);
  fireEvent.change(el, { target: { value } });
  fireEvent.blur(el);
};
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const tip = (el: HTMLElement) => {
  fireEvent.mouseEnter(el);
  const t = screen.getByRole('tooltip').textContent;
  fireEvent.mouseLeave(el);
  return t;
};
const start = (d: Dataset) => {
  act(() => appStore.getState().replaceDataset(d));
  render(<App />);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28) });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ tab: 'sheet', panel: undefined, assign: undefined });
  appStore.setState({ ready: true });
});
afterEach(async () => {
  cleanup();
  await act(() => appStore.getState().setNewMinRate(undefined));
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('신규 과제 검토', () => {
  // 화면을 여러 번 그리는 느린 테스트라, 여러 묶음을 동시에 돌리면 기본 5초를 넘을 수 있음
  it('기본값 10%와 안내, 직접 넣은 5%는 오류 + 이유, ③이 크면 그 값, 만든 과제에 저장되고 과제 정보에서 보임', { timeout: 20_000 }, () => {
    start(dataset({ persons: [person({ id: 'a', name: '가상A' })] }));
    click('신규 과제 검토');
    expect(value(MIN)).toBe('10');
    expect(tip(screen.getByRole('button', { name: '최소 참여율 설명' }))).toContain('공고에서 정한 과제별 최소 참여율');
    expect(screen.getByTestId('min-rate-note').textContent).toBe('이 과제의 최소 참여율 10% (공고 기준, ① 과제 정보에서 변경)');
    type('과제명', '신규');
    type('사업기간 시작', '2027-01-01');
    type('사업기간 종료', '2027-12-31');
    click('가상A 자세히 펼치기'); // 배정 전의 직접 입력은 펼치면 보임 (D108)
    type('가상A 배정 참여율', '5');
    const error = screen.getByTestId('fixed-error-a');
    expect(error.textContent).toBe('최소 10%');
    expect(tip(within(error).getByText('최소 10%'))).toBe('이 과제의 최소 참여율 10% (공고 기준, ① 과제 정보에서 변경)');
    expect(tip(screen.getByRole('button', { name: '배정 참여율 설명' }))).toContain('이 과제의 최소 참여율 10% (공고 기준, ① 과제 정보에서 변경)');
    type('참여연구원 인원', '1');
    type('참여연구원 최소 참여율', '20');
    expect(error.textContent).toBe('최소 20%');
    type(MIN, '');
    expect(screen.queryByTestId('fixed-error-a')).toBeNull();
    type(MIN, '12');
    type('가상A 배정 참여율', '30');
    click('이 구성으로 과제 만들기');
    fireEvent.click(within(screen.getByRole('dialog', { name: '과제 만들기' })).getByRole('button', { name: '과제 만들기' }));
    expect(current().projects[0]!.minRate).toBe(12);
    expect(screen.getAllByLabelText(MIN).map((x) => (x as HTMLInputElement).value)).toEqual(['12', '12']); // 검토안과 새로 열린 과제 정보
  });

  it('설정의 기본값: 새 검토안에만 적용, 비우면 10%', async () => {
    start(dataset({}));
    click('설정');
    const label = '새 검토안의 최소 참여율 기본값';
    expect([value(label), (screen.getByLabelText(label) as HTMLInputElement).placeholder]).toEqual(['', '10']);
    await act(async () => type(label, '15'));
    click('신규 과제 검토');
    expect(value(MIN)).toBe('15');
    click('설정');
    await act(async () => type(label, ''));
    click('신규 과제 검토');
    expect(value(MIN)).toBe('10');
    expect([parseSettings({ autoSave: true, newMinRate: 15 }).newMinRate, parseSettings({ autoSave: true, newMinRate: 'x' }).newMinRate]).toEqual([15, undefined]);
  });
});

describe('기존 과제', () => {
  it('비어 있으면 표시 없음 → 과제 정보에서 10%를 넣으면 5%인 사람만 주황 표시, 데이터는 그대로, 다시 비우면 사라짐', () => {
    start(data());
    const before = current().assignments;
    expect(screen.queryByText(/최소 미만/)).toBeNull();
    act(() => navStore.getState().openPanel({ kind: 'project', id: 'x' }));
    expect(value(MIN)).toBe('');
    type(MIN, '10');
    click('저장');
    expect(current().projects[0]!.minRate).toBe(10);
    const tag = within(screen.getByTestId('state-a')).getByText('최소 미만(공고 10%)');
    expect(tag.className).toContain('orange');
    expect(tip(tag)).toBe('과제X: 5% · 이 과제의 최소 참여율 10% (공고 기준, 과제 정보에서 변경)\n참여율은 0%(불참) 또는 최소 참여율 이상이어야 함 · 데이터는 바꾸지 않음');
    expect(screen.getAllByText(/최소 미만/)).toHaveLength(1);
    expect(current().assignments).toEqual(before);
    act(() => navStore.getState().openPanel({ kind: 'project', id: 'x' }));
    type(MIN, '');
    click('저장');
    expect('minRate' in current().projects[0]!).toBe(false);
    expect(screen.queryByText(/최소 미만/)).toBeNull();
  });
  it('엑셀의 상태 열도 같은 글자', () => {
    const { rows } = rateStatusSheet(data(10), { date: '2026-12-28', settlement: false, salary: 'all' });
    expect(rows.filter((r) => r.some((x) => typeof x === 'string' && x.includes('최소 미만(공고 10%)'))).map((r) => r[0])).toEqual(['가상A']);
  });
});
