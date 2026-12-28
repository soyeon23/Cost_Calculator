// @vitest-environment jsdom
/** 연구책임자 지정과 3책5공 표시 (D91): 과제 화면 ↔ 인력 정보 ↔ 참여율 현황 ↔ 신규 과제 검토. 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { leadIds, setLeads } from '../../src/engine/lead';
import { appStore } from '../../src/store';
import { navStore } from '../../src/ui/nav';
import { PersonPanel } from '../../src/ui/panels/PersonPanel';
import { ProjectPanel } from '../../src/ui/panels/ProjectPanel';
import { ReviewPage } from '../../src/ui/pages/ReviewPage';
import { PersonAssignDialog } from '../../src/ui/sheet/PersonAssignDialog';
import { RateSheetPage } from '../../src/ui/sheet/RateSheetPage';
import { external } from '../engine/fixtures';
import { appendixData, TODAY } from '../engine/rateFixture';

const current = () => appStore.getState().dataset;
const load = (d: Dataset) => act(() => appStore.getState().replaceDataset(d));
const box = (name: string | RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
let confirm: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28) });
  confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ tab: 'sheet', panel: undefined, assign: undefined, showSecrets: false, sheet: { shown: [], date: TODAY } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const limitIn = (id: string) => {
  cleanup();
  render(<RateSheetPage />);
  return screen.getByTestId(`limit-${id}`);
};

describe('연구책임자 지정', () => {
  // 화면을 여러 번 그리는 느린 테스트라, 여러 묶음을 동시에 돌리면 기본 5초를 넘을 수 있음
  it("과제 화면과 인력 정보에서 하나씩 → '책임 2/3 · 참여 2/5' 주황, 이전 책임자는 해제, 서로 같은 값, 검토 판정 반영", { timeout: 20_000 }, () => {
    load(appendixData()); // 과제X·Y 책임자는 가상H
    render(<ProjectPanel projectId="x" />);
    expect([box('가상H 연구책임자').checked, box('가상D 연구책임자').checked]).toEqual([true, false]);
    // 취소하면 그대로
    confirm.mockReturnValueOnce(false);
    fireEvent.click(box('가상D 연구책임자'));
    expect(box('가상D 연구책임자').checked).toBe(false);
    fireEvent.click(box('가상D 연구책임자'));
    expect(confirm.mock.lastCall![0]).toContain('가상H → 참여연구원으로 바뀜');
    expect([box('가상H 연구책임자').checked, box('가상D 연구책임자').checked]).toEqual([false, true]);
    expect(leadIds(current(), 'x')).toEqual(['H']); // 저장 전
    click('저장');
    expect(leadIds(current(), 'x')).toEqual(['D']);
    cleanup();

    render(<PersonPanel personId="D" />);
    expect([box('과제X').checked, box('과제Y').checked]).toEqual([true, false]);
    expect(screen.getByTestId('person-limit').textContent).toContain('책임 1/3 · 참여 2/5');
    fireEvent.click(box('과제Y'));
    expect(screen.getByTestId('person-limit').textContent).toContain('책임 2/3 · 참여 2/5');
    click('저장');
    expect(leadIds(current(), 'y')).toEqual(['D']);
    cleanup();
    render(<ProjectPanel projectId="y" />);
    expect([box('가상H 연구책임자').checked, box('가상D 연구책임자').checked]).toEqual([false, true]);

    const cell = limitIn('D');
    expect(cell.textContent).toBe('책임 2/3 · 참여 2/5');
    expect(within(cell).getByText('책임 2/3').className).toContain('text-orange-700');
    expect(within(cell).getByText('참여 2/5').className).not.toContain('text-orange-700');
    expect(screen.getByTestId('limit-H').textContent).toBe('책임 1/3 · 참여 3/5');
    fireEvent.mouseEnter(screen.getByRole('button', { name: '3책5공 설명' }));
    expect(screen.getByRole('tooltip').textContent).toBe('책임 = 연구책임자 과제 수(최대 3), 참여 = 동시수행 과제 수(최대 5)');
    cleanup();

    // 외부 과제까지 책임이면 새 과제의 책임자가 될 수 없음
    load({ ...current(), externalParticipations: [external({ id: 'e1', personId: 'D', title: '외부 과제', role: 'member', start: '2026-01', end: '2027-12', rate: 5 })] });
    render(<PersonPanel personId="D" />);
    fireEvent.click(box(/^외부 과제/));
    click('저장');
    cleanup();
    render(<ReviewPage />);
    for (const [label, v] of [['사업기간 시작', '2027-01-01'], ['사업기간 종료', '2027-12-31']] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
      fireEvent.blur(screen.getByLabelText(label));
    }
    fireEvent.click(box('연구책임자 필요'));
    expect(screen.getByTestId('review-D').textContent).toContain('책임 3/3 · 참여 3/5');
    expect(screen.getByTestId('review-D').textContent).toContain('책임 과제 4개가 됨');
    expect(screen.getByTestId('review-H').textContent).not.toContain('책임 과제 4개가 됨');
  });

  it('인력 정보에서 해제, 취소하면 저장 안 함', () => {
    load(appendixData());
    render(<PersonPanel personId="H" />);
    fireEvent.click(box('과제X'));
    click('취소');
    expect(leadIds(current(), 'x')).toEqual(['H']);
    cleanup();
    render(<PersonPanel personId="H" />);
    fireEvent.click(box('과제X'));
    click('저장');
    expect([leadIds(current(), 'x'), leadIds(current(), 'y')]).toEqual([[], ['H']]);
  });

  it('외부 과제: 과제명·기관이 같은 다른 사람의 책임을 확인 후 해제', () => {
    const ext = (id: string, personId: string, role: 'PI' | 'member', organization = '가상기관') => external({ id, personId, title: '외부 과제', organization, role, start: '2026-01', end: '2027-12', rate: 5 });
    load({ ...appendixData(), externalParticipations: [ext('e1', 'A', 'PI'), ext('e2', 'B', 'member'), ext('e3', 'C', 'PI', '다른기관')] });
    render(<PersonPanel personId="B" />);
    fireEvent.click(box(/^외부 과제/));
    expect(confirm).toHaveBeenCalledTimes(1);
    click('저장');
    expect(confirm).toHaveBeenCalledTimes(1); // 저장할 때 다시 묻지 않음
    expect(current().externalParticipations.map((x) => x.role)).toEqual(['member', 'PI', 'PI']);
  });

  it('참여율 현황 메뉴와 배정 창에서 골라도 과제당 1명', () => {
    load(appendixData());
    act(() => navStore.getState().openAssign({ personId: 'D' }));
    render(<PersonAssignDialog />);
    confirm.mockReturnValueOnce(false);
    fireEvent.change(screen.getByLabelText('과제X 역할'), { target: { value: 'PI' } });
    expect((screen.getByLabelText('과제X 역할') as HTMLSelectElement).value).toBe('member');
    fireEvent.change(screen.getByLabelText('과제X 역할'), { target: { value: 'PI' } });
    click('적용');
    expect(leadIds(current(), 'x')).toEqual(['D']);
    cleanup();
    render(<RateSheetPage />);
    fireEvent.contextMenu(screen.getByLabelText('가상A 과제X 참여율'));
    fireEvent.click(screen.getByRole('menuitemradio', { name: '연구책임자' }));
    expect(leadIds(current(), 'x')).toEqual(['A']);
    click('과제X 과제 정보 수정');
    expect(navStore.getState().panel).toEqual({ kind: 'project', id: 'x' });
  });

  it('바뀌는 것이 없으면 같은 배열, 다른 과제는 그대로', () => {
    const d = appendixData();
    expect(setLeads(d, 'x', ['H'])).toBe(d.assignments);
    expect(setLeads(d, 'x', []).filter((a) => a.role === 'PI').map((a) => a.projectId)).toEqual(['y', 'h1']);
  });
});
