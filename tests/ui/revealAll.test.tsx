// @vitest-environment jsdom
/** 상단 '금액 모두 보기 / 가리기' (D85). 이름·금액은 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
  const row = screen.getByTestId('review-a').textContent!;
  expect([row.includes('24,000,000'), row.includes('14,400,000')], '신규 과제 검토').toEqual([shown, shown]);
  tab('settings');
  act(() => navStore.getState().openPanel({ kind: 'project', id: 'x' }));
  expect(html().includes('24,000,000'), '과제 화면').toBe(shown);
  act(() => navStore.setState({ panel: undefined }));
}

it('모두 보기 → 참여율 현황·신규 과제 검토·과제 화면에 금액 표시, 모두 가리기 → 다시 가림', () => {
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
  click('가상A 최대 인건비 보기');
  expect(html()).toContain('24,000,000');
  expect(screen.getByTestId('review-b').textContent).not.toContain('36,000,000');
  click('금액 모두 가리기');
  expect(html()).not.toMatch(/24,000,000|36,000,000/);
  expect(button('금액 모두 보기')).toBeTruthy();
  // 모두 본 뒤 한 사람만 가렸다가 다시 펼쳐도 '모두 가리기'면 전부 가림
  click('금액 모두 보기');
  click('가상A 최대 인건비 가리기');
  click('가상A 최대 인건비 보기');
  click('금액 모두 가리기');
  expect(html()).not.toMatch(/24,000,000|36,000,000/);
  // 펼친 칸이 있는 화면을 떠나면 세지 않음
  click('가상A 최대 인건비 보기');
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

it("설정 '인건비 금액도 가리기'가 꺼져 있으면 비활성, 이유 표시", async () => {
  render(<App />);
  expect(button('금액 모두 보기').disabled).toBe(false);
  await act(() => appStore.getState().setHideAmounts(false));
  expect([button('금액 모두 보기').disabled, button('금액 모두 보기').title]).toEqual([true, "설정에서 '인건비 금액도 가리기'를 켜면 사용"]);
});
