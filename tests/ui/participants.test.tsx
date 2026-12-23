// @vitest-environment jsdom
/** 과제 패널 › 참여 인원: 인원 불러오기, 연차별 참여율 칸, 연봉·재원·역할 (수정 묶음 A2·A3, D54) */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { appStore } from '../../src/store';
import { navStore } from '../../src/ui/nav';
import { NEW_PROJECT, ProjectPanel } from '../../src/ui/panels/ProjectPanel';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const periods = [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-12' },
];
const open = (d: Partial<Dataset>, id = 'x') => {
  act(() => appStore.getState().replaceDataset(dataset(d)));
  render(<ProjectPanel projectId={id} />);
};
const people = () => [
  person({ id: 'a', name: '가상A', position: '책임', hireDate: '2020-01-01', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(48_000_000), openStart: true }] }),
  { id: 'b', name: '가상B', position: '선임', salaryHistory: [], leaves: [] },
  person({ id: 'c', name: '퇴사자', hireDate: '2020-01-01', resignDate: '2024-12-31' }),
];
const blurWith = (label: string, value: string) => {
  const el = screen.getByLabelText(label);
  fireEvent.change(el, { target: { value } });
  fireEvent.blur(el);
};
const note = (id: string, year: number) => screen.getByTestId(`participant-note-${id}-${year}`).textContent;
const asg = () => appStore.getState().dataset.assignments;

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ panel: undefined, tab: 'calc' });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('참여 인원', () => {
  it('불러오기 → 연차별 참여율: 48,000,000 × 51% → 2027년 24,480,000, 1·2차는 미정', () => {
    open({ persons: people(), projects: [project({ id: 'x', periods })] });
    fireEvent.click(screen.getByRole('button', { name: '인원 불러오기' }));
    expect((screen.getByLabelText('퇴사자') as HTMLInputElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('조직 인원 찾기'), { target: { value: '선임' } });
    expect(screen.queryByLabelText('가상A')).toBeNull();
    fireEvent.change(screen.getByLabelText('조직 인원 찾기'), { target: { value: '' } });
    fireEvent.click(screen.getByLabelText('보이는 2명 모두 선택'));
    fireEvent.click(screen.getByRole('button', { name: '2명 추가' }));
    expect(asg()).toHaveLength(6);
    expect(asg().every((a) => a.rate === null)).toBe(true);

    blurWith('가상A 3차 참여율', '51');
    expect([1, 2, 3].map((y) => note('a', y))).toEqual(['미정', '미정', '24,480,000']);
    const r = computeReport(appStore.getState().dataset);
    expect(r.total.total).toBe(24_480_000);

    // 연봉 미입력인 사람은 금액 대신 표시, 연봉을 넣으면 바로 계산
    blurWith('가상B 1차 참여율', '0');
    blurWith('가상B 3차 참여율', '10');
    expect([1, 2, 3].map((y) => note('b', y))).toEqual(['불참', '미정', '연봉 미입력']);
    expect(within(screen.getByTestId('participant-b')).getByText('입사일 확인 필요')).toBeTruthy();
    blurWith('가상B 연봉', '36000000');
    expect(note('b', 3)).toBe('3,600,000');
    // 칸을 벗어나면 다시 가림, 눈 버튼으로 그 칸만 보기 (D60)
    expect((screen.getByLabelText('가상B 연봉 가림') as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: '가상B 연봉 보기' }));
    expect((screen.getByLabelText('가상B 연봉') as HTMLInputElement).value).toBe('36,000,000');
    expect(screen.getByLabelText('가상A 연봉 가림')).toBeTruthy();
  });

  it('비우면 미정, 잘못된 값은 저장하지 않음', () => {
    open({ persons: people(), projects: [project({ id: 'x', periods: [periods[2]!] })], assignments: [{ ...assignment({ personId: 'a', projectId: 'x', start: '2027-01', end: '2027-12', rate: 30 }), autoYear: 1 }].map((a) => ({ ...a, autoYear: 3 })) });
    blurWith('가상A 3차 참여율', '101');
    expect(asg()[0]!.rate).toBe(30);
    blurWith('가상A 3차 참여율', '');
    expect(asg()[0]!.rate).toBeNull();
    expect(note('a', 3)).toBe('미정');
  });

  it('연차 안에서 바뀌는 참여율은 글자로 보이고 누르면 배정 창', () => {
    open({
      persons: people(),
      projects: [project({ id: 'x', periods: [periods[2]!] })],
      assignments: [
        assignment({ id: '1', personId: 'a', projectId: 'x', start: '2027-01', end: '2027-06', rate: 30 }),
        assignment({ id: '2', personId: 'a', projectId: 'x', start: '2027-07', end: '2027-12', rate: 50 }),
      ],
    });
    const cell = screen.getByLabelText('가상A 3차 참여율');
    expect(cell.textContent).toBe('30% → 50%');
    fireEvent.click(cell);
    expect(navStore.getState().assign).toEqual({ personId: 'a', projectId: 'x' });
    act(() => navStore.getState().openAssign(undefined));
  });

  it('재원·역할은 그 사람의 모든 연차에, 빼기는 배정만 지우고 인력은 남김', () => {
    open({
      persons: people(),
      projects: [project({ id: 'x', periods }), project({ id: 'y', periods })],
      assignments: ['x', 'x', 'y'].map((projectId, i) => assignment({ id: `${i}`, personId: 'a', projectId, start: `${2025 + i}-05`, end: `${2025 + i}-12`, rate: 10 })),
    });
    fireEvent.change(screen.getByLabelText('가상A 재원'), { target: { value: 'cashNewHire' } });
    fireEvent.change(screen.getByLabelText('가상A 역할'), { target: { value: 'PI' } });
    expect(asg().map((a) => `${a.fundSource}/${a.role}`)).toEqual(['cashNewHire/PI', 'cashNewHire/PI', 'inKind/member']);
    fireEvent.click(screen.getByLabelText('가상A 빼기'));
    expect(asg().map((a) => a.id)).toEqual(['2']);
    expect(appStore.getState().dataset.persons).toHaveLength(3);
  });

  it('새 과제를 추가하면 패널이 그 과제로 이어지고, 조직 인원이 없으면 등록으로 안내', () => {
    open({}, NEW_PROJECT);
    fireEvent.change(document.querySelector('[role=dialog] input')!, { target: { value: '새 과제' } });
    for (const [label, v] of [['협약 시작', '20250401'], ['협약 종료', '20271231']] as const) {
      const el = screen.getByLabelText(label);
      fireEvent.focus(el);
      fireEvent.change(el, { target: { value: v } });
      fireEvent.blur(el);
    }
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const id = appStore.getState().dataset.projects[0]!.id;
    expect(navStore.getState().panel).toEqual({ kind: 'project', id });
    cleanup();
    render(<ProjectPanel projectId={id} />);
    fireEvent.click(screen.getByRole('button', { name: '인원 불러오기' }));
    fireEvent.click(screen.getByRole('button', { name: '조직 인원 등록 ›' }));
    expect(navStore.getState()).toMatchObject({ tab: 'sheet', panel: undefined });
  });
});
