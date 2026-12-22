// @vitest-environment jsdom
/** 인력 패널: 휴직 유형별 입력 (A2, D36) */
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeReport } from '../../src/engine/report';
import { appStore } from '../../src/store';
import { navStore } from '../../src/ui/nav';
import { PersonPanel } from '../../src/ui/panels/PersonPanel';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ highlight: undefined, panel: undefined, addPersonOpen: false, tab: 'calc' });
  appStore.getState().replaceDataset(
    dataset({
      persons: [person({ id: 'p', name: '가상휴가', salaryByYear: { 2026: salary(36_000_000) }, leaves: [{ start: '2026-04', end: '2026-06', type: '병가' }] })],
      projects: [project({ id: 'pj', announceDate: '2025-12-01', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e12 } })],
      assignments: [assignment({ personId: 'p', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 50 })],
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('휴직 유형별 입력', () => {
  it('병가 → 사내 규정 확인, 출산전후휴가로 바꾸면 월 지급액 칸 + 미입력 안내, 입력 후 저장하면 계상', () => {
    render(<PersonPanel personId="p" />);
    expect(screen.getByTestId('leave-note').textContent).toBe('계상 제외 · 사내 규정 확인');
    fireEvent.change(screen.getByLabelText('휴직 유형'), { target: { value: '출산전후휴가' } });
    expect(screen.getByTestId('leave-note').textContent).toContain('월 지급액 미입력: 계상 제외');
    fireEvent.change(screen.getByLabelText('출산전후휴가 월 지급액'), { target: { value: '1,200,000' } });
    expect(screen.getByTestId('leave-note').textContent).toContain('회사가 지급할 의무가 있는 금액');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    const d = appStore.getState().dataset;
    expect(d.persons[0]!.leaves).toEqual([{ start: '2026-04', end: '2026-06', type: '출산전후휴가', monthlyPay: 1_200_000 }]);
    // 9개월 × 150만 + 3개월 × 60만
    expect(computeReport(d).total.total).toBe(15_300_000);
  });

  it('육아휴직 안내: 간접비 계상 가능(제69조⑤), 다른 유형으로 바꾸면 월 지급액은 빠짐', () => {
    render(<PersonPanel personId="p" />);
    fireEvent.change(screen.getByLabelText('휴직 유형'), { target: { value: '출산전후휴가' } });
    fireEvent.change(screen.getByLabelText('출산전후휴가 월 지급액'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('휴직 유형'), { target: { value: '육아휴직' } });
    expect(screen.queryByLabelText('출산전후휴가 월 지급액')).toBeNull();
    expect(screen.getByTestId('leave-note').textContent).toContain('간접비로 계상 가능(제69조⑤)');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.persons[0]!.leaves).toEqual([{ start: '2026-04', end: '2026-06', type: '육아휴직' }]);
  });
});

describe('급여 입력 안내 (C13)', () => {
  it("'상여' 칸에 연구수당·연구개발능률성과급 제외 안내", () => {
    appStore.getState().replaceDataset(dataset({ persons: [person({ id: 'p1', name: '가상', salaryByYear: { 2026: salary(40_000_000) } })] }));
    render(<PersonPanel personId="p1" />);
    expect(screen.getAllByTestId('bonus-note')[0]!.textContent).toBe('연구수당·연구개발능률성과급은 넣지 마세요 (고시 제65조③)');
  });
});
