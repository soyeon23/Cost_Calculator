// @vitest-environment jsdom
/** 과제 패널: 월 중 계산 방식 · 일 단위 연차 기간 (A3, D37) */
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appStore } from '../../src/store';
import { navStore } from '../../src/ui/nav';
import { NEW_PROJECT, ProjectPanel } from '../../src/ui/panels/ProjectPanel';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ highlight: undefined, panel: undefined, addPersonOpen: false, tab: 'calc' });
  appStore.getState().replaceDataset(dataset({ projects: [project({ id: 'old', name: '이전 과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] })] }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('월 중 계산 방식', () => {
  it('이전 과제(값 없음)는 한 달로 표시, 건드리지 않고 저장하면 값 없음 그대로', () => {
    render(<ProjectPanel projectId="old" />);
    expect((screen.getByLabelText('월 중 계산 방식') as HTMLSelectElement).value).toBe('full');
    expect(screen.queryByTestId('project-tags')).toBeNull(); // 이전 과제: 이름표 없음
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.projects[0]).not.toHaveProperty('partialMonth');
  });

  it('새 과제 기본값은 일할, 반월을 고르면 기관 관행 안내, 연차 기간에 날짜 입력', () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    expect((screen.getByLabelText('월 중 계산 방식') as HTMLSelectElement).value).toBe('daily');
    // 새 과제의 기본 이름표 (D38)
    expect([...screen.getByTestId('project-tags').querySelectorAll('span span')].map((e) => e.textContent)).toEqual(['월 중 계산: 일할', '반올림: 천 원 · 구간 행별']);
    // 새 과제 반올림 기본값: 천 원 · 구간 행별 (D38)
    expect((screen.getByRole('checkbox', { name: /^프리셋 그대로/ }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText('반올림 단위') as HTMLSelectElement).value).toBe('1000');
    expect((screen.getByLabelText('반올림 위치') as HTMLSelectElement).value).toBe('row');
    expect(screen.getByText("계획서·협약 표는 '천 원 · 구간 행별', 월 집행액은 '원 · 월별'")).toBeTruthy();
    fireEvent.change(screen.getByLabelText('월 중 계산 방식'), { target: { value: 'half' } });
    expect(screen.getByTestId('partial-note').textContent).toContain('고시 기준이 아닌 기관 관행 — 전문기관 지침 확인');
    fireEvent.change(screen.getAllByRole('textbox').find((e) => e.getAttribute('aria-label') === null)!, { target: { value: '가상 새 과제' } });
    fireEvent.change(screen.getByLabelText('1차년도 시작월'), { target: { value: '2026-07-16' } });
    fireEvent.change(screen.getByLabelText('1차년도 종료월'), { target: { value: '2026-12-31' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const saved = appStore.getState().dataset.projects.find((p) => p.name === '가상 새 과제')!;
    expect(saved).toMatchObject({ partialMonth: 'half', roundingOverride: { unit: 1000, position: 'row' }, periods: [{ year: 1, start: '2026-07-16', end: '2026-12-31' }] });
  });
});

describe('금액 반올림 (D38)', () => {
  it('기본은 프리셋 그대로(값 없음), 해제하면 천 원 · 구간 행별, 단위·위치를 바꿔 저장', () => {
    render(<ProjectPanel projectId="old" />);
    const keep = screen.getByRole('checkbox', { name: /^프리셋 그대로/ }) as HTMLInputElement;
    expect(keep.checked).toBe(true);
    fireEvent.click(keep);
    expect((screen.getByLabelText('반올림 위치') as HTMLSelectElement).value).toBe('row');
    fireEvent.change(screen.getByLabelText('반올림 단위'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('반올림 위치'), { target: { value: 'month' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.projects[0]!.roundingOverride).toEqual({ unit: 1, position: 'month' });
  });
});

describe('계상 표기 방식 (D39)', () => {
  it('기본은 구간별 분리(값 없음), 최종 참여율 + 1차년도 끝자리 조정을 저장', () => {
    const d = appStore.getState().dataset;
    appStore.getState().replaceDataset({
      ...d,
      persons: [person({ id: 'B', name: '가상B' })],
      assignments: [assignment({ id: 'b1', personId: 'B', projectId: 'old', start: '2026-01', end: '2026-12', rate: 40 })],
    });
    render(<ProjectPanel projectId="old" />);
    expect((screen.getByLabelText('계상 표기 방식') as HTMLSelectElement).value).toBe('segment');
    fireEvent.change(screen.getByLabelText('계상 표기 방식'), { target: { value: 'finalRate' } });
    fireEvent.change(screen.getByLabelText('1차년도 목표 금액'), { target: { value: '26,500,000' } });
    expect((screen.getByLabelText('1차년도 조정 인원') as HTMLSelectElement).value).toBe('B');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.projects[0]).toMatchObject({ costMethod: 'finalRate', finalRateAdjust: { 1: { target: 26_500_000, personId: 'B' } } });
  });
});

describe('연차별 계상액 · 연구수당 한도 (B3)', () => {
  it('모든 연차의 값, 연구수당 한도 = 연차 인건비 × 20%', () => {
    appStore.getState().replaceDataset(
      dataset({
        persons: [person({ id: 'B', name: '가상B', salaryByYear: { 2026: salary(48_000_000), 2027: salary(48_000_000) } })],
        projects: [project({ id: 'old', name: '이전 과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }, { year: 2, start: '2027-01', end: '2027-06' }] })],
        assignments: [assignment({ id: 'b1', personId: 'B', projectId: 'old', start: '2026-01', end: '2027-06', rate: 50 })],
      }),
    );
    render(<ProjectPanel projectId="old" />);
    expect(screen.getByTestId('allowance-1').textContent).toBe('4,800,000');
    expect(screen.getByTestId('allowance-2').textContent).toBe('2,400,000');
  });
});
