// @vitest-environment jsdom
/** 연봉 가리기 (수정 묶음 2, D60). 이름·금액은 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeReport } from '../../src/engine/report';
import { buildExcelSheets } from '../../src/io/excel';
import { appStore } from '../../src/store';
import { CalcPage } from '../../src/ui/cards/CalcPage';
import { navStore } from '../../src/ui/nav';
import { SettingsPage } from '../../src/ui/pages/SettingsPage';
import { PersonPanel } from '../../src/ui/panels/PersonPanel';
import { RateSheetPage } from '../../src/ui/sheet/RateSheetPage';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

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
        // 참여가 없으면 추가 가능 인건비(연봉 × 100%)가 연봉과 같은 숫자라 10%를 둠
        projects: [project({ id: 'x', name: '과제X', periods: [{ year: 1, start: '2020-01', end: '2039-12' }] })],
        assignments: ['a', 'b'].map((personId) => assignment({ id: personId, personId, projectId: 'x', start: '2020-01', end: '2039-12', rate: 10 })),
      }),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('참여율 현황 표', () => {
  it('처음에는 가림: 값이 화면 요소에 없고 낭독기에는 연봉 가림, 빈칸은 그대로', () => {
    render(<RateSheetPage />);
    expect(html()).not.toMatch(/48,000,000|37,000,000/);
    expect((screen.getByLabelText('가상A 연봉 가림') as HTMLInputElement).value).toBe('');
    expect(screen.getAllByText('●●●●●●')).toHaveLength(4); // 두 사람의 연봉 + 추가 가능 인건비 (D71)
    expect(screen.getAllByText('●●●●●●').every((e) => e.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(screen.getByText('연봉 가림')).toBeTruthy(); // 표시만 하는 칸 (항목별 입력)
    expect((screen.getByLabelText('가상C 연봉') as HTMLInputElement).placeholder).toBe('연봉 미입력');
    expect(screen.getByText(/가리기는 화면 표시용입니다\. 내보낸 파일에는 연봉이 들어 있습니다/)).toBeTruthy();
  });

  it('눈 버튼은 그 사람만, 다시 누르면 가림', () => {
    render(<RateSheetPage />);
    fireEvent.click(button('가상A 연봉 보기'));
    expect((screen.getByLabelText('가상A 연봉') as HTMLInputElement).value).toBe('48,000,000');
    expect(html()).not.toContain('37,000,000');
    fireEvent.click(button('가상A 연봉 가리기'));
    expect(html()).not.toContain('48,000,000');
  });

  it('쓰는 동안에는 보이고 벗어나면 가림. 가린 채로 두면 값은 바뀌지 않음', () => {
    render(<RateSheetPage />);
    const before = appStore.getState().dataset;
    const input = screen.getByLabelText('가상A 연봉 가림') as HTMLInputElement;
    fireEvent.focus(input);
    expect(input.value).toBe('48,000,000');
    fireEvent.blur(input);
    expect(input.value).toBe('');
    expect(appStore.getState().dataset).toBe(before);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '50000000' } });
    expect(input.value).toBe('50000000');
    fireEvent.blur(input);
    expect(input.value).toBe('');
    expect(appStore.getState().dataset.persons[0]!.salaryHistory[0]!.components.baseSalary).toBe(50_000_000);
  });

  it('연봉 모두 보기 / 가리기: 칸별 선택보다 나중 것이 우선, 화면을 다시 열면 칸별 보기는 풀림', () => {
    render(<RateSheetPage />);
    fireEvent.click(button('가상A 연봉 보기'));
    fireEvent.click(button('연봉 모두 보기'));
    expect(html()).toContain('37,000,000');
    fireEvent.click(button('가상A 연봉 가리기'));
    expect(html()).not.toContain('48,000,000');
    fireEvent.click(button('연봉 모두 가리기'));
    expect(html()).not.toMatch(/48,000,000|37,000,000/);
    fireEvent.click(button('가상A 연봉 보기'));
    cleanup();
    render(<RateSheetPage />);
    expect(html()).not.toContain('48,000,000');
  });

  it('보기 상태는 브라우저 저장소에 넣지 않음 (새로고침하면 가림)', () => {
    act(() => navStore.getState().setShowSecrets(true));
    expect(appStore.getState().settings).toEqual({ autoSave: true });
    expect(navStore.getInitialState().showSecrets).toBe(false);
  });
});

describe("설정 '인건비 금액도 가리기'", () => {
  const load = () => {
    const d = dataset({
      persons: [person({ id: 'a', name: '가상A', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(48_000_000) }] })],
      projects: [project({ id: 'x', name: '과제X', periods: [1, 2, 3].map((i) => ({ year: i, start: `${2025 + i}-01`, end: `${2025 + i}-12` })), laborCostAgreedByYear: { 1: { cash: 1_111_111, inKind: 2_222_222 }, 2: { cash: 1_111_111, inKind: 2_222_222 }, 3: { cash: 1_111_111, inKind: 2_222_222 } } })],
      assignments: [assignment({ personId: 'a', projectId: 'x', start: '2026-01', end: '2028-12', rate: 50 })],
    });
    act(() => appStore.getState().replaceDataset(d));
    return d;
  };
  const amounts = /24,000,000|72,000,000|4,800,000|1,111,111|2,222,222|3,333,333|48,000,000/;
  afterEach(() => act(() => void appStore.getState().setHideAmounts(false)));

  it('기본은 꺼짐: 금액은 보이고 연봉만 가림', () => {
    load();
    render(<CalcPage />);
    expect(screen.getByTestId('total').textContent).toBe('72,000,000원');
    fireEvent.click(button('가상A 펼치기'));
    expect(html()).not.toContain('48,000,000');
  });

  it('켜면 계산기 목록·과제별 표·합계를 가리고(마우스 설명 포함), 칸별·모두 보기로 볼 수 있음. 데이터는 그대로', async () => {
    const d = load();
    await act(() => appStore.getState().setHideAmounts(true));
    render(<CalcPage />);
    fireEvent.click(button('가상A 펼치기'));
    expect(html()).not.toMatch(amounts);
    expect(screen.getByTestId('person-total-a').textContent).toBe('금액 가림●●●●●●');
    // 눈 버튼은 줄을 접거나 과제를 고르지 않음
    fireEvent.click(button('가상A 인건비 보기'));
    fireEvent.click(button('과제X 계상액 보기'));
    expect(screen.getByTestId('person-total-a').textContent).toBe('24,000,000');
    expect(button('가상A 접기')).toBeTruthy();
    expect(screen.getByTestId('project-row-x').getAttribute('aria-selected')).toBe('false');
    fireEvent.click(button('연봉·금액 모두 보기'));
    expect(screen.getByTestId('total').textContent).toBe('72,000,000원');
    expect(html()).toContain('48,000,000');
    expect(appStore.getState().dataset).toBe(d);
  });

  it('설정 화면에서 켜고 끔, 안내 문구', async () => {
    render(<SettingsPage />);
    const box = screen.getByLabelText('인건비 금액도 가리기') as HTMLInputElement;
    expect(box.checked).toBe(false);
    await act(async () => void fireEvent.click(box));
    expect(appStore.getState().settings).toEqual({ autoSave: true, hideAmounts: true });
    expect(screen.getByText(/'인건비 금액도 가리기'는 급여 정산 화면에만 적용/)).toBeTruthy();
    expect(screen.getByText('가리기는 화면 표시용입니다. 내보낸 파일에는 연봉이 들어 있습니다(엑셀은 내보낼 때 뺄 수 있음)')).toBeTruthy();
    await act(async () => void fireEvent.click(box));
    expect(appStore.getState().settings).toEqual({ autoSave: true });
  });

  it('엑셀에는 가리기와 관계없이 실제 값', async () => {
    const d = load();
    await act(() => appStore.getState().setHideAmounts(true));
    const text = JSON.stringify(buildExcelSheets(d, computeReport(d), new Date(2027, 0, 5)));
    expect(text).toContain('24000000');
    expect(text).not.toContain('●');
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
