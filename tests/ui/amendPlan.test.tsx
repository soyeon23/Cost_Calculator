// @vitest-environment jsdom
/** 공고일 기준·협약변경 반영 계획·연봉 인상 시 확보 가능한 참여율의 화면 (D92·D93). 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CapacityScenario, Dataset, SalaryRecord } from '../../src/domain/types';
import { appStore } from '../../src/store';
import { navStore } from '../../src/ui/nav';
import { ReviewPage } from '../../src/ui/pages/ReviewPage';
import { RateSheetPage } from '../../src/ui/sheet/RateSheetPage';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const text = (id: string) => screen.getByTestId(id).textContent;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const tip = (el: HTMLElement) => {
  fireEvent.mouseEnter(el);
  const hint = screen.getByRole('tooltip').textContent;
  fireEvent.mouseLeave(el);
  return hint;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 1, 15) });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ ...navStore.getInitialState() });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('신규 과제 검토', () => {
  const scenario: CapacityScenario = {
    id: 's', name: '신규', start: '2027-10-01', end: '2029-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-28T09:00', funds: { B: 'cash' }, margin: { personCap: 100 },
    plan: { method: 'target' }, targetCash: 300_000_000, targetByYear: { 1: { cash: 100_000_000 }, 2: { cash: 100_000_000 }, 3: { cash: 100_000_000 } },
  };
  const open = () => {
    const d: Dataset = {
      ...dataset({
        persons: [person({ id: 'B', name: '가상B', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(48_000_000) }] })],
        projects: [project({ id: 'x', name: 'A과제', periods: [{ year: 1, start: '2026-01', end: '2027-08-31' }] })],
        assignments: [assignment({ personId: 'B', projectId: 'x', start: '2026-01', end: '2027-08-31', rate: 70 })],
      }),
      company: { size: 'sme', specialistRegistered: true },
      capacityScenarios: [scenario],
    };
    act(() => appStore.getState().replaceDataset(d));
    render(<ReviewPage />);
    click('신규 열기');
  };

  it('공고일이 비면 오늘 기준 안내, 넣으면 그 날짜 기준', () => {
    open();
    expect(screen.getByText('공고일 (신청 기준일)')).toBeTruthy();
    expect(text('announce-empty')).toBe('비우면 오늘(2027-02-15) 기준');
    expect(tip(screen.getByRole('button', { name: '공고일 설명' }))).toContain('이 날짜에 진행 중인 과제를 기준으로');
    click('가상B 자세히 펼치기');
    expect(tip(screen.getByTestId('max-B'))).toContain('1차: 최대 30% = 1인 상한 100% − 기존 참여율 70% (오늘 2027-02-15 기준: A과제 70%)');
    expect(text('more-basis')).toBe('오늘 기준');
    type('공고일', '2027-09-10');
    fireEvent.blur(screen.getByLabelText('공고일'));
    expect(screen.queryByTestId('announce-empty')).toBeNull();
    expect(text('max-B')).toBe('100%');
    expect(text('more-basis')).toBe('공고일 기준');
    expect(screen.queryByTestId('later-full-B')).toBeNull();
  });

  it("'협약변경 반영 계획 보기'는 기본 끔. 켜면 신청 계획과 나눠 보이고 '협약변경 필요'", () => {
    open();
    const box = () => screen.getByLabelText(/협약변경 반영 계획 보기/, { selector: 'input' }) as HTMLInputElement;
    expect([box().checked, screen.queryByTestId('bar-amended'), screen.queryByText('협약변경 필요')]).toEqual([false, null, null]);
    fireEvent.click(box());
    expect(text('bar-amounts')).toMatch(/^신청 계획.*32,400,000원/);
    expect([text('bar-amended-cash'), text('bar-amended-total')]).toEqual(['99,600,000원', '99,600,000원']);
    expect(text('bar-amended')).toMatch(/\(2차·3차\) 협약변경 필요$/);
    expect(text('amend-B')).toBe('협약변경 필요2~3차 100%');
    expect(text('pick-B')).toContain('30%');
    // 연차별 금액 표와 사람별 연차 표
    click('연차별 보기 ▴');
    const table = within(screen.getByRole('table', { name: /연차별 배정 금액/ }));
    const cells = (name: RegExp) => within(table.getByRole('row', { name })).getAllByRole('cell').map((x) => x.textContent);
    expect(cells(/^1차/).slice(-7)).toEqual(['3,600,000원', '0원', '3,600,000원', '3,600,000원', '0원', '3,600,000원', '']);
    expect(cells(/^2차/).slice(-7)).toEqual(['14,400,000원', '0원', '14,400,000원', '48,000,000원', '0원', '48,000,000원', '협약변경 필요']);
    click('가상B 자세히 펼치기');
    expect(text('person-year-B-2')).toMatch(/30%.*100%.*협약변경 필요$/);
    expect(text('person-year-B-1')).not.toContain('협약변경');
    expect(document.body.innerHTML).not.toMatch(/person-year-B-2[^]*?48,000,000[^]*?person-year-B-3/); // 사람별 금액은 가린 채
    // 저장
    click('변경 저장');
    expect(appStore.getState().dataset.capacityScenarios![0]!.plan).toEqual({ method: 'target', amend: true });
  });
});

describe('참여율 현황', () => {
  const pay = (...rows: [string, number][]): SalaryRecord[] => rows.map(([effectiveFrom, won]) => ({ effectiveFrom, components: salary(won) }));
  const open = (salaryHistory: SalaryRecord[]) => {
    act(() =>
      appStore.getState().replaceDataset(
        dataset({
          persons: [person({ id: 'C', name: '가상C', salaryHistory })],
          projects: [project({ id: 'x', name: 'A과제' })],
          assignments: [assignment({ personId: 'C', projectId: 'x', start: '2026-01', end: '2027-12', rate: 30 })],
        }),
      ),
    );
    render(<RateSheetPage />);
  };
  it("잔여 옆 '협약변경 시 +2.72%', 툴팁에 과제별 내역. 잔여 합은 그대로, 금액은 없음", () => {
    open(pay(['2025-01', 60_000_000], ['2027-01', 66_000_000]));
    expect(text('gain-C')).toBe('협약변경 시 +2.72%');
    const hint = tip(screen.getByTestId('gain-C'))!;
    expect(hint).toContain('A과제 30% → 27.28% (+2.72%)');
    expect(hint).toContain('연봉 인상분만큼 기존 과제 참여율을 낮추는 협약변경을 하면 확보되는 참여율');
    expect(text('card-gain')).toContain('2.72%');
    expect(text('card-gain')).toContain('참고');
    expect(text('card-left')).toContain('70%');
    expect(document.body.innerHTML).not.toMatch(/6[06],000,000/);
  });
  it('연봉이 그대로거나 내렸으면 표시 없음', () => {
    open(pay(['2025-01', 60_000_000], ['2027-01', 55_000_000]));
    expect([screen.queryByTestId('gain-C'), screen.queryByTestId('card-gain')]).toEqual([null, null]);
  });
});
