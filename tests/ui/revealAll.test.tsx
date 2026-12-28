// @vitest-environment jsdom
/** 상단 '금액 모두 보기 / 가리기' (D85). 이름·금액은 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CapacityScenario } from '../../src/domain/types';
import { appStore } from '../../src/store';
import { App } from '../../src/ui/App';
import { navStore, type TabId } from '../../src/ui/nav';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const html = () => document.body.innerHTML;
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const click = (name: string) => fireEvent.click(button(name));
const tab = (id: TabId) => act(() => navStore.getState().setTab(id));
const scenario: CapacityScenario = {
  id: 's', name: '신규', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-28T09:00', fixedRates: { a: 30, b: 20 },
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28) }); // 공고일이 비면 오늘이 기준 (D92)
  navStore.setState({ ...navStore.getInitialState() });
  await act(async () => {
    await appStore.getState().init();
    await appStore.getState().setSettlement(true);
    await appStore.getState().setHideAmounts(true);
    appStore.getState().replaceDataset(
      dataset({
        persons: [
          person({ id: 'a', name: '가상A', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(48_000_000) }] }),
          person({ id: 'b', name: '가상B', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(36_000_000) }] }),
        ],
        projects: [project({ id: 'x', name: '과제X', periods: [{ year: 1, start: '2027-01', end: '2027-12' }] })],
        assignments: [assignment({ personId: 'a', projectId: 'x', start: '2027-01', end: '2027-12', rate: 50 })],
        capacityScenarios: [scenario],
      }),
    );
  });
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  await act(async () => {
    await appStore.getState().setHideAmounts(false);
    await appStore.getState().setSettlement(false);
  });
});

/** 가상A: 연봉 48,000,000 · 최대 인건비 24,000,000 · 이번 배정 14,400,000 · 과제X 계상액 24,000,000 */
function expectAll(shown: boolean) {
  tab('sheet');
  expect(html().includes('48,000,000'), '참여율 현황').toBe(shown);
  tab('capacity');
  click('신규 열기');
  click('가상A 자세히 펼치기');
  const row = screen.getByTestId('review-a').textContent! + screen.getByTestId('detail-a').textContent!;
  expect([row.includes('24,000,000'), row.includes('14,400,000')], '신규 과제 검토').toEqual([shown, shown]);
  tab('settings');
  act(() => navStore.getState().openPanel({ kind: 'project', id: 'x' }));
  expect(html().includes('24,000,000'), '과제 화면').toBe(shown);
  act(() => navStore.setState({ panel: undefined }));
}

// 화면을 여러 번 그리는 느린 테스트라, 여러 묶음을 동시에 돌리면 기본 5초를 넘을 수 있음
it('모두 보기 → 참여율 현황·신규 과제 검토·과제 화면에 금액 표시, 모두 가리기 → 다시 가림', { timeout: 20_000 }, () => {
  render(<App />);
  expectAll(false);
  click('금액 모두 보기');
  expectAll(true);
  click('금액 모두 가리기');
  expectAll(false);
});

it("눈 버튼으로 한 사람만 펼친 상태면 버튼이 '모두 가리기'이고, 누르면 다른 사람을 펼치지 않고 가림", () => {
  render(<App />);
  tab('capacity');
  click('신규 열기');
  click('가상A 자세히 펼치기');
  click('가상B 자세히 펼치기');
  click('가상A 연봉·최대 인건비 보기');
  expect(html()).toContain('24,000,000');
  expect(screen.getByTestId('detail-b').textContent).not.toContain('36,000,000');
  click('금액 모두 가리기');
  expect(html()).not.toMatch(/24,000,000|36,000,000/);
  expect(button('금액 모두 보기')).toBeTruthy();
  // 모두 본 뒤 한 사람만 가렸다가 다시 펼쳐도 '모두 가리기'면 전부 가림
  click('금액 모두 보기');
  click('가상A 연봉·최대 인건비 가리기');
  click('가상A 연봉·최대 인건비 보기');
  click('금액 모두 가리기');
  expect(html()).not.toMatch(/24,000,000|36,000,000/);
  // 펼친 칸이 있는 화면을 떠나면 세지 않음
  click('가상A 연봉·최대 인건비 보기');
  tab('settings');
  expect(button('금액 모두 보기')).toBeTruthy();
});

it("참여율 현황의 '연봉 보기 / 가리기'와 같은 상태", () => {
  render(<App />);
  click('연봉 보기');
  expect(button('금액 모두 가리기')).toBeTruthy();
  click('금액 모두 가리기');
  expect(button('연봉 보기')).toBeTruthy();
  click('금액 모두 보기');
  expect(button('연봉 가리기')).toBeTruthy();
});

it('저장하지 않음: 보기 상태에서 앱을 새로 열면 가림', async () => {
  render(<App />);
  click('금액 모두 보기');
  expect(html()).toContain('48,000,000');
  expect(JSON.stringify([appStore.getState().settings, { ...localStorage }, { ...sessionStorage }])).not.toMatch(/secret/i);
  cleanup();
  // 새로고침 = 모듈을 다시 읽음
  vi.resetModules();
  const fresh = await import('../../src/ui/nav');
  expect(fresh.navStore).not.toBe(navStore);
  expect([fresh.navStore.getState().showSecrets, fresh.navStore.getState().openSecrets]).toEqual([false, 0]);
});

it("설정 '인건비 금액도 가리기'가 꺼져 있으면 버튼 숨김", async () => {
  render(<App />);
  expect(button('금액 모두 보기')).toBeTruthy();
  await act(() => appStore.getState().setHideAmounts(false));
  expect(screen.queryByRole('button', { name: /금액 모두/ })).toBeNull();
});

describe('신규 과제 검토의 연봉 열 (D87)', () => {
  const five = { ...scenario, start: '2027-04-01', end: '2031-12-31', fixedRates: { a: 30 }, funds: { a: 'inKind' as const } };
  const text = (id: string) => screen.getByTestId(id).textContent!;
  const start = async (annual: number | undefined) => {
    await act(async () => {
      await appStore.getState().setSettlement(false); // 급여 정산 기능 없이도 됨
      appStore.getState().replaceDataset(
        dataset({
          persons: [person({ id: 'a', name: '가상A', hireDate: '2020-01-01', salaryHistory: annual === undefined ? [] : [{ effectiveFrom: '2020-01', components: salary(annual) }] }), person({ id: 'b', name: '가상B', hireDate: '2020-01-01', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(36_000_000) }] })],
          capacityScenarios: [five],
        }),
      );
    });
    render(<App />);
    tab('capacity');
    click('신규 열기');
    click('가상A 자세히 펼치기');
    if (annual !== undefined) click('연차별 보기 ▴');
  };
  const years = () => [1, 2, 3, 4, 5].map((n) => text(`person-year-a-${n}`).split('30%')[1]);
  const save = () => click('저장');

  it('눈 버튼 하나로 그 사람의 연봉·최대 인건비·배정 금액·연차별 금액이 함께 보이고, 다른 사람은 그대로', async () => {
    await start(70_000_000);
    click('가상B 자세히 펼치기');
    expect([text('salary-a'), text('cost-a')]).toEqual(['금액 가림●●●●●●', '금액 가림●●●●●●']);
    expect(html()).not.toMatch(/70,000,000|332,500,000/);
    click('가상A 연봉·최대 인건비 보기');
    expect(text('salary-a')).toBe('70,000,000');
    expect(text('cost-a')).toBe('332,500,000원');
    expect(text('amount-a')).toBe('99,750,000원');
    expect(years()).toEqual(['15,750,000원', ...Array(4).fill('21,000,000원')]);
    expect(text('detail-b')).not.toMatch(/36,000,000|171,000,000/);
    click('가상A 연봉·최대 인건비 가리기');
    expect(text('salary-a')).toBe('금액 가림●●●●●●');
    click('가상A 연차별 금액 보기');
    click('금액 모두 가리기');
    expect(html()).not.toMatch(/70,000,000|332,500,000/);
    click('금액 모두 보기');
    expect([text('salary-a'), text('salary-b')]).toEqual(['70,000,000', '36,000,000']);
  });

  it('연필 → 수정 창에서 연봉을 고치고 저장하면 최대 인건비·배정 금액·연차별 금액이 다시 계산됨', async () => {
    await start(70_000_000);
    click('금액 모두 보기');
    click('가상A 인력 정보 수정');
    expect(screen.getByText('연봉을 바꾸면 참여율 현황과 기존 과제 계산에도 반영됩니다')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('2020-01 기본급'), { target: { value: '80,000,000' } });
    save();
    expect(text('salary-a')).toBe('80,000,000');
    expect(text('cost-a')).toBe('380,000,000원');
    expect(text('amount-a')).toBe('114,000,000원');
    expect(years()).toEqual(['18,000,000원', ...Array(4).fill('24,000,000원')]);
    expect(text('year-cost-total')).toContain('114,000,000원');
  });

  it('급여 변경 추가(2028-01부터 74,000,000): 그 달부터 2~5차 각 22,200,000', async () => {
    await start(70_000_000);
    click('금액 모두 보기');
    click('가상A 인력 정보 수정');
    click('+ 급여 변경');
    fireEvent.change(screen.getAllByLabelText('적용 시작월')[1]!, { target: { value: '2028-01' } });
    fireEvent.change(screen.getByLabelText('2028-01 기본급'), { target: { value: '74,000,000' } });
    save();
    expect(text('salary-a')).toBe('70,000,000\n→ 2028-01 74,000,000');
    expect(years()).toEqual(['15,750,000원', ...Array(4).fill('22,200,000원')]);
    expect(text('person-year-a-total')).toBe('합계104,550,000원');
    expect(text('year-cost-total')).toContain('104,550,000원');
    expect(text('cost-a')).toBe('348,500,000원'); // 52,500,000 + 74,000,000 × 4
  });

  it("'연봉 미입력'을 누르면 수정 창, 넣으면 계산", async () => {
    await start(undefined);
    expect(text('salary-a')).toBe('연봉 미입력');
    click('가상A 연봉 미입력 · 인력 정보 수정');
    click('+ 연봉 입력');
    fireEvent.change(screen.getByLabelText(/기본급$/), { target: { value: '70,000,000' } });
    save();
    expect(text('salary-a')).toBe('금액 가림●●●●●●');
    click('연차별 보기 ▴');
    expect(text('year-cost-1')).toContain('15,750,000원');
  });
});
