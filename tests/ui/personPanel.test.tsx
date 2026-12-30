// @vitest-environment jsdom
/** 인력 패널: 휴직 유형별 입력 (A2, D36) */
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeReport } from '../../src/engine/report';
import { appStore } from '../../src/store';
import { navStore } from '../../src/ui/nav';
import { PersonPanel } from '../../src/ui/panels/PersonPanel';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ highlight: undefined, panel: undefined, addPersonOpen: false, tab: 'calc', showSecrets: false });
  void appStore.getState().setSettlement(true); // 급여 정산 기능을 켰을 때의 화면 (D70)
  appStore.getState().replaceDataset(
    dataset({
      persons: [person({ id: 'p', name: '가상휴가', salaryByYear: { 2026: salary(36_000_000) }, leaves: [{ start: '2026-04', end: '2026-06', type: '병가' }] })],
      projects: [project({ id: 'pj', announceDate: '2025-12-01', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e12 } })],
      assignments: [assignment({ personId: 'p', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 50 })],
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('휴직 유형별 입력', () => {
  it('병가 → 사내 규정 확인, 출산전후휴가로 바꾸면 월 지급액 칸 + 미입력 안내, 입력 후 저장하면 계상', () => {
    render(<PersonPanel personId="p" />);
    expect(screen.getByTestId('leave-note').textContent).toBe('계상 제외 · 사내 규정 확인');
    fireEvent.change(screen.getByLabelText('휴직 유형'), { target: { value: '출산전후휴가' } });
    expect(screen.getByTestId('leave-note').textContent).toContain('월 지급액 미입력: 계상 제외');
    fireEvent.change(screen.getByLabelText('출산전후휴가 월 지급액'), { target: { value: '1,200,000' } });
    expect(screen.getByTestId('leave-note').textContent).toContain('회사가 지급할 의무가 있는 금액');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    const d = appStore.getState().dataset;
    expect(d.persons[0]!.leaves).toEqual([{ start: '2026-04', end: '2026-06', type: '출산전후휴가', monthlyPay: 1_200_000 }]);
    // 9개월 × 150만 + 3개월 × 60만
    expect(computeReport(d).total.total).toBe(15_300_000);
  });

  it('육아휴직 안내: 간접비 계상 가능(제69조⑤), 다른 유형으로 바꾸면 월 지급액은 빠짐', () => {
    render(<PersonPanel personId="p" />);
    fireEvent.change(screen.getByLabelText('휴직 유형'), { target: { value: '출산전후휴가' } });
    fireEvent.change(screen.getByLabelText('출산전후휴가 월 지급액'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('휴직 유형'), { target: { value: '육아휴직' } });
    expect(screen.queryByLabelText('출산전후휴가 월 지급액')).toBeNull();
    expect(screen.getByTestId('leave-note').textContent).toContain('간접비로 계상 가능(제69조⑤)');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.persons[0]!.leaves).toEqual([{ start: '2026-04', end: '2026-06', type: '육아휴직' }]);
  });
});

it("'연구 인력' 체크: 기본 켬, 끄고 저장하면 끔, 다시 켜면 값이 없어짐 (D102)", () => {
  const toggle = () => {
    render(<PersonPanel personId="p" />);
    const box = screen.getByLabelText(/^연구 인력/) as HTMLInputElement;
    const was = box.checked;
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    cleanup();
    return [was, appStore.getState().dataset.persons[0]!.researcher];
  };
  expect([toggle(), toggle()]).toEqual([[true, false], [false, undefined]]);
});

describe('날짜 입력 형식 (fix-batch-3)', () => {
  const fill = (label: string, value: string) => {
    const el = screen.getByLabelText(label);
    fireEvent.change(el, { target: { value } });
    fireEvent.blur(el);
    return (el as HTMLInputElement).value;
  };
  it('입사·퇴사일은 날짜로, 휴직·급여 시작월은 날짜를 써도 연월로', () => {
    render(<PersonPanel personId="p" />);
    expect(fill('입사일', '2020.3.2')).toBe('2020-03-02');
    expect(fill('퇴사일', '2026/12/15')).toBe('2026-12-15');
    expect(fill('휴직 시작월', '20260516')).toBe('2026-05');
    expect(fill('휴직 종료월', '202606')).toBe('2026-06');
    expect(fill('적용 시작월', '202601')).toBe('2026-01');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.persons[0]).toMatchObject({ hireDate: '2020-03-02', resignDate: '2026-12-15', leaves: [{ start: '2026-05', end: '2026-06' }] });
  });
  it('없는 날짜는 안내하고 저장하지 않음', () => {
    const before = appStore.getState().dataset;
    render(<PersonPanel personId="p" />);
    expect(fill('퇴사일', '20270229')).toBe('20270229');
    expect(screen.getByText('날짜 형식을 확인하세요(예: 2025-04-01)')).toBeTruthy();
    expect(fill('휴직 시작월', '2026-13')).toBe('2026-13');
    expect(screen.getByText('날짜 형식을 확인하세요(예: 2025-04)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(screen.getByText('퇴사일: 날짜 형식을 확인하세요(예: 2025-04-01)')).toBeTruthy();
    expect(appStore.getState().dataset).toBe(before);
  });
});

describe('4대보험·퇴직급여충당금 (D51)', () => {
  const load = (h: Parameters<typeof person>[0]['salaryHistory']) =>
    appStore.getState().replaceDataset(dataset({ persons: [person({ id: 'p1', name: '가상', salaryHistory: h })] }));
  const record = () => appStore.getState().dataset.persons[0]!.salaryHistory[0]!;

  it("새 인력: '추가 설정'에 접혀 있고 빈칸", () => {
    load([{ effectiveFrom: '2000-01', components: salary(48_000_000), openStart: true }]);
    render(<PersonPanel personId="p1" />);
    fireEvent.click(screen.getByRole('button', { name: '연봉 모두 보기' }));
    const extra = screen.getByTestId('salary-extra-0') as HTMLDetailsElement;
    expect(extra.open).toBe(false);
    expect(extra.querySelector('summary')!.textContent).toBe('추가 설정 · 4대보험·퇴직급여충당금 (비어 있음)');
    expect((screen.getByLabelText('2000-01 4대보험 기관부담분') as HTMLInputElement).value).toBe('');
    expect(screen.getByText('처음부터 적용')).toBeTruthy();
    expect(screen.queryByTestId('estimate-notice')).toBeNull();
  });

  it('이전 추정값: 안내하고 펼쳐 둠. 기본급을 고쳐도 다시 추정하지 않음', () => {
    load([{ effectiveFrom: '2026-01', components: salary(40_000_000, { insuranceEmployer: 4_200_000, severanceReserve: 3_333_333 }), estimated: ['insuranceEmployer', 'severanceReserve'] }]);
    render(<PersonPanel personId="p1" />);
    expect(screen.getByTestId('estimate-notice').textContent).toContain('4대보험·퇴직급여충당금 추정값이 들어 있음');
    expect((screen.getByTestId('salary-extra-0') as HTMLDetailsElement).open).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '연봉 모두 보기' }));
    fireEvent.change(screen.getByLabelText('2026-01 기본급'), { target: { value: '60,000,000' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(record()).toEqual({
      effectiveFrom: '2026-01',
      components: salary(60_000_000, { insuranceEmployer: 4_200_000, severanceReserve: 3_333_333 }),
      estimated: ['insuranceEmployer', 'severanceReserve'],
    });
  });
});

describe('연봉 미입력 (D52)', () => {
  it("급여 이력이 없어도 저장, 금액을 넣지 않은 새 이력은 저장하지 않음, 넣으면 '처음부터 적용'", () => {
    appStore.getState().replaceDataset(dataset({ persons: [person({ id: 'p1', name: '가상', salaryHistory: [] })] }));
    const history = () => appStore.getState().dataset.persons[0]!.salaryHistory;
    render(<PersonPanel personId="p1" />);
    fireEvent.click(screen.getByRole('button', { name: '연봉 모두 보기' }));
    // 배정이 없으면 계산할 금액이 없으므로 빨간색이 아니라 회색 참고 (D61)
    expect(screen.getByText('연봉 미입력(참고) · 과제 배정이 없어 계산할 금액이 없음').className).toContain('text-slate-500');
    fireEvent.click(screen.getByRole('button', { name: '+ 연봉 입력' }));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(history()).toEqual([]);
    cleanup();
    render(<PersonPanel personId="p1" />);
    fireEvent.click(screen.getByRole('button', { name: '+ 연봉 입력' }));
    fireEvent.change(screen.getByLabelText(/기본급$/), { target: { value: '36,000,000' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(history()).toMatchObject([{ openStart: true, components: { baseSalary: 36_000_000, insuranceEmployer: 0 } }]);
  });
});

describe('급여 입력 안내 (C13)', () => {
  it("'상여' 칸에 연구수당·연구개발능률성과급 제외 안내", () => {
    appStore.getState().replaceDataset(dataset({ persons: [person({ id: 'p1', name: '가상', salaryByYear: { 2026: salary(40_000_000) } })] }));
    render(<PersonPanel personId="p1" />);
    expect(screen.getAllByTestId('bonus-note')[0]!.textContent).toBe('연구수당·연구개발능률성과급은 넣지 마세요 (고시 제65조③)');
  });
});
