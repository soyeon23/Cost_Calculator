// @vitest-environment jsdom
/** 추가 과제 여력 화면 (fix-batch-2, D44): 화면 값 = 엔진 값, 저장·열기·삭제, 실제 데이터 불변 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeCapacity } from '../../src/engine/capacity';
import { appStore } from '../../src/store';
import { App } from '../../src/ui/App';
import { navStore } from '../../src/ui/nav';
import { CapacityPage } from '../../src/ui/pages/CapacityPage';
import { appendixData, appendixScenario } from '../engine/capacityFixture';

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const text = (id: string) => screen.getByTestId(id).textContent;

/** 부록 예시 입력 (한 달 · 원 월별 · 공고일 · 가상D 최대 20%) */
function fillAppendix() {
  type('가상 과제명', '2027 신규 가상 과제(검토)');
  type('과제 기간 시작', '2027-01-01');
  type('과제 기간 종료', '2027-06-30');
  type('목표 현금', '15000000');
  type('목표 현물', '12000000');
  type('공고일', '2026-12-01');
  type('월 중 계산 방식', 'full');
  type('금액 반올림', '1|month');
  type('가상D 최대 참여율', '20');
}

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  act(() => appStore.getState().replaceDataset(appendixData()));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('추가 과제 여력 화면', () => {
  it("4번째 탭 '추가 과제 여력'", () => {
    act(() => navStore.getState().setTab('calc'));
    render(<App />);
    const tabs = within(screen.getByRole('navigation', { name: '화면' })).getAllByRole('button').map((b) => b.textContent);
    expect(tabs).toEqual(['계산기', '상세 결과', '추가 과제 여력', '설정']);
    fireEvent.click(screen.getByRole('button', { name: '추가 과제 여력' }));
    expect(navStore.getState().tab).toBe('capacity');
  });

  it('기간을 넣기 전에는 안내만, 고정 안내 문구는 항상', () => {
    render(<CapacityPage />);
    expect(screen.getByText('과제 기간(시작일~종료일)을 입력하세요')).toBeTruthy();
    expect(screen.getByRole('note').textContent).toContain('이론상 상한입니다. 참여율은 실제 업무 비중으로 정해야 합니다(고시 제65조②)');
  });

  it('부록 예시: 화면 금액 = 엔진 값 (전체 21,720,000 · 현금 9,000,000 · 현물 12,720,000), 목표 대비, 월별 여력, 제외 인원', () => {
    render(<CapacityPage />);
    fillAppendix();
    const engine = computeCapacity(appendixData(), appendixScenario({ targetCash: 15_000_000, targetInKind: 12_000_000 }));
    expect(engine.total.total).toBe(21_720_000);
    expect(text('capacity-전체')).toBe('21,720,000원');
    expect(text('capacity-현금 가능')).toBe('9,000,000원');
    expect(text('capacity-현물')).toBe('12,720,000원');
    expect(text('target-현금')).toContain('부족 6,000,000원');
    expect(text('target-현물')).toContain('남음 720,000원');
    expect(text('capacity-monthly')).toBe('월별 여력1,520,0001,520,0001,520,0005,720,0005,720,0005,720,00021,720,000원');
    const rowB = within(screen.getByTestId('capacity-row-B')).getAllByRole('cell').map((c) => c.textContent);
    expect(rowB).toEqual(['가상B (선임연구원)', '2개', '20%', '20%', '20%', '50%', '50%', '50%', '8,400,000원', '현물']);
    expect(within(screen.getByTestId('capacity-row-C')).getAllByRole('cell')[2]!.textContent).toBe('[3책5공]');
    expect(within(screen.getByTestId('capacity-row-E')).getAllByRole('cell').at(-1)!.textContent).toBe('현금-신규채용');
    expect(screen.getByRole('list', { name: '제외 인원 목록' }).textContent).toBe('[입사 전] 1명: 가상E(3개월)[3책5공] 1명: 가상C(전 기간)[여유 0%] 1명: 가상A(전 기간)');
  });

  it('현금이 부족하면 신규 채용 선택지: 가정이 없으면 안내, 넣으면 1인당 21,000,000 → 필요 1명 + 가정 반영 줄', () => {
    render(<CapacityPage />);
    fillAppendix();
    expect(text('option-new-hire')).toContain('월급여·입사일을 넣으면 필요 인원을 계산');
    expect(screen.queryByTestId('option-raise')).toBeNull(); // 현물은 충족
    fireEvent.click(screen.getByLabelText('신규 채용 가정 넣기'));
    type('신규 채용 월급여', '3500000');
    type('신규 채용 입사일', '2027-01-01');
    expect(text('option-new-hire')).toContain('1인당 21,000,000원');
    expect(text('option-new-hire')).toContain('필요 인원 1명 (올림)');
    expect(text('capacity-assumed')).toContain('가정 반영(신규 채용 1명): 전체 42,720,000원');
    expect(text('capacity-전체')).toBe('21,720,000원'); // 본 결과는 지금 인력만
  });

  it('현물이 부족하면 연봉 인상·시작 시기 조정 선택지', () => {
    render(<CapacityPage />);
    fillAppendix();
    type('목표 현물', '20000000');
    type('연봉 인상률', '5');
    expect(text('option-raise')).toContain('5% 인상(가상 과제 시작일 기준 재직자) → 현물 +636,000원');
    expect(text('option-raise')).toContain('효과 없음(여유 0%·제외): 가상A, 가상C');
    expect(text('option-delay')).toContain('3개월 늦춤2027-04-01~2027-09-30전체 34,320,000원');
    expect(text('option-specialist')).toContain('12,720,000원');
  });

  it('저장 → 목록 → 다시 열기 → 삭제. 실제 과제·배정은 그대로', () => {
    const before = appStore.getState().dataset;
    render(<CapacityPage />);
    fireEvent.click(screen.getByRole('button', { name: '가상 과제 저장' }));
    expect(screen.getByRole('alert').textContent).toContain('가상 과제명을 입력하세요');
    fillAppendix();
    fireEvent.click(screen.getByRole('button', { name: '가상 과제 저장' }));
    const d = appStore.getState().dataset;
    expect(d.capacityScenarios).toHaveLength(1);
    expect(d.capacityScenarios![0]).toMatchObject({ name: '2027 신규 가상 과제(검토)', partialMonth: 'full', roundingOverride: { unit: 1, position: 'month' }, maxRates: { D: 20 } });
    expect([d.projects, d.assignments, d.persons]).toEqual([before.projects, before.assignments, before.persons]);
    expect(screen.getByRole('status').textContent).toContain('실제 과제·배정은 그대로');

    fireEvent.click(screen.getByRole('button', { name: '+ 새 가상 과제' }));
    expect((screen.getByLabelText('가상 과제명') as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: '2027 신규 가상 과제(검토) 열기' }));
    expect((screen.getByLabelText('가상 과제명') as HTMLInputElement).value).toBe('2027 신규 가상 과제(검토)');
    expect((screen.getByLabelText('가상D 최대 참여율') as HTMLInputElement).value).toBe('20');
    expect(text('capacity-전체')).toBe('21,720,000원');

    fireEvent.click(screen.getByRole('button', { name: '2027 신규 가상 과제(검토) 삭제' }));
    expect(appStore.getState().dataset.capacityScenarios).toBeUndefined();
  });

  it('추가 설정 이름표: 새 가상 과제는 월 중 계산·반올림 기본값, 바꾸면 그 값', () => {
    render(<CapacityPage />);
    const tags = () => screen.getByLabelText('기본값과 다른 설정').textContent;
    expect(tags()).toBe('월 중 계산: 일할반올림: 천 원 · 구간 행별');
    type('월 중 계산 방식', 'half');
    expect(screen.getByText('고시 기준이 아닌 기관 관행 — 전문기관 지침 확인')).toBeTruthy();
    type('연구책임자', 'B');
    expect(tags()).toBe('월 중 계산: 반월반올림: 천 원 · 구간 행별연구책임자: 가상B');
  });

  it('대상 인력: 체크를 끄면 결과에서 빠짐, 직급으로 고르기', () => {
    render(<CapacityPage />);
    fillAppendix();
    fireEvent.click(screen.getByLabelText('가상E 대상'));
    expect(screen.queryByTestId('capacity-row-E')).toBeNull();
    expect(text('capacity-현금 가능')).toBe('0원');
    fireEvent.click(screen.getByRole('button', { name: '· 직급 선임연구원만' }));
    expect(screen.getAllByTestId(/^capacity-row-/).map((r) => r.dataset.testid)).toEqual(['capacity-row-B', 'capacity-row-C']);
  });
});
