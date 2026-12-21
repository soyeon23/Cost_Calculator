// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { createSampleDataset } from '../../src/sample/sampleData';
import { appStore } from '../../src/store';
import { CalculatorPage } from '../../src/ui/calculator/CalculatorPage';
import { fmtNum } from '../../src/ui/util';
import { dataset, person, project, salary } from '../engine/fixtures';

const load = (d: Dataset) => appStore.getState().replaceDataset(d);
const current = () => appStore.getState().dataset;

/** 합계 칸(합계/현금/현물 3줄)에서 숫자 읽기 */
function summaryOf(el: HTMLElement) {
  const read = (f: string) => el.querySelector(`[data-field="${f}"]`)!.textContent;
  return { total: read('total'), cash: read('cash'), inKind: read('inKind') };
}
const fmtSummary = (s: { total: number; cash: number; inKind: number }) => ({
  total: fmtNum(s.total),
  cash: fmtNum(s.cash),
  inKind: fmtNum(s.inKind),
});

/** 화면의 모든 합계가 지금 데이터의 엔진 값과 같은지 */
function expectTotalsMatchEngine() {
  const d = current();
  const r = computeReport(d);
  expect(summaryOf(screen.getByTestId('grand-total'))).toEqual(fmtSummary(r.total));
  for (const p of r.projects) {
    expect(summaryOf(screen.getByTestId(`project-total-${p.projectId}`))).toEqual(fmtSummary(p.total));
  }
  for (const p of d.persons) {
    const total = r.persons.find((x) => x.personId === p.id)?.total.total ?? 0;
    expect(screen.getByTestId(`person-total-${p.id}`).textContent).toBe(fmtNum(total));
    const bps = r.personMonths.filter((m) => m.personId === p.id).map((m) => m.totalBp);
    expect(screen.getByTestId(`max-rate-${p.id}`).textContent).toBe(bps.length ? `${Math.max(...bps) / 100}%` : '-');
  }
  return r;
}

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('계산기 화면 합계 = 엔진 값', () => {
  it('예시 데이터: 과제별·인력별·전체 합계, 최대 월 참여율', () => {
    load(createSampleDataset());
    render(<CalculatorPage />);
    const r = expectTotalsMatchEngine();
    expect(r.isComplete).toBe(false);
    expect(screen.getAllByText('미완성').length).toBeGreaterThanOrEqual(2); // 과제 합계 줄 + 총계
  });

  it('오류가 없으면 미완성 표시 없음', () => {
    load(
      dataset({
        persons: [person({ id: 'p1', name: '가', salaryByYear: { 2026: salary(36_000_000) } })],
        projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e9 } })],
        assignments: [{ id: 'a', personId: 'p1', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 50 }],
      }),
    );
    render(<CalculatorPage />);
    const r = expectTotalsMatchEngine();
    expect(r.isComplete).toBe(true);
    expect(r.total.total).toBe(18_000_000);
    expect(screen.queryByText('미완성')).toBeNull();
  });

  it('빈칸에 참여율 입력 → 기본값 배정 생성, 합계가 바로 엔진 값으로 갱신', () => {
    load(
      dataset({
        persons: [person({ id: 'p1', name: '가', salaryByYear: { 2026: salary(36_000_000) } })],
        projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] })],
      }),
    );
    render(<CalculatorPage />);
    expect(summaryOf(screen.getByTestId('grand-total')).total).toBe('0');
    fireEvent.change(screen.getByLabelText('가 과제 참여율'), { target: { value: '25' } });
    expect(current().assignments).toMatchObject([{ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12', role: 'member', rate: 25 }]);
    expect(current().assignments[0]!.fundType).toBeUndefined();
    const r = expectTotalsMatchEngine();
    expect(r.total.total).toBe(9_000_000);
  });

  it('잘못된 참여율은 반영하지 않음', () => {
    load(
      dataset({
        persons: [person({ id: 'p1', name: '가', salaryByYear: { 2026: salary(36_000_000) } })],
        projects: [project({ id: 'pj', name: '과제' })],
      }),
    );
    render(<CalculatorPage />);
    const input = screen.getByLabelText('가 과제 참여율');
    fireEvent.change(input, { target: { value: '150' } });
    expect(current().assignments).toEqual([]);
    fireEvent.blur(input);
    expect((input as HTMLInputElement).value).toBe('');
  });
});

describe('칸 지우기', () => {
  const base = () =>
    dataset({
      persons: [person({ id: 'p1', name: '가', salaryByYear: { 2026: salary(36_000_000) } })],
      projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] })],
    });

  it('기본값 칸은 확인 없이 삭제', () => {
    load({ ...base(), assignments: [{ id: 'a', personId: 'p1', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 30 }] });
    render(<CalculatorPage />);
    const input = screen.getByLabelText('가 과제 참여율');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(current().assignments).toEqual([]);
  });

  it('기본값이 아닌 칸(•)은 확인창, 취소하면 유지', () => {
    load({ ...base(), assignments: [{ id: 'a', personId: 'p1', projectId: 'pj', role: 'PI', start: '2026-03', end: '2026-12', rate: 30 }] });
    render(<CalculatorPage />);
    expect(screen.getByLabelText('기본값 아님')).toBeTruthy();
    vi.mocked(window.confirm).mockReturnValue(false);
    const input = screen.getByLabelText('가 과제 참여율');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(current().assignments).toHaveLength(1);
    expect((input as HTMLInputElement).value).toBe('30');

    vi.mocked(window.confirm).mockReturnValue(true);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(current().assignments).toEqual([]);
  });
});

describe('인력 행', () => {
  it('기본급은 기본 마스킹, 누르면 표시', () => {
    load(createSampleDataset());
    render(<CalculatorPage />);
    const kim = current().persons.find((p) => p.name === '김가상')!;
    const row = screen.getByTestId(`row-${kim.id}`);
    expect(within(row).queryByLabelText('김가상 기본급(연)')).toBeNull();
    fireEvent.click(within(row).getByLabelText('김가상 기본급 표시'));
    const input = within(row).getByLabelText('김가상 기본급(연)') as HTMLInputElement;
    const latest = [...kim.salaryHistory].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)).at(-1)!;
    expect(input.value).toBe(fmtNum(latest.components.baseSalary));
    expect(input.title).toContain('연간총액');
    expect(input.title).toContain(latest.effectiveFrom);
  });

  it('빠른 추가: 이름+기본급 → 추정 표시, 참고(ESTIMATED_INPUT) 1건', () => {
    load(dataset({ projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-04', end: '2027-03' }] })] }));
    render(<CalculatorPage />);
    fireEvent.change(screen.getByLabelText('새 인력 이름'), { target: { value: '홍가상' } });
    fireEvent.change(screen.getByLabelText('새 인력 기본급(연)'), { target: { value: '48,000,000' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const p = current().persons[0]!;
    expect(p).toMatchObject({ name: '홍가상', hireDate: '2026-04-01', hireDateEstimated: true });
    expect(p.salaryHistory[0]!.components).toMatchObject({ baseSalary: 48_000_000, insuranceEmployer: 5_040_000, severanceReserve: 4_000_000 });
    expect(within(screen.getByTestId(`row-${p.id}`)).getByText('추정')).toBeTruthy();
    expect(computeReport(current()).issues.filter((i) => i.code === 'ESTIMATED_INPUT')).toHaveLength(1);
  });
});
