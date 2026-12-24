// @vitest-environment jsdom
/** 상세 결과 › 협약 비교 (B4, D43): 별지 제3호서식 A4 인쇄용 보기 · 당초·변경 비교표 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Assignment, Dataset, Project } from '../../src/domain/types';
import { createAgreementSnapshot } from '../../src/engine/agreement';
import { computeReport } from '../../src/engine/report';
import { appStore } from '../../src/store';
import { navStore } from '../../src/ui/nav';
import { DetailPage } from '../../src/ui/pages/DetailPage';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const pj = (extra: Partial<Project> = {}) =>
  project({
    id: 'pj',
    code: 'RS-1',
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
const base = (): Dataset =>
  dataset({
    persons: [
      person({ id: 'A', name: '가상A', salaryByYear: { 2026: salary(60_000_000) } }),
      person({ id: 'B', name: '가상B', salaryByYear: { 2026: salary(48_000_000) } }),
      person({ id: 'C', name: '가상C', salaryByYear: { 2026: salary(53_000_000) } }),
    ],
    projects: [pj()],
    assignments: [a('a1', 'A', '2026-07-16', '2026-12-31', 30), a('b1', 'B', '2026-07-16', '2026-12-31', 40), a('c1', 'C', '2026-08-01', '2026-12-31', 35)],
  });
const withSnapshot = (): Dataset => {
  const d = base();
  const snap = createAgreementSnapshot(d, computeReport(d), 'pj', { id: 'ag1', label: '최초 협약', savedAt: '2026-07-01T09:00' });
  return {
    ...d,
    projects: [{ ...d.projects[0]!, agreements: [snap] }],
    assignments: [a('a1', 'A', '2026-07-16', '2026-09-30', 30), a('a2', 'A', '2026-10-01', '2026-12-31', 50), ...d.assignments.filter((x) => x.id !== 'a1')],
  };
};
const show = (d: Dataset) => {
  act(() => appStore.getState().replaceDataset(d));
  act(() => void appStore.getState().setSettlement(true)); // 급여 정산 기능을 켰을 때의 화면 (D70)
  navStore.setState({ tab: 'detail', detailView: 'table' });
  render(<DetailPage />);
  fireEvent.click(screen.getByRole('tab', { name: '협약 비교' }));
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('협약 비교 보기', () => {
  it('별지 제3호서식: 원래계획 24,779 / 변경 후 27,779, 인쇄 버튼은 브라우저 인쇄', () => {
    show(withSnapshot());
    const form = screen.getByTestId('form3');
    expect(form.className).toContain('print-area');
    const total = within(form).getByTestId('form3-row-0');
    expect([...total.querySelectorAll('td')].map((x) => x.textContent)).toEqual(['24,779', '27,779', '0', '0', '0', '0', '24,779', '27,779']);
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: '인쇄 · PDF 저장' }));
    expect(print).toHaveBeenCalledOnce();
    // 비교표의 연봉은 가림, 서식에는 연봉이 없어 가리지 않음 (D60)
    expect(within(screen.getByTestId('comparison-1')).getAllByText('연봉 가림').length).toBeGreaterThan(0);
    expect(form.textContent).not.toContain('●');
    expect(screen.getByTestId('comparison-before-1').textContent).toBe('24,779');
    expect(screen.getByTestId('comparison-after-1').textContent).toBe('27,779');
    expect(within(screen.getByTestId('comparison-1')).getByText('10.1~12.31 (3개월)')).toBeTruthy();
  });

  it('협약 기준 없음: 원래계획 빈칸 + 안내, 비교표 대신 안내', () => {
    show(base());
    expect(screen.getByText('협약 기준 미저장 · 원래계획 빈칸')).toBeTruthy();
    const total = within(screen.getByTestId('form3')).getByTestId('form3-row-0');
    expect([...total.querySelectorAll('td')].map((x) => x.textContent)).toEqual(['', '24,779', '', '0', '', '0', '', '24,779']);
    expect(screen.getByTestId('comparison-none')).toBeTruthy();
  });

  it('회사명이 비어 있으면 "설정에서 회사명을 입력하세요" (인쇄 영역 밖), 있으면 없음', () => {
    show(base());
    const note = screen.getByTestId('company-name-missing');
    expect(note.textContent).toContain('설정에서 회사명을 입력하세요');
    expect(screen.getByTestId('form3').contains(note)).toBe(false);
    cleanup();
    show({ ...base(), company: { size: 'sme', specialistRegistered: false, name: '가상 주식회사' } });
    expect(screen.queryByTestId('company-name-missing')).toBeNull();
    expect(within(screen.getByTestId('form3')).getAllByText('가상 주식회사')).toHaveLength(1); // 기관명 (책임자 배정이 없어 소속은 빈칸)
  });

  it('현금·협약 기준이 있는 과제가 없으면 안내', () => {
    const d = base();
    show({ ...d, assignments: d.assignments.map((x) => ({ ...x, fundSource: 'inKind' as const })) });
    expect(screen.getByText(/현금 계상 인건비나 협약 기준이 있는 과제가 없음/)).toBeTruthy();
  });
});
