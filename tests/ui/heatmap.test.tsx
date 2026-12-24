// @vitest-environment jsdom
/** 월별 히트맵: 상태 색, 필터, 이번 달 (D83). 이름은 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appStore } from '../../src/store';
import { HeatmapPage } from '../../src/ui/pages/HeatmapPage';
import { assignment, dataset, person, project } from '../engine/fixtures';

const YEARS = [
  { year: 1, start: '2026-01', end: '2026-12' },
  { year: 2, start: '2027-01', end: '2027-12' },
];
const IDS = ['p79', 'p80', 'p100', 'p101', 'p81next', 'none'];
const asg = (personId: string, rate: number, over = {}) => assignment({ id: `${personId}-${rate}`, personId, projectId: 'x', start: '2026-01', end: '2026-12', rate, ...over });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23) });
  act(() =>
    appStore.getState().replaceDataset(
      dataset({
        persons: IDS.map((id) => person({ id, name: id })),
        projects: [project({ id: 'x', periods: YEARS }), project({ id: 'y', periods: YEARS })],
        assignments: [asg('p79', 79.99), asg('p80', 80), asg('p100', 100), asg('p101', 60), asg('p101', 41, { projectId: 'y' }), asg('p81next', 10), asg('p81next', 81, { start: '2027-01', end: '2027-12' })],
      }),
    ),
  );
  render(<HeatmapPage />);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const rows = () => screen.getAllByTestId(/^heat-/).map((r) => r.dataset.testid!.slice(5));
const cell = (id: string, month: string) => within(screen.getByTestId(`heat-${id}`)).getByLabelText(new RegExp(`^${id} ${month} `));
const heads = () => screen.getAllByRole('columnheader').map((h) => h.textContent);

describe('월별 히트맵', () => {
  it('80% 미만은 칠하지 않고, 80~99% 주황, 정확히 100% 진한 회색, 빨강은 초과에만', () => {
    const of = (id: string) => cell(id, '2026-12');
    expect(['p79', 'p80', 'p100', 'p101'].map((id) => of(id).dataset.tone)).toEqual(['normal', 'warn', 'full', 'over']);
    expect(of('p79').className).toContain('bg-white');
    expect(of('p80').className).toContain('bg-orange');
    expect(['p79', 'p80', 'p100'].some((id) => /red|brand-(?!700)/.test(of(id).className))).toBe(false);
    expect(of('p101').className).toContain('bg-red');
  });

  it('배정 없는 사람은 숨기고, 누르면 펼침', () => {
    expect(rows()).toEqual(['p79', 'p80', 'p100', 'p101', 'p81next']);
    fireEvent.click(screen.getByRole('button', { name: '배정 없는 1명 보기' }));
    expect(rows().at(-1)).toBe('none');
    fireEvent.click(screen.getByRole('button', { name: '배정 없는 1명 숨기기' }));
    expect(rows()).not.toContain('none');
  });

  it("'확인 필요한 사람만'은 고른 연도 안에서 80% 이상·초과인 사람", () => {
    fireEvent.click(screen.getByLabelText('확인 필요한 사람만'));
    expect(rows()).toEqual(['p80', 'p100', 'p101', 'p81next']);
    fireEvent.change(screen.getByLabelText('연도'), { target: { value: '2026' } });
    expect(rows()).toEqual(['p80', 'p100', 'p101']);
    expect(heads()).toHaveLength(1 + 1 + 12);
    fireEvent.change(screen.getByLabelText('연도'), { target: { value: '2027' } });
    expect(rows()).toEqual(['p81next']);
  });

  it('이번 달 열에 세로선, 이름 열 고정', () => {
    const now = screen.getByTitle('이번 달');
    expect([now.textContent, now.getAttribute('aria-current')]).toEqual(['12월', 'date']);
    for (const el of [now, cell('p79', '2026-12')]) expect(el.className).toContain('border-l-brand-700');
    expect(cell('p79', '2026-11').className).not.toContain('border-l-brand-700');
    expect(within(screen.getByTestId('heat-p79')).getByRole('rowheader').className).toContain('sticky left-0');
  });
});
