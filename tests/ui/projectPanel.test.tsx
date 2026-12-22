// @vitest-environment jsdom
/** 과제 패널: 월 중 계산 방식 · 일 단위 연차 기간 (A3, D37) */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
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
    fireEvent.change(screen.getByLabelText('협약 시작'), { target: { value: '2026-07-16' } });
    fireEvent.change(screen.getByLabelText('협약 종료'), { target: { value: '2026-12-31' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const saved = appStore.getState().dataset.projects.find((p) => p.name === '가상 새 과제')!;
    expect(saved).toMatchObject({ partialMonth: 'half', roundingOverride: { unit: 1000, position: 'row' }, periods: [{ year: 1, start: '2026-07-16', end: '2026-12' }] });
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

describe('과제 추가: 필수 항목 먼저, 협약 기간 자동 분할, 추가 설정 접힘 (C11)', () => {
  it('시작은 빈칸·연차 없음 → 협약 기간을 넣으면 12개월 단위 연차, 연차를 고쳐 저장', () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    expect((screen.getByLabelText('협약 시작') as HTMLInputElement).value).toBe('');
    expect(screen.queryByLabelText('1차년도 시작월')).toBeNull();
    expect(screen.getByText('협약 기간을 넣으면 연차가 만들어져요')).toBeTruthy();
    // 추가 설정은 접혀 있고, 새 과제의 계산 방식 이름표가 제목에 보임
    const adv = screen.getByTestId('project-advanced') as HTMLDetailsElement;
    expect(adv.open).toBe(false);
    expect(adv.querySelector('summary')!.textContent).toContain('기본값과 다른 항목 2개');
    expect(adv.querySelector('summary')!.textContent).toContain('반올림: 천 원 · 구간 행별');
    fireEvent.change(screen.getAllByRole('textbox').find((e) => e.getAttribute('aria-label') === null)!, { target: { value: '가상 다년 과제' } });
    fireEvent.change(screen.getByLabelText('협약 시작'), { target: { value: '2026-04' } });
    fireEvent.change(screen.getByLabelText('협약 종료'), { target: { value: '2028-12' } });
    expect([1, 2, 3].map((y) => [(screen.getByLabelText(`${y}차년도 시작월`) as HTMLInputElement).value, (screen.getByLabelText(`${y}차년도 종료월`) as HTMLInputElement).value])).toEqual([
      ['2026-04', '2027-03'],
      ['2027-04', '2028-03'],
      ['2028-04', '2028-12'],
    ]);
    fireEvent.change(screen.getByLabelText('2차년도 인건비 한도'), { target: { value: '50,000,000' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const saved = appStore.getState().dataset.projects.find((p) => p.name === '가상 다년 과제')!;
    expect(saved.periods).toHaveLength(3);
    expect(saved.laborCostCapByYear).toEqual({ 2: 50_000_000 });
  });

  it('협약 기간 없이 추가하면 오류', () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    fireEvent.change(screen.getAllByRole('textbox').find((e) => e.getAttribute('aria-label') === null)!, { target: { value: '가상' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    expect(screen.getByText(/협약 기간: 입력 필요/)).toBeTruthy();
  });
});

describe('사업명·단계 (D41, 별지 제3호서식용)', () => {
  const twoYears = () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    fireEvent.change(screen.getAllByRole('textbox').find((e) => e.getAttribute('aria-label') === null)!, { target: { value: '가상 단계 과제' } });
    fireEvent.change(screen.getByLabelText('협약 시작'), { target: { value: '2026-04' } });
    fireEvent.change(screen.getByLabelText('협약 종료'), { target: { value: '2028-03' } });
  };

  it('사업명과 단계를 저장, 제목 이름표에 표시', () => {
    twoYears();
    fireEvent.change(screen.getByLabelText('사업명'), { target: { value: '가상 기술개발사업' } });
    fireEvent.click(screen.getByRole('button', { name: '+ 단계' }));
    expect((screen.getByLabelText('1번째 단계 이름') as HTMLInputElement).value).toBe('1단계');
    fireEvent.change(screen.getByLabelText('1번째 단계 끝 연차'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: '+ 단계' }));
    expect((screen.getByLabelText('2번째 단계 시작 연차') as HTMLSelectElement).value).toBe('2');
    expect(screen.getByTestId('project-advanced').querySelector('summary')!.textContent).toContain('단계: 2개');
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const saved = appStore.getState().dataset.projects.find((p) => p.name === '가상 단계 과제')!;
    expect(saved.businessName).toBe('가상 기술개발사업');
    expect(saved.stages).toEqual([
      { name: '1단계', fromYear: 1, toYear: 1 },
      { name: '2단계', fromYear: 2, toYear: 2 },
    ]);
  });

  it('단계 연차가 겹치거나 없는 연차면 오류', () => {
    twoYears();
    fireEvent.click(screen.getByRole('button', { name: '+ 단계' }));
    fireEvent.click(screen.getByRole('button', { name: '+ 단계' }));
    fireEvent.change(screen.getByLabelText('2번째 단계 시작 연차'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    expect(screen.getByText(/단계의 연차 범위가 겹칩니다/)).toBeTruthy();
    // 연차를 줄이면 단계의 연차가 사라짐
    fireEvent.change(screen.getByLabelText('2번째 단계 시작 연차'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '마지막 연차 삭제' }));
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    expect(screen.getByText("단계 '2단계': 2차년도가 없음")).toBeTruthy();
  });

  it('패널이 열린 뒤 저장된 협약 기준은 패널 저장으로 지워지지 않음', () => {
    const pj = project({ id: 'pj', name: '가상', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] });
    appStore.getState().replaceDataset(dataset({ projects: [pj] }));
    render(<ProjectPanel projectId="pj" />);
    const snap = { id: 'ag1', savedAt: '2026-12-22T10:00', label: '최초 협약', periods: pj.periods, cells: [], rows: [] };
    act(() => appStore.getState().upsertProject({ ...pj, agreements: [snap] }));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.projects[0]!.agreements).toEqual([snap]);
  });
});
