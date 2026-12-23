// @vitest-environment jsdom
/** 연봉 가리기 (수정 묶음 2, D60). 이름·금액은 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appStore } from '../../src/store';
import { navStore } from '../../src/ui/nav';
import { PeoplePage } from '../../src/ui/pages/PeoplePage';
import { PersonPanel } from '../../src/ui/panels/PersonPanel';
import { dataset, person, salary } from '../engine/fixtures';

const html = () => document.body.innerHTML;
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ panel: undefined, tab: 'calc', addPersonOpen: false, showSecrets: false });
  act(() =>
    appStore.getState().replaceDataset(
      dataset({
        persons: [
          person({ id: 'a', name: '가상A', salaryHistory: [{ effectiveFrom: '2026-01', components: salary(48_000_000) }] }),
          person({ id: 'b', name: '가상B', salaryHistory: [{ effectiveFrom: '2026-01', components: salary(36_000_000, { bonus: 1_000_000 }) }] }),
          person({ id: 'c', name: '가상C', salaryHistory: [] }),
        ],
      }),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('조직 인원 표', () => {
  it('처음에는 가림: 값이 화면 요소에 없고 낭독기에는 연봉 가림, 빈칸은 그대로', () => {
    render(<PeoplePage />);
    expect(html()).not.toMatch(/48,000,000|37,000,000/);
    expect((screen.getByLabelText('1행 연봉 가림') as HTMLInputElement).value).toBe('');
    expect(screen.getAllByText('●●●●●●')).toHaveLength(2);
    expect(screen.getAllByText('●●●●●●').every((e) => e.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(screen.getByText('연봉 가림')).toBeTruthy(); // 표시만 하는 칸 (항목별 입력)
    expect((screen.getByLabelText('3행 연봉') as HTMLInputElement).placeholder).toBe('미입력');
    expect(screen.getByText(/가리기는 화면 표시용입니다\. 내보낸 파일에는 연봉이 들어 있습니다/)).toBeTruthy();
  });

  it('눈 버튼은 그 칸만, 다시 누르면 가림', () => {
    render(<PeoplePage />);
    fireEvent.click(button('1행 연봉 보기'));
    expect((screen.getByLabelText('1행 연봉') as HTMLInputElement).value).toBe('48,000,000');
    expect(html()).not.toContain('37,000,000');
    fireEvent.click(button('1행 연봉 가리기'));
    expect(html()).not.toContain('48,000,000');
  });

  it('쓰는 동안에는 보이고 벗어나면 가림. 가린 채로 두면 값은 바뀌지 않음', () => {
    render(<PeoplePage />);
    const input = screen.getByLabelText('1행 연봉 가림') as HTMLInputElement;
    fireEvent.focus(input);
    expect(input.value).toBe('48,000,000');
    fireEvent.blur(input);
    expect(input.value).toBe('');
    expect(screen.getByTestId('people-count').textContent).toBe('3명');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '50000000' } });
    expect(input.value).toBe('50000000');
    fireEvent.blur(input);
    expect(input.value).toBe('');
    fireEvent.click(button('저장'));
    expect(appStore.getState().dataset.persons[0]!.salaryHistory[0]!.components.baseSalary).toBe(50_000_000);
  });

  it('연봉 모두 보기 / 가리기: 칸별 선택보다 나중 것이 우선, 화면을 다시 열면 칸별 보기는 풀림', () => {
    render(<PeoplePage />);
    fireEvent.click(button('1행 연봉 보기'));
    fireEvent.click(button('연봉 모두 보기'));
    expect(html()).toContain('37,000,000');
    fireEvent.click(button('1행 연봉 가리기'));
    expect(html()).not.toContain('48,000,000');
    fireEvent.click(button('연봉 모두 가리기'));
    expect(html()).not.toMatch(/48,000,000|37,000,000/);
    fireEvent.click(button('1행 연봉 보기'));
    cleanup();
    render(<PeoplePage />);
    expect(html()).not.toContain('48,000,000');
  });

  it('보기 상태는 브라우저 저장소에 넣지 않음 (새로고침하면 가림)', () => {
    act(() => navStore.getState().setShowSecrets(true));
    expect(appStore.getState().settings).toEqual({ autoSave: true });
    expect(navStore.getInitialState().showSecrets).toBe(false);
  });
});

describe('인력 상세', () => {
  it('급여 항목과 연간총액을 가리고, 고칠 때만 보임', () => {
    render(<PersonPanel personId="b" />);
    expect(html()).not.toMatch(/36,000,000|37,000,000|1,000,000/);
    const base = screen.getByLabelText('2026-01 기본급 (연봉 가림)') as HTMLInputElement;
    fireEvent.focus(base);
    expect(base.value).toBe('36,000,000');
    expect(html()).not.toContain('37,000,000');
    fireEvent.blur(base);
    fireEvent.click(button('2026-01 연간총액 보기'));
    expect(screen.getByText('37,000,000원')).toBeTruthy();
    expect(base.value).toBe('');
  });
});
