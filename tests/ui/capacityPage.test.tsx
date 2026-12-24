// @vitest-environment jsdom
/** 추가 과제 여력 화면 (fix-batch-2, D44): 화면 값 = 엔진 값, 저장·열기·삭제, 실제 데이터 불변 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeCapacity } from '../../src/engine/capacity';
import { computeReport } from '../../src/engine/report';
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
  void appStore.getState().setSettlement(true); // 급여 정산 기능을 켰을 때의 화면 (D70)
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('추가 과제 여력 화면', () => {
  it("탭 순서: '참여율 현황'이 첫 번째이자 처음 여는 화면, '신규 과제 검토'가 다음", () => {
    expect(navStore.getInitialState().tab).toBe('sheet');
    act(() => navStore.getState().setTab('calc'));
    render(<App />);
    const tabs = within(screen.getByRole('navigation', { name: '화면' })).getAllByRole('button').map((b) => b.textContent);
    expect(tabs).toEqual(['참여율 현황', '신규 과제 검토', '계산기', '상세 결과', '설정']);
    fireEvent.click(screen.getByRole('button', { name: '신규 과제 검토' }));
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
    expect(text('capacity-decided-only')).toBe('미정 없는 인원만 합계 21,720,000원 · 참여율 미정 인원 없음');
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

  it('필요 인상률 (A7): 충분하면 없음, 부족하면 인상률·연봉·기존 과제 영향, 대상을 빼면 다시 계산. 실제 데이터는 그대로', () => {
    const d = appendixData();
    d.projects.find((p) => p.id === 'PB2')!.laborCostAgreedByYear = { 1: { inKind: 48_000_000 } }; // 지금 계상액과 같음
    d.persons.push({ ...d.persons[0]!, id: 'N', name: '무연봉', salaryHistory: [] });
    act(() => appStore.getState().replaceDataset(d));
    render(<CapacityPage />);
    fillAppendix();
    type('목표 현금', '9000000');
    expect(screen.queryByLabelText('필요 인상률')).toBeNull();
    type('목표 현물', '15000000');
    // 현물 12,720,000 → 15,000,000: 2,280,000 ÷ 12,720,000 = 17.9245…%
    expect(text('raise-inKind')).toContain('현물 부족 2,280,000원 → 필요 인상률 17.93%');
    // 연봉과 인상액은 기본으로 가림 (D60)
    expect(screen.getByTestId('raise-person-B').innerHTML).not.toMatch(/48,000,000|56,606,400|8,606,400/);
    expect(text('raise-person-B')).toContain('●●●●●● → ●●●●●●');
    fireEvent.click(screen.getByRole('button', { name: '연봉 모두 보기' }));
    expect(text('raise-person-B')).toContain('48,000,000 → 56,606,400+8,606,400');
    expect(text('raise-no-effect')).toBe('인상해도 추가 가능 금액 없음: 가상A, 가상C');
    expect(text('raise-excluded')).toBe('계산에서 뺀 인원: 연봉 미입력 1명');
    expect(text('raise-existing')).toContain('협약 인건비 초과(현물)');
    fireEvent.click(screen.getByLabelText('가상D 인상 대상'));
    expect(text('raise-inKind')).toContain('필요 인상률 27.15%'); // 2,280,000 ÷ 8,400,000 = 27.142…%
    expect(text('raise-person-D')).toBe('가상D---');
    fireEvent.click(screen.getByLabelText('가상B 인상 대상'));
    expect(text('raise-inKind')).toContain('연봉 인상으로 메울 수 없음');
    expect(appStore.getState().dataset.persons).toEqual(d.persons);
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

  it('이 결과로 과제 만들기: 미리보기(기본 0%) → 채우기 → 확인창 → 반영, 반영 뒤 검증에 참여율 초과 없음', () => {
    const before = appStore.getState().dataset;
    render(<CapacityPage />);
    fillAppendix();
    fireEvent.click(screen.getByRole('button', { name: '이 결과로 과제 만들기' }));
    const rows = () => within(screen.getByRole('table', { name: '만들 배정 미리보기' })).getAllByRole('row').slice(1).map((r) => r.textContent);
    // 기본: 아무도 고르지 않음 (F6)
    expect(text('picked-count')).toBe('선택 0명 / 전체 5명');
    expect(rows()).toEqual(['배정 없음 (과제만 만듦)']);
    // 버튼: 사용 가능 참여율이 있는 사람(가상B·D·E)만 고름, 참여율 0%
    fireEvent.click(screen.getByRole('button', { name: '여유 있는 사람 모두 선택' }));
    expect(text('picked-count')).toBe('선택 3명 / 전체 5명');
    expect(rows()).toEqual(['가상B2027-01-01~2027-06-300%참여연구원현물', '가상D2027-01-01~2027-06-300%참여연구원현물', '가상E2027-04~2027-06-300%참여연구원현금-신규채용']);
    expect(appStore.getState().dataset).toBe(before); // 미리보기는 저장 안 함
    fireEvent.click(screen.getByRole('button', { name: '사용 가능 참여율로 채우기' }));
    expect(rows()).toEqual([
      '가상B2027-01-01~2027-0320%참여연구원현물',
      '가상B2027-04~2027-06-3050%참여연구원현물',
      '가상D2027-01-01~2027-06-3020%참여연구원현물',
      '가상E2027-04~2027-06-30100%참여연구원현금-신규채용',
    ]);
    fireEvent.click(screen.getByLabelText('가상E 배정'));
    expect(rows()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: '과제 만들기' }));
    expect(vi.mocked(window.confirm).mock.calls.at(-1)![0]).toMatch(/^실제 과제를 만듭니다\.[\s\S]*배정: 3건 · 사용 가능 참여율로 채움/);
    const d = appStore.getState().dataset;
    const made = d.projects.at(-1)!;
    expect([made.name, made.periods, made.partialMonth]).toEqual(['2027 신규 가상 과제(검토)', [{ year: 1, start: '2027-01', end: '2027-06' }], 'full']);
    expect(d.assignments.filter((a) => a.projectId === made.id).map((a) => [a.personId, a.rate])).toEqual([['B', 20], ['B', 50], ['D', 20]]);
    expect(navStore.getState().panel).toEqual({ kind: 'project', id: made.id });
    const issues = computeReport(d).issues;
    expect(issues.filter((i) => ['RATE_OVER', 'RATE_OVERLAP_DAY', 'CONCURRENT_OVER', 'PI_OVER'].includes(i.code) && (i.personId === 'B' || i.personId === 'D'))).toEqual([]);
    expect(computeReport(d).cells.filter((c) => c.projectId === made.id).reduce((s, c) => s + c.amount, 0)).toBe(8_400_000 + 4_320_000);
    expect(screen.getByRole('status').textContent).toBe('과제를 만들었습니다: 2027 신규 가상 과제(검토) · 배정 3건');
  });

  it("참여율 미정: 가능액에 넣고 '미정 포함', '미정 없는 인원만 합계'에서는 제외 (D58)", () => {
    const d = appendixData();
    const undecided = { ...d.assignments.find((a) => a.id === 'aD')!, id: 'aD2', projectId: 'PB2', rate: null };
    act(() => appStore.getState().replaceDataset({ ...d, assignments: [...d.assignments, undecided] }));
    render(<CapacityPage />);
    fillAppendix();
    type('목표 현물', '15000000');
    expect(text('capacity-전체')).toBe('21,720,000원'); // 가상D 4,320,000 그대로
    expect(text('capacity-decided-only')).toContain('미정 없는 인원만 합계 17,400,000원 · 위 금액은 미정 포함 1명');
    expect(within(screen.getByTestId('capacity-row-D')).getAllByRole('cell')[0]!.textContent).toBe('가상D (연구원)미정 포함');
    expect(screen.getByRole('list', { name: '제외 인원 목록' }).textContent).not.toContain('미정');
    expect(text('raise-inKind')).toContain('참여율 미정 포함 1명 (0%로 보고 계산)');
    fireEvent.click(screen.getByRole('button', { name: '이 결과로 과제 만들기' }));
    expect(within(screen.getByRole('list', { name: '배정할 사람' })).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['가상A', '가상B', '가상C', '가상D미정 포함', '가상E']);
  });

  it('아무도 고르지 않고 만들면 과제만 생기고 배정은 0건 (채우기를 켜도 같음)', () => {
    const before = appStore.getState().dataset;
    render(<CapacityPage />);
    fillAppendix();
    fireEvent.click(screen.getByRole('button', { name: '이 결과로 과제 만들기' }));
    fireEvent.click(screen.getByRole('button', { name: '사용 가능 참여율로 채우기' }));
    fireEvent.click(screen.getByRole('button', { name: '과제 만들기' }));
    expect(vi.mocked(window.confirm).mock.calls.at(-1)![0]).toContain('배정: 0건 (과제만 만듦)');
    const d = appStore.getState().dataset;
    expect(d.projects).toHaveLength(before.projects.length + 1);
    expect(d.assignments).toEqual(before.assignments);
    expect(screen.getByRole('status').textContent).toBe('과제를 만들었습니다: 2027 신규 가상 과제(검토) · 배정 0건');
  });

  it('과제 만들기 확인창에서 취소하면 그대로', () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    const before = appStore.getState().dataset;
    render(<CapacityPage />);
    fillAppendix();
    fireEvent.click(screen.getByRole('button', { name: '이 결과로 과제 만들기' }));
    fireEvent.click(screen.getByRole('button', { name: '과제 만들기' }));
    expect(appStore.getState().dataset).toBe(before);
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
