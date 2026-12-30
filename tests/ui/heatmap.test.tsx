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

const rows = () => screen.queryAllByTestId(/^heat-/).map((r) => r.dataset.testid!.slice(5));
const cell = (id: string, month: string) => within(screen.getByTestId(`heat-${id}`)).getByLabelText(new RegExp(`^${id} ${month} `));
const heads = () => screen.getAllByRole('columnheader').map((h) => h.textContent);

describe('월별 히트맵', () => {
  it('초과만 빨강, 나머지는 회색 한 가지의 농도(50% 미만 · 80% 미만 · 100% 미만 · 100%). 주황은 쓰지 않음 (D103)', () => {
    const of = (id: string) => cell(id, '2026-12');
    const color = (id: string) => /bg-\S+/.exec(of(id).className)![0];
    expect(['p79', 'p80', 'p100', 'p101'].map((id) => of(id).dataset.tone)).toEqual(['normal', 'warn', 'full', 'over']);
    expect(['p81next', 'p79', 'p80', 'p100', 'p101'].map(color)).toEqual(['bg-white', 'bg-slate-100', 'bg-slate-200', 'bg-slate-300', 'bg-red-600']);
    expect(screen.getByTestId('heatmap').innerHTML).not.toContain('orange');
  });

  it('배정이 남은 퇴사 후 달은 빗금 + 숫자, 확인 필요에 포함. 범례는 4가지', () => {
    const d = appStore.getState().dataset;
    act(() => appStore.getState().replaceDataset({ ...d, persons: d.persons.map((p) => (p.id === 'p79' ? { ...p, resignDate: '2026-10-31' } : p)) }));
    expect([cell('p79', '2026-10').className.includes('hatch'), cell('p79', '2026-11').className.includes('hatch'), cell('p79', '2026-11').textContent]).toEqual([false, true, '79.99']);
    fireEvent.click(screen.getByLabelText('확인 필요한 사람만'));
    expect(rows()).toEqual(['p79', 'p101']);
    expect(screen.getByRole('group', { name: '범례' }).textContent).toBe('칸 = 그 달 참여율 합계(%)0100%초과과제 수 초과퇴사 후 · 휴직 등 제외?');
  });

  it('배정 없는 사람은 숨기고, 누르면 펼침', () => {
    expect(rows()).toEqual(['p79', 'p80', 'p100', 'p101', 'p81next']);
    fireEvent.click(screen.getByRole('button', { name: '배정 없는 1명 보기' }));
    expect(rows().at(-1)).toBe('none');
    fireEvent.click(screen.getByRole('button', { name: '배정 없는 1명 숨기기' }));
    expect(rows()).not.toContain('none');
  });

  it("'확인 필요한 사람만'은 고른 연도 안에서 초과 등 고칠 것이 있는 사람. 100%까지 찬 사람은 정상 (D103)", () => {
    fireEvent.click(screen.getByLabelText('확인 필요한 사람만'));
    expect(rows()).toEqual(['p101']);
    fireEvent.change(screen.getByLabelText('연도'), { target: { value: '2026' } });
    expect(rows()).toEqual(['p101']);
    expect(heads()).toHaveLength(1 + 1 + 12);
    fireEvent.change(screen.getByLabelText('연도'), { target: { value: '2027' } });
    expect(rows()).toEqual([]);
    expect(screen.getByText('확인 필요한 사람 없음')).toBeTruthy();
  });

  it('이번 달 열에 세로선, 이름 열 고정', () => {
    const now = screen.getByTitle('이번 달');
    expect([now.textContent, now.getAttribute('aria-current')]).toEqual(['12월', 'date']);
    for (const el of [now, cell('p79', '2026-12')]) expect(el.className).toContain('border-l-brand-700');
    expect(cell('p79', '2026-11').className).not.toContain('border-l-brand-700');
    expect(within(screen.getByTestId('heat-p79')).getByRole('rowheader').className).toContain('sticky left-0');
  });
});
