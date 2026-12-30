// @vitest-environment jsdom
/** '급여 정산 기능 사용' 스위치 (개편 4차 G4, D70): 끄면 화면만 숨기고 데이터는 그대로 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { appStore } from '../../src/store';
import { App } from '../../src/ui/App';
import { navStore } from '../../src/ui/nav';
import { assignment, dataset, person, project } from '../engine/fixtures';

/** 연봉 없는 사람 1명(참여율 130%), 금액 설정이 들어 있는 과제 */
const data = (): Dataset =>
  dataset({
    persons: [person({ id: 'a', name: '가상A' }), person({ id: 'b', name: '가상B', resignDate: '2026-06-30' })],
    projects: [
      project({ id: 'x', name: '과제X', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostAgreedByYear: { 1: { cash: 1_000_000 } }, cashRatioMin: 10, partialMonth: 'daily', businessName: '가상 사업', stages: [{ name: '1단계', fromYear: 1, toYear: 1 }] }),
      project({ id: 'y', name: '과제Y', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] }),
    ],
    assignments: [
      assignment({ id: 'ax', personId: 'a', projectId: 'x', start: '2026-01', end: '2026-12', rate: 70 }),
      assignment({ id: 'ay', personId: 'a', projectId: 'y', start: '2026-01', end: '2026-12', rate: 60 }),
      assignment({ id: 'bx', personId: 'b', projectId: 'x', start: '2026-01', end: '2026-12', rate: 10 }),
    ],
  });
const tabs = () => within(screen.getByRole('navigation', { name: '화면' })).getAllByRole('button').map((b) => b.textContent);
const settlement = (on: boolean) => act(() => appStore.getState().setSettlement(on));

beforeEach(async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ tab: 'sheet', detailView: 'table', panel: undefined, assign: undefined, highlight: undefined, issueLevel: undefined });
  appStore.setState({ ready: true });
  act(() => appStore.getState().replaceDataset(data()));
  await settlement(false);
});
afterEach(async () => {
  cleanup();
  await settlement(false);
  vi.restoreAllMocks();
});

describe('급여 정산 기능 끔 (기본)', () => {
  it('계산기 탭이 없음. 계산기를 보던 중에 끄면 참여율 현황으로', async () => {
    render(<App />);
    expect(tabs()).toEqual(['참여율 현황', '신규 과제 검토', '상세 결과', '설정']);
    await settlement(true);
    fireEvent.click(screen.getByRole('button', { name: '계산기' }));
    await settlement(false);
    expect(screen.getByTestId('rate-sheet')).toBeTruthy();
    expect(screen.getByRole('button', { name: '참여율 현황' }).getAttribute('aria-current')).toBe('page');
  });

  it('상세 결과는 월별 히트맵과 검증 목록만, 급여 관련 항목은 목록에서 뺌', async () => {
    navStore.setState({ tab: 'detail' });
    render(<App />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['월별 히트맵', '검증 목록']);
    fireEvent.click(screen.getByRole('tab', { name: '검증 목록' }));
    const text = () => document.querySelector('main')!.textContent!;
    expect(text()).toContain('RATE_OVER');
    expect(text()).toContain('AFTER_RESIGN');
    expect(text()).not.toMatch(/NO_SALARY|CAP_NOT_SET|ANNOUNCE_DATE_MISSING|CASH_RATIO/);
    await settlement(true);
    expect(text()).toMatch(/NO_SALARY/);
    expect(text()).toMatch(/CAP_NOT_SET/);
  });

  it('같은 과제에 섞인 지급구분은 급여 정산을 꺼도 보이고, 검증 목록에서 확인 후 하나로 맞춤 (D78)', () => {
    const d = data();
    const later = assignment({ id: 'ax2', personId: 'a', projectId: 'x', start: '2026-10', end: '2026-12', rate: 70, fundSource: 'cashMinistry' });
    act(() => appStore.getState().replaceDataset({ ...d, assignments: [{ ...d.assignments[0]!, end: '2026-09' }, ...d.assignments.slice(1), later] }));
    navStore.setState({ tab: 'detail', detailView: 'issues' });
    render(<App />);
    const funds = () => appStore.getState().dataset.assignments.filter((a) => a.personId === 'a' && a.projectId === 'x').map((a) => a.fundSource);
    const press = () => fireEvent.click(screen.getByRole('button', { name: '하나로 맞추기' }));
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    press();
    expect(vi.mocked(window.confirm).mock.lastCall![0]).toContain('맞출 값: 현물 (가장 긴 기간 기준)');
    expect(funds()).toEqual(['inKind', 'cashMinistry']);
    press();
    expect(funds()).toEqual(['inKind', 'inKind']);
    expect(screen.queryByRole('button', { name: '하나로 맞추기' })).toBeNull();
  });

  it('신고한 회사의 현금-중앙행정기관 인정: 급여 정산을 켰을 때만 참고와 [일괄 변경], 확인해야 바뀜 (D79)', async () => {
    const d = data();
    act(() => appStore.getState().replaceDataset({ ...d, company: { size: 'sme', specialistRegistered: true }, assignments: d.assignments.map((a) => (a.id === 'ay' ? a : { ...a, fundSource: 'cashMinistry' as const })) }));
    navStore.setState({ tab: 'detail', detailView: 'issues' });
    render(<App />);
    expect(screen.queryByTestId('specialist-available')).toBeNull();
    expect(document.body.innerHTML).not.toContain('SPECIALIST_AVAILABLE');
    await settlement(true);
    const funds = () => appStore.getState().dataset.assignments.map((a) => a.fundSource);
    expect(screen.getByTestId('specialist-available').textContent).toContain('전문연구사업자 신고 상태 — 현금-전문연구사업자로 바꿀 수 있음 · 2건');
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: '일괄 변경' }));
    expect(vi.mocked(window.confirm).mock.lastCall![0]).toContain('가상A · 과제X');
    expect(funds()).toEqual(['cashMinistry', 'inKind', 'cashMinistry']);
    fireEvent.click(screen.getByRole('button', { name: '일괄 변경' }));
    expect(funds()).toEqual(['cashSpecialist', 'inKind', 'cashSpecialist']);
    expect(screen.queryByTestId('specialist-available')).toBeNull();
  });

  it('검증 항목을 누르면 참여율 현황으로, 배정이 원인이면 배정 창이 열림', () => {
    navStore.setState({ tab: 'detail', detailView: 'issues' });
    render(<App />);
    fireEvent.change(screen.getByLabelText('코드'), { target: { value: 'AFTER_RESIGN' } });
    fireEvent.click(screen.getByRole('button', { name: '배정 칸 →' }));
    expect(navStore.getState().tab).toBe('sheet');
    expect(screen.getByRole('dialog', { name: '가상B 배정' })).toBeTruthy();
  });

  it('과제 패널: 금액 항목이 보이지 않고, 저장해도 값은 그대로', async () => {
    navStore.setState({ panel: { kind: 'project', id: 'x' } });
    render(<App />);
    const before = appStore.getState().dataset.projects[0]!;
    const panel = () => screen.getByTestId('project-advanced').parentElement!.textContent!;
    expect(panel()).not.toMatch(/협약 인건비|협약 기준|연구수당|반올림|월 중|현금 최소 비율|단계 \(선택\)|사업명|신규채용 인정/);
    expect(panel()).toContain('3책5공');
    expect(screen.getByLabelText('1차년도 시작월')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('전문기관'), { target: { value: '가상기관' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.projects[0]).toEqual({ ...before, agency: '가상기관' });
    act(() => navStore.setState({ panel: { kind: 'project', id: 'x' } }));
    await settlement(true);
    expect(panel()).toMatch(/협약 기준/);
    expect((screen.getByLabelText('1차년도 협약 인건비 현금') as HTMLInputElement).value).toBe('1,000,000');
  });

  it('인력 상세: 연봉이 없으면 회색 참고, 급여 정산을 켜면 주의(주황, D103)', async () => {
    navStore.setState({ panel: { kind: 'person', id: 'a' } });
    render(<App />);
    expect(screen.getByText(/연봉 미입력\(참고\) · 추가 가능 인건비는/).className).toContain('slate');
    await settlement(true);
    expect(screen.getByText(/연봉 미입력 · 금액은 계산하지 않고/).className).toContain('orange');
  });

  it('껐다 켜도 데이터는 그대로', async () => {
    const before = JSON.stringify(appStore.getState().dataset);
    render(<App />);
    await settlement(true);
    await settlement(false);
    expect(JSON.stringify(appStore.getState().dataset)).toBe(before);
  });
});
