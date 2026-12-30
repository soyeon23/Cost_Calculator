// @vitest-environment jsdom
/** 과제 만들기 창의 끝자리 조정 인원 (D96): 급여 정산 기능을 끈 상태에서도 동작. 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { appStore } from '../../src/store';
import { App } from '../../src/ui/App';
import { navStore } from '../../src/ui/nav';
import { dataset, person, salary } from '../engine/fixtures';

const pay = (won: number) => [{ effectiveFrom: '2020-01', components: salary(won) }];
// 가상A 60,000,000 × 30% × 2년 = 36,000,000 · 가상B 48,000,000 × 20% × 2년 = 19,200,000
const data = (over: Partial<CapacityScenario> = {}): Dataset => ({
  ...dataset({ persons: [person({ id: 'A', name: '가상A', salaryHistory: pay(60_000_000) }), person({ id: 'B', name: '가상B', salaryHistory: pay(48_000_000) })] }),
  company: { size: 'sme', specialistRegistered: true },
  capacityScenarios: [
    { id: 's', name: '신규', start: '2027-01-01', end: '2028-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-28T09:00', funds: { A: 'cash', B: 'cash' }, fixedRates: { A: 30, B: 20 }, plan: { method: 'target' }, targetCash: 55_221_000, ...over },
  ],
});
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const settlement = (on: boolean) => act(() => appStore.getState().setSettlement(on));
const dialog = () => within(screen.getByRole('dialog', { name: '과제 만들기' }));
const select = (kind: string) => dialog().getByLabelText(`${kind} 끝자리 조정 인원`) as HTMLSelectElement;
const start = (d = data()) => {
  act(() => appStore.getState().replaceDataset(d));
  render(<App />);
  click('신규 과제 검토');
  click('신규 열기');
};
const create = () => fireEvent.click(dialog().getByRole('button', { name: '과제 만들기' }));
const made = () => {
  const d = appStore.getState().dataset;
  return { d, project: d.projects[0]!, total: computeReport(d).total, rates: d.assignments.map((a) => a.rate) };
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28) });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ tab: 'sheet', panel: undefined, assign: undefined });
  appStore.setState({ ready: true });
  await settlement(false);
});
afterEach(async () => {
  cleanup();
  await settlement(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('급여 정산 기능을 끈 상태', () => {
  // 화면을 여러 번 그리는 느린 테스트라, 여러 묶음을 동시에 돌리면 기본 5초를 넘을 수 있음
  it('21,000원 부족: 남은 금액 설명, 기본 가상A, 만들면 합계 = 목표, 과제 정보에 조정 인원 표시·변경·저장', { timeout: 20_000 }, () => {
    start();
    expect(screen.getByTestId('bar-left-cash').textContent).toBe('0원');
    const tip = screen.getByRole('button', { name: '남은 금액 설명' });
    fireEvent.mouseEnter(tip);
    expect(screen.getByRole('tooltip').textContent).toBe('목표 − 배정 금액. 아래에서 끝자리 조정 인원을 고르면 남은 금액이 그 사람에게 더해져 0원이 됩니다');
    fireEvent.mouseLeave(tip);
    click('이 구성으로 과제 만들기');
    expect(select('현금').value).toBe('A');
    expect([...select('현금').options].map((o) => o.text)).toEqual(['조정 안 함', '가상A', '가상B']);
    expect(screen.getByTestId('tail-cash').textContent).toContain('2차 금액에 +21,000원 · 최종 참여율 30% → 30.04%');
    create();
    const x = made();
    expect([x.total.cash, x.total.inKind, x.rates]).toEqual([55_221_000, 0, [30, 20]]);
    // 과제 정보 화면 (급여 정산을 꺼도): 접힌 '추가 설정' 밖에 (D97)
    expect(screen.getByTestId('project-advanced').contains(screen.getByTestId('fund-adjust'))).toBe(false);
    const who = screen.getByLabelText('2차년도 현금 조정 인원') as HTMLSelectElement;
    expect(who.value).toBe('A');
    fireEvent.change(who, { target: { value: 'B' } });
    click('저장');
    expect(made().project.fundAdjust).toEqual({ 2: { cash: { target: 27_621_000, personId: 'B' } } });
    expect(made().total.cash).toBe(55_221_000);
  });

  it('화면 아래 금액 줄에서 바로 고르고, 검토안에 저장되고, 과제 만들기 창에 이어짐 (D97)', () => {
    start();
    const pick = () => screen.getByLabelText('현금 끝자리 조정 인원') as HTMLSelectElement;
    expect([pick().value, screen.getByTestId('bar-tail').contains(pick())]).toEqual(['A', true]);
    expect(screen.getByTestId('bar-tail-cash').textContent).toMatch(/^현금21,000원을.*2차 금액에 더해 목표와 맞춤$/);
    fireEvent.change(pick(), { target: { value: 'B' } });
    expect(pick().value).toBe('B');
    click('변경 저장');
    expect(appStore.getState().dataset.capacityScenarios![0]!.tailPersons).toEqual({ cash: 'B' });
    click('이 구성으로 과제 만들기');
    expect(select('현금').value).toBe('B');
    create();
    expect(made().project.fundAdjust).toEqual({ 2: { cash: { target: 27_621_000, personId: 'B' } } });
  });

  it('사람을 고르면 저장하지 않아도 바로 남은 금액 0원, 조정 안 함이면 다시 21,000원. 연차별 표·목표 결과도 같은 값 (D98)', () => {
    start();
    const bar = () => ['bar-cash', 'bar-total', 'bar-left-cash'].map((id) => screen.getByTestId(id).textContent);
    const choose = (value: string) => fireEvent.change(screen.getByLabelText('현금 끝자리 조정 인원'), { target: { value } });
    expect(bar()).toEqual(['55,221,000원', '55,221,000원', '0원']);
    expect(screen.getByTestId('plan-targets').textContent).toBe('현금 100% 목표 55,221,000원');
    click('연차별 보기 ▴');
    expect(screen.getByTestId('year-cost-1').textContent).toContain('27,600,000원');
    expect(screen.getByTestId('year-cost-2').textContent).toContain('27,621,000원');
    expect(screen.getByTestId('fund-line-cash').textContent).toContain('직접 배정 55,200,000원 · 자동 배정 0원 · 끝자리 조정 21,000원');
    choose('');
    expect(bar()).toEqual(['55,200,000원', '55,200,000원', '21,000원']);
    expect(screen.getByTestId('year-cost-2').textContent).toContain('27,600,000원');
    choose('B');
    expect(bar()).toEqual(['55,221,000원', '55,221,000원', '0원']);
    click('연봉 모두 보기');
    expect(screen.getByTestId('amount-A').textContent).toContain('36,000,000원');
    expect(screen.getByTestId('amount-B').textContent).toContain('19,221,000원');
  });

  it('금액 줄은 맞출 끝자리가 있을 때만: 남은 금액이 없거나, 크게 모자라거나, 목표가 없으면 줄이 없음 (D109)', () => {
    start(data({ targetCash: 55_200_000 }));
    expect(screen.queryByTestId('bar-tail')).toBeNull();
    cleanup();
    start(data({ targetCash: 5_000_000_000 }));
    expect([screen.queryByTestId('bar-tail'), screen.getByTestId('review-verdict').textContent!.startsWith('목표 미달')]).toEqual([null, true]);
    cleanup();
    start(data({ plan: { method: 'max' } }));
    expect(screen.queryByTestId('bar-tail')).toBeNull();
  });

  it('조정 안 함이면 금액도 과제도 그대로', () => {
    start();
    click('이 구성으로 과제 만들기');
    fireEvent.change(select('현금'), { target: { value: '' } });
    expect(screen.getByTestId('tail-cash').textContent).not.toContain('최종 참여율');
    create();
    expect(made().total.cash).toBe(55_200_000);
    expect(made().project).not.toHaveProperty('fundAdjust');
    expect(screen.queryByTestId('fund-adjust')).toBeNull();
  });

  it('현금·현물 목표가 둘 다 있으면 각각 고름. 창에서 참여율을 고치면 다시 계산', () => {
    start(data({ funds: { A: 'cash', B: 'inKind' }, targetCash: 36_021_000, targetInKind: 19_205_000 }));
    click('이 구성으로 과제 만들기');
    expect([select('현금').value, select('현물').value]).toEqual(['A', 'B']);
    fireEvent.change(select('현물'), { target: { value: '' } });
    fireEvent.change(dialog().getByLabelText('가상A 참여율'), { target: { value: '30.01' } });
    expect(screen.getByTestId('tail-cash').textContent).toContain('목표까지 9,000원 남음');
    create();
    expect(made().total).toEqual({ cash: 36_021_000, inKind: 19_200_000, total: 55_221_000 });
  });

  it('목표가 없는 배정 방식과 가정으로 포함에는 보이지 않음', () => {
    start(data({ plan: { method: 'max' } }));
    click('이 구성으로 과제 만들기');
    expect(screen.queryByTestId('tail')).toBeNull();
  });
});

it('급여 정산을 켜면 같은 조정이 계상 표기 방식(최종 참여율)과 함께 보이고, 해제하면 풀림', async () => {
  await settlement(true);
  start();
  click('이 구성으로 과제 만들기');
  create();
  expect((screen.getByLabelText('계상 표기 방식') as HTMLSelectElement).value).toBe('finalRate');
  expect(screen.queryByLabelText('2차년도 목표 금액')).toBeNull(); // 합계 조정 대신 현금·현물별
  expect(screen.getByLabelText('1차년도 목표 금액')).toBeTruthy();
  click('2차년도 현금 끝자리 조정 해제');
  click('저장');
  expect(made().project).not.toHaveProperty('fundAdjust');
  expect(made().total.cash).toBe(55_200_000);
});
