// @vitest-environment jsdom
/** 목표 금액 역산 도우미 창 (B2, D42) */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assignment, Project } from '../../src/domain/types';
import { appStore } from '../../src/store';
import { navStore } from '../../src/ui/nav';
import { GoalSeekDialog } from '../../src/ui/panels/GoalSeekDialog';
import { ProjectPanel } from '../../src/ui/panels/ProjectPanel';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const pj = (extra: Partial<Project> = {}) =>
  project({
    id: 'pj',
    name: '가상 과제',
    partialMonth: 'half',
    announceDate: '2026-03-02',
    roundingOverride: { unit: 1000, position: 'row' },
    periods: [{ year: 1, start: '2026-07-16', end: '2026-12-31' }],
    laborCostCapByYear: { 1: 1e12 },
    ...extra,
  });
const a = (id: string, personId: string, start: string, end: string, rate: number): Assignment =>
  assignment({ id, personId, projectId: 'pj', start, end, rate, fundSource: 'cashNewHire' });
const load = (extra: Partial<Project> = {}) =>
  act(() =>
    appStore.getState().replaceDataset(
      dataset({
        persons: [
          person({ id: 'A', name: '가상A', salaryByYear: { 2026: salary(60_000_000) } }),
          person({ id: 'B', name: '가상B', salaryByYear: { 2026: salary(48_000_000) } }),
          person({ id: 'C', name: '가상C', salaryByYear: { 2026: salary(53_000_000) } }),
        ],
        projects: [pj(extra)],
        assignments: [a('a1', 'A', '2026-07-16', '2026-12-31', 30), a('b1', 'B', '2026-07-16', '2026-12-31', 40), a('c1', 'C', '2026-08-01', '2026-12-31', 35)],
      }),
    ),
  );
const open = () => {
  render(
    <>
      <ProjectPanel projectId="pj" />
      <GoalSeekDialog />
    </>,
  );
  fireEvent.click(screen.getByRole('button', { name: '1차년도 목표 금액 맞추기' }));
  const dlg = screen.getByRole('dialog', { name: '목표 금액 맞추기' });
  fireEvent.change(within(dlg).getByLabelText('적용 시작일'), { target: { value: '2026-10-01' } });
  return dlg;
};
const setTarget = (dlg: HTMLElement, v: string) => fireEvent.change(within(dlg).getByLabelText('목표 금액'), { target: { value: v } });
const proposed = (dlg: HTMLElement, id: string) => within(dlg).getByTestId(`seek-row-${id}`).querySelectorAll('td')[6]!.textContent;

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ goalSeek: undefined, panel: undefined });
  void appStore.getState().setSettlement(true); // 급여 정산 기능을 켰을 때의 화면 (D70)
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('목표 금액 맞추기 창', () => {
  it('부록 예시 1: 가상A 지정, 목표 27,779,000 → 50.00%, 적용하면 10/1에서 나눔', () => {
    load();
    const dlg = open();
    expect(within(dlg).getByTestId('same-step-note').textContent).toBe('지정 인원의 참여율을 같은 폭(%p)으로 올립니다');
    expect(within(dlg).getByText('참여율은 실제 업무 비중으로 정하세요(고시 제65조②: 기관과 참여연구자가 협의하여 산출)')).toBeTruthy();
    expect((within(dlg).getByLabelText('목표 금액') as HTMLInputElement).value).toBe('24,779,000'); // 기본 = 지금 금액
    setTarget(dlg, '27,779,000');
    expect(within(dlg).getByRole('alert').textContent).toBe('지정한 사람이 없음');
    fireEvent.click(within(dlg).getByLabelText('가상A 지정'));
    expect(proposed(dlg, 'A')).toBe('50.00%');
    expect(within(dlg).getByTestId('seek-summary').textContent).toBe('목표 27,779,000원 · 제안 합계 27,779,000원 · 잔액 0원');
    expect(within(dlg).getByTestId('adjust-note').textContent).toContain('조정 인원: 가상A (기본값: 여유가 가장 큰 사람)');
    // 적용 전에는 저장 안 됨
    expect(appStore.getState().dataset.assignments).toHaveLength(3);
    fireEvent.click(within(dlg).getByRole('button', { name: '적용' }));
    expect(vi.mocked(window.confirm).mock.calls[0]![0]).toContain('참여율 1명 변경 · 배정 1건 나눔');
    const A = appStore.getState().dataset.assignments.filter((x) => x.personId === 'A').map((x) => [x.start, x.end, x.rate]);
    expect(A).toEqual([
      ['2026-07-16', '2026-09-30', 30],
      ['2026-10-01', '2026-12-31', 50],
    ]);
    expect(screen.queryByRole('dialog', { name: '목표 금액 맞추기' })).toBeNull();
  });

  it('조정 인원을 바꾸면 다른 사람이 끝자리를 맞춤', () => {
    load();
    const dlg = open();
    setTarget(dlg, '28,000,000');
    fireEvent.click(within(dlg).getByLabelText('가상A 지정'));
    fireEvent.click(within(dlg).getByLabelText('가상B 지정'));
    // 같은 폭 +11.93%p → 27,999,000. 기본 조정 인원 가상A는 +0.01%면 28,001,000(초과)이라 그대로, 잔액 1,000
    expect([proposed(dlg, 'A'), proposed(dlg, 'B')]).toEqual(['41.93%', '51.93%']);
    expect(within(dlg).getByTestId('seek-summary').textContent).toContain('잔액 1,000원');
    fireEvent.click(within(dlg).getByLabelText('가상B 조정 인원'));
    expect(within(dlg).getByTestId('adjust-note').textContent).toContain('조정 인원: 가상B (직접 지정)');
    // 가상B +0.01% → 28,000,000 (잔액 0)
    expect([proposed(dlg, 'A'), proposed(dlg, 'B')]).toEqual(['41.93%', '51.94%']);
    expect(within(dlg).getByTestId('seek-summary').textContent).toContain('잔액 0원');
    // 지정하지 않은 사람은 조정 인원으로 고를 수 없음
    expect((within(dlg).getByLabelText('가상C 조정 인원') as HTMLInputElement).disabled).toBe(true);
  });

  it('확인창에서 취소하면 그대로', () => {
    load();
    const dlg = open();
    setTarget(dlg, '27,779,000');
    fireEvent.click(within(dlg).getByLabelText('가상A 지정'));
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(within(dlg).getByRole('button', { name: '적용' }));
    expect(appStore.getState().dataset.assignments).toHaveLength(3);
  });

  it('끝자리 조정 안내에서 열면 목표 금액이 채워지고, 적용하면 그 연차 끝자리 조정 해제', () => {
    load({ costMethod: 'finalRate', finalRateAdjust: { 1: { target: 26_500_000, personId: 'B' } } });
    render(
      <>
        <ProjectPanel projectId="pj" />
        <GoalSeekDialog />
      </>,
    );
    expect(screen.getByTestId('goal-seek-link').textContent).toContain('목표 금액 역산 도우미로 구간 참여율을 맞출 수 있음');
    fireEvent.click(screen.getByRole('button', { name: '1차년도 도우미 열기' }));
    const dlg = screen.getByRole('dialog', { name: '목표 금액 맞추기' });
    expect((within(dlg).getByLabelText('목표 금액') as HTMLInputElement).value).toBe('26,500,000');
    expect(within(dlg).getByText(/끝자리 조정\(목표 26,500,000원\)은 적용할 때 해제됩니다/)).toBeTruthy();
    fireEvent.change(within(dlg).getByLabelText('적용 시작일'), { target: { value: '2026-10-01' } });
    fireEvent.click(within(dlg).getByLabelText('가상A 지정'));
    fireEvent.click(within(dlg).getByRole('button', { name: '적용' }));
    expect(vi.mocked(window.confirm).mock.calls[0]![0]).toContain('1차년도 끝자리 조정을 해제합니다');
    expect(appStore.getState().dataset.projects[0]).not.toHaveProperty('finalRateAdjust');
  });
});
