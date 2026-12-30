// @vitest-environment jsdom
/** 월별 히트맵: 앞으로 초과할 위험이 있는 사람을 먼저 (D106). 이름은 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { appStore } from '../../src/store';
import { heatLevel, outlook, type HeatMonth } from '../../src/ui/pages/heatmap';
import { HeatmapPage } from '../../src/ui/pages/HeatmapPage';
import { assignment, dataset, person, project } from '../engine/fixtures';

const YEARS = [
  { year: 1, start: '2026-01', end: '2026-12' },
  { year: 2, start: '2027-01', end: '2027-12' },
];
const asg = (personId: string, rate: number, over = {}) => assignment({ id: `${personId}-${rate}`, personId, projectId: 'x', start: '2026-01', end: '2027-12', rate, ...over });
const show = (ids: string[], assignments: Dataset['assignments'], over: Record<string, object> = {}) => {
  act(() =>
    appStore.getState().replaceDataset(
      dataset({ persons: ids.map((id) => person({ id, name: id, ...over[id] })), projects: [project({ id: 'x', periods: YEARS }), project({ id: 'y', periods: YEARS })], assignments }),
    ),
  );
  render(<HeatmapPage />);
};

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23) }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const rows = () => screen.queryAllByTestId(/^heat-/).map((r) => r.dataset.testid!.slice(5));
const cell = (id: string, month: string) => within(screen.getByTestId(`heat-${id}`)).getByLabelText(new RegExp(`^${id} ${month} `));
const peak = (id: string) => screen.getByTestId(`peak-${id}`).textContent;
const pick = (name: RegExp) => fireEvent.click(within(screen.getByRole('group', { name: '볼 사람' })).getByRole('button', { name }));
const period = (value: string) => fireEvent.change(screen.getByLabelText('기간'), { target: { value } });

/** 여유 40 · 보통 60 · 주의 80 · 위험 99 · 꽉 참 100 · 이미 초과 101 · 내년에 위험해짐 */
const mixed = () =>
  show(
    ['low', 'mid', 'high', 'over', 'risk', 'full', 'later', 'none'],
    [
      asg('low', 40), asg('mid', 60), asg('high', 80), asg('risk', 99), asg('full', 100),
      asg('over', 60), asg('over', 41, { projectId: 'y' }),
      asg('later', 10, { end: '2027-02' }), asg('later', 96, { start: '2027-03' }),
    ],
  );

describe('단계', () => {
  it('상한 대비 50·80·95%에서 나뉘고 100%까지 초과 위험, 초과는 검증 결과가 있을 때만. 상한이 낮으면 함께 낮아짐', () => {
    expect([0, 4999, 5000, 7999, 8000, 9499, 9500, 10000].map((x) => heatLevel(x, 10000, []))).toEqual(['low', 'low', 'mid', 'mid', 'high', 'high', 'risk', 'risk']);
    expect(heatLevel(10100, 10000, [{ code: 'RATE_OVER' }])).toBe('over');
    expect([heatLevel(8500, 9000, []), heatLevel(8600, 9000, [])]).toEqual(['high', 'risk']);
  });

  it('가장 빠듯한 때: 남은 참여율이 가장 적은 값이 처음 이어지는 기간. 초과한 달이 있어도 다른 달이 위험이면 위험', () => {
    const m = (month: string, totalBp: number, level: HeatMonth['level']): HeatMonth => ({ month, totalBp, limitBp: 10000, level });
    expect(outlook([])).toBeUndefined();
    expect(outlook([m('2026-12', 8000, 'high'), m('2027-01', 9900, 'risk'), m('2027-02', 9900, 'risk'), m('2027-04', 9900, 'risk')])).toEqual({ level: 'risk', peakBp: 9900, leftBp: 100, start: '2027-01', end: '2027-02' });
    expect(outlook([m('2027-01', 11000, 'over'), m('2027-02', 9600, 'risk')])).toMatchObject({ level: 'risk', leftBp: -1000, end: '2027-01' });
  });
});

describe('월별 히트맵', () => {
  it('초과 위험이 맨 위, 그다음 이미 초과 → 주의 → 여유. 남은 참여율과 시기를 함께 표시', () => {
    mixed();
    expect(rows()).toEqual(['full', 'risk', 'later', 'over', 'high', 'mid', 'low']);
    expect(['full', 'risk', 'later', 'over', 'low'].map(peak)).toEqual(['0% 남음2026-12~2027-12', '1% 남음2026-12~2027-12', '4% 남음2027-03~2027-12', '1% 초과2026-12~2027-12', '60% 남음2026-12~2027-12']);
  });

  it('위험할수록 진한 주황, 이미 초과는 진하게 칠하지 않고 빨간 글자', () => {
    mixed();
    const color = (id: string) => /bg-\S+/.exec(cell(id, '2026-12').className)![0];
    expect(['low', 'mid', 'high', 'risk', 'full', 'over'].map(color)).toEqual(['bg-sage-100', 'bg-orange-100', 'bg-orange-300', 'bg-orange-700', 'bg-orange-700', 'bg-red-50']);
    expect(cell('over', '2026-12').className).toContain('text-red-700');
    expect([cell('later', '2027-02').dataset.level, cell('later', '2027-03').dataset.level]).toEqual(['low', 'risk']);
  });

  it('숫자는 값이 바뀌는 달과 해가 바뀌는 달에만. 낭독 이름에는 달마다 있음', () => {
    mixed();
    const text = (m: string) => cell('later', m).textContent;
    expect(['2026-12', '2027-01', '2027-02', '2027-03', '2027-04'].map(text)).toEqual(['10', '10', '', '96', '']);
    expect(cell('later', '2027-04').getAttribute('aria-label')).toBe('later 2027-04 참여율 96%');
    period('');
    expect(['2026-01', '2026-02', '2026-11', '2026-12'].map(text)).toEqual(['10', '', '', '10']); // 이번 달은 늘 표시
  });

  it('기본은 이번 달부터. 지난 달은 흐리게, 지난 초과는 순서와 인원 수에 넣지 않음', () => {
    show(['past', 'risk'], [asg('past', 60), asg('past', 50, { projectId: 'y', end: '2026-06' }), asg('risk', 95)]);
    expect(within(screen.getByTestId('heat-risk')).queryByLabelText(/^risk 2026-11 /)).toBeNull();
    period('');
    expect([cell('past', '2026-06').dataset.level, cell('past', '2026-06').className.includes('opacity-60'), cell('past', '2026-12').className.includes('opacity-60')]).toEqual(['over', true, false]);
    expect(rows()).toEqual(['risk', 'past']);
    expect(peak('past')).toBe('40% 남음2026-12~2027-12');
    expect(screen.getByRole('button', { name: '이미 고칠 것 0명' })).toBeTruthy();
    period('2027');
    expect(screen.getAllByRole('columnheader')).toHaveLength(2 + 1 + 12);
  });

  it('앞으로의 달이 없으면 전체 기간', () => {
    vi.setSystemTime(new Date(2029, 0, 5));
    mixed();
    expect((screen.getByLabelText('기간') as HTMLSelectElement).value).toBe('');
    expect(rows()[0]).toBe('full');
  });

  it('초과 위험·이미 고칠 것으로 거르기, 배정 없는 사람은 전체에서만', () => {
    mixed();
    expect(within(screen.getByRole('group', { name: '볼 사람' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['전체 7명', '초과 위험 3명', '이미 고칠 것 1명']);
    fireEvent.click(screen.getByRole('button', { name: '배정 없는 1명 보기' }));
    expect([rows().at(-1), peak('none')]).toEqual(['none', '참여 없음']);
    pick(/초과 위험/);
    expect(rows()).toEqual(['full', 'risk', 'later']);
    pick(/이미 고칠 것/);
    expect(rows()).toEqual(['over']);
  });

  it('배정이 남은 퇴사 후 달은 빗금 + 숫자, 초과 위험이 아니라 고칠 것', () => {
    show(['left'], [asg('left', 99)], { left: { resignDate: '2026-11-30' } });
    const c = cell('left', '2026-12');
    expect([c.className.includes('hatch'), c.className.includes('bg-orange-700'), c.textContent, peak('left')]).toEqual([true, false, '99', '참여 없음']);
    expect(screen.getByRole('button', { name: '초과 위험 0명' })).toBeTruthy();
    pick(/이미 고칠 것/);
    expect(rows()).toEqual(['left']);
  });

  it('이번 달 열에 세로선, 이름 열 고정', () => {
    mixed();
    const now = screen.getByTitle('이번 달');
    expect([now.textContent, now.getAttribute('aria-current')]).toEqual(['12월', 'date']);
    for (const el of [now, cell('mid', '2026-12')]) expect(el.className).toContain('border-l-brand-700');
    expect(cell('mid', '2027-02').className).not.toContain('border-l-brand-700');
    expect(within(screen.getByTestId('heat-mid')).getByRole('rowheader').className).toContain('sticky left-0');
  });
});
