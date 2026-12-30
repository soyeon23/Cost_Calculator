// @vitest-environment jsdom
/** 신규 과제 검토 화면 (개편 4차 G3, D68): 부록 표와 같은 값, 저장·열기, 과제 만들기 확인 창 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSalaryRecord } from '../../src/engine/estimate';
import { computeReport } from '../../src/engine/report';
import { appStore } from '../../src/store';
import { App } from '../../src/ui/App';
import { headcount, readStaffing, staffingForm, staffingText } from '../../src/ui/capacity/review';
import { fmtPct } from '../../src/ui/util';
import { navStore } from '../../src/ui/nav';
import { ReviewPage } from '../../src/ui/pages/ReviewPage';
import { appendixData } from '../engine/rateFixture';

const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
  if (label.endsWith('배정 참여율')) fireEvent.blur(screen.getByLabelText(label)); // 빈칸·0·최소 미만은 칸을 벗어날 때 반영 (D110)
};
const check = (label: string | RegExp) => fireEvent.click(screen.getByLabelText(label));
const text = (id: string) =>screen.getByTestId(id).textContent;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const current = () => appStore.getState().dataset;
/** 이름을 눌러 펼친 줄의 지급구분 이유 (D100) */
const fundReason = (name: string) => {
  click(`${name} 자세히 펼치기`);
  const why = text(`fund-why-${name.at(-1)}`);
  click(`${name} 자세히 접기`);
  return why;
};
/** 배정된 사람과 이번 배정: ['E 30%', …] */
const picked = () =>
  screen
    .queryAllByTestId(/^pick-/)
    .filter((x) => /\d/.test(x.textContent!))
    .map((x) => `${x.getAttribute('data-testid')!.slice(5)} ${x.textContent}`);
const openOut = () => fireEvent.click(within(screen.getByTestId('group-out')).getByRole('button'));
const RESERVE = '다른 과제용으로 남겨둘 참여율(합계)';

function fill() {
  type('과제명', '2027 신규 과제(검토)');
  type('사업기간 시작', '2027-01-01');
  type('사업기간 종료', '2027-12-31');
}
/** 책임자 30% (E로 지정) + 참여연구원 3명 × 20%, 1인 상한 100% */
function fillNeed(lead = 'E') {
  check('연구책임자 필요');
  type('연구책임자 최소 참여율', '30');
  type('연구책임자 선택', lead);
  type('1인 참여율 상한', '100');
  type('참여연구원 인원', '3');
  type('참여연구원 최소 참여율', '20');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28) }); // 공고일이 비면 오늘이 기준 (D92)
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ panel: undefined, tab: 'capacity', showSecrets: false });
  appStore.setState({ ready: true });
  act(() => appStore.getState().replaceDataset(appendixData()));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  void appStore.getState().setSettlement(false);
  void appStore.getState().setHideAmounts(false);
});

describe('검토 결과', () => {
  // 화면을 여러 번 그리는 느린 테스트라, 여러 묶음을 동시에 돌리면 기본 5초를 넘을 수 있음
  it('부록 검토 1: 큰 순으로 보이고 제외는 아래, 판정 문구', { timeout: 20_000 }, () => {
    render(<ReviewPage />);
    // 사업기간을 넣기 전에는 시작 순서 (D109). 한쪽만 넣으면 무엇이 모자란지도
    expect(within(screen.getByTestId('review-start')).getAllByRole('listitem').map((x) => x.textContent!.slice(0, 8))).toEqual(['1사업기간 넣기', '2현금·현물 목', '3결과를 보고 ']);
    expect(screen.queryByText('사업기간(시작일~종료일)을 입력하세요')).toBeNull();
    type('사업기간 시작', '2027-01-01');
    expect(screen.getByText('사업기간(시작일~종료일)을 입력하세요')).toBeTruthy();
    fill();
    expect(screen.queryByTestId('review-start')).toBeNull();
    fillNeed();
    const heads = (name: string) => within(screen.getByRole('table', { name })).getAllByRole('columnheader').map((x) => x.textContent!.replace('?', '').trim());
    expect(heads('배정된 사람')).toEqual(['이름', '이번 배정', '지금 → 합계', '금액', '지급구분', '빼기']);
    expect(heads('더 넣을 수 있는 사람').slice(0, 3)).toEqual(['이름', '더 넣을 수 있음', '넣기']);
    expect(text('more-basis')).toBe('오늘 기준');
    // 두 칸과 접힌 제외: 제외는 이유별 인원만 (D100·D108)
    const groups = () => ['picked', 'more', 'out'].map((g) => text(`group-${g}`));
    expect(groups()).toEqual(['배정된 사람 4명', '더 넣을 수 있는 사람 2명', '▸ 제외 2명여유 부족 1명 · 3책5공 1명']);
    expect(screen.queryByTestId('review-A')).toBeNull();
    openOut();
    // 배정된 사람의 최대는 펼치면 보임 (D109)
    expect(screen.queryByTestId('max-E')).toBeNull();
    for (const x of ['E', 'C', 'H', 'B']) click(`가상${x} 자세히 펼치기`);
    const rows = (name: string) => within(screen.getByRole('table', { name })).getAllByTestId(/^review-[A-H]$/);
    const people = [...rows('배정된 사람'), ...rows('더 넣을 수 있는 사람')].map((r) => {
      const id = r.getAttribute('data-testid')!.replace('review-', '');
      return [`가상${id}`, text(`now-${id}`), text(`max-${id}`), text(`limit-${id}`), screen.queryByTestId(`judge-${id}`)?.textContent ?? '가능'];
    });
    expect(people).toEqual([
      ['가상E', '0%', '100%', '책임 0/3 · 참여 0/5', '가능'],
      ['가상C', '18%', '82%', '책임 0/3 · 참여 1/5', '가능'],
      ['가상H', '30%', '70%', '책임 3/3 · 참여 3/5', '참여연구원만 가능 (연구책임자: 책임 과제 4개가 됨)'],
      ['가상B', '40%', '60%', '책임 0/3 · 참여 2/5', '가능'],
      ['가상F', '75%', '25%', '책임 0/3 · 참여 2/5', '참여연구원만 가능 (연구책임자: 30% 미만)'],
      ['가상D', '77%', '23%', '책임 0/3 · 참여 2/5', '참여연구원만 가능 (연구책임자: 30% 미만)'],
      ['가상A', '99%', '1%', '책임 0/3 · 참여 2/5', '제외: 여유 부족 (20% 미만)'],
      ['가상G', '60%', '40%', '책임 0/3 · 참여 5/5', '제외: 3책5공 (동시수행 6개가 됨)'],
    ]);
    expect([screen.queryByTestId('later-full-E'), ...['C', 'H', 'B'].map((id) => text(`later-full-${id}`)!.replace(/ \(.*/, ''))]).toEqual([null, '2027-09~ 협약변경 시 최대 100%', '2027-09~ 협약변경 시 최대 80%', '2027-09~ 협약변경 시 최대 70%']);
    // 3책5공은 상한에 닿은 쪽만 강조, 판정 칩은 고칠 일이 아니라 회색 (D100)
    expect([screen.getByTestId('limit-H').innerHTML.includes('orange'), screen.getByTestId('limit-B').innerHTML.includes('orange')]).toEqual([true, false]);
    expect(['A', 'H'].map((id) => screen.getByTestId(`judge-${id}`).className.includes('text-slate'))).toEqual([true, true]);
    expect(text('review-verdict')).toBe('필요 인력 충족 · 4명 배정');
    expect(text('plan-notes')).toContain('연봉 미입력 3명은 금액에서 빠짐');
    expect(text('review-usable')).toBe('360% (약 3.6명분)');
    expect(text('review-people')).toBe('6명');
    expect(text('review-inKind')).toBe('28,800,000원');
    expect(text('review-cash')).toBe('0원');
    expect(text('review-notes')).toContain('연봉 미입력 5명');
    expect(picked()).toEqual(['E 30%', 'C 20%', 'H 20%', 'B 20%']);
    expect(text('lead-E')).toBe('연구책임자');
    click('연봉 모두 보기');
    expect(text('amount-B')).toBe('9,600,000원');
    expect(text('cost-B')).toBe('28,800,000원');
  });

  it('기존 과제 종료 시점이 둘이면 두 줄, 과제 이름은 이름을 눌러 펼치면 (D88·D100)', () => {
    render(<ReviewPage />);
    fill();
    type('사업기간 종료', '2028-12-31');
    const tip = (el: HTMLElement) => {
      fireEvent.mouseEnter(el);
      const hint = screen.getByRole('tooltip').textContent;
      fireEvent.mouseLeave(el);
      return hint;
    };
    expect(tip(screen.getByRole('button', { name: '더 넣을 수 있음 설명' }))).toContain('협약변경 시');
    expect(text('review-B')).not.toContain('2027-09');
    click('가상B 자세히 펼치기');
    expect(text('later-full-B')).toBe('2027-09~ 협약변경 시 최대 70% (과제Y)\n2028-01~ 협약변경 시 최대 100% (과제X)');
    // 1인 상한 90%면 종료 시점의 최대도 90% (D95)
    type('1인 참여율 상한', '90');
    expect(text('later-full-B')).toBe('2027-09~ 협약변경 시 최대 60% (과제Y)\n2028-01~ 협약변경 시 최대 90% (과제X)');
  });

  it('입력 접기: 단계 번호만 남고, 펼치면 넣던 값 그대로 (D95)', () => {
    render(<ReviewPage />);
    fill();
    click('« 입력 접기');
    expect(screen.queryByRole('textbox', { name: '과제명' })).toBeNull();
    expect(screen.getByRole('button', { name: '검토안 저장' })).toBeTruthy(); // 하단 바에 있어 접어도 저장할 수 있음 (D100)
    expect(screen.getByTestId('folded-input').textContent).toBe('입력 펼치기 »1234');
    expect(screen.getByRole('group', { name: '사람별 검토 결과' })).toBeTruthy();
    click('2단계 배정 방식과 목표 금액 펼치기');
    expect(screen.queryByTestId('folded-input')).toBeNull();
    expect((screen.getByRole('textbox', { name: '사업기간 시작' }) as HTMLInputElement).value).not.toBe('');
    click('« 입력 접기');
    click('입력 펼치기 »');
    expect(screen.getByRole('textbox', { name: '과제명' })).toBeTruthy();
  });

  it('부족하면 모자란 역할, 총 필요 참여율이면 모자란 참여율. 필요 인력이 없으면 배정 여부만', () => {
    render(<ReviewPage />);
    fill();
    expect(text('review-verdict')).toBe('배정된 사람 없음');
    type('1인 참여율 상한', '100');
    type('참여연구원 인원', '9');
    type('참여연구원 최소 참여율', '20');
    expect(text('review-verdict')).toBe('필요 인력 부족: 참여연구원 3명');
    fireEvent.click(screen.getByLabelText('총 필요 참여율'));
    type('총 필요 참여율(%)', '400');
    expect(text('review-verdict')).toBe('필요 인력 부족: 참여율 40% (약 0.4명분)'); // 1%만 더 넣을 수 있는 가상A는 최소 참여율 10%에 못 미쳐 뺌 (D99)
    expect(picked()).toEqual([]);
  });

  it('사람별 금액은 기본 가림, 눈 버튼·연봉 모두 보기로 표시. 요약 합계는 늘 표시 (D71)', () => {
    render(<ReviewPage />);
    fill();
    click('가상B 자세히 펼치기');
    expect(text('detail-B')).toContain('금액 가림');
    expect(text('detail-B')).not.toContain('28,800,000');
    expect(text('review-inKind')).toBe('28,800,000원');
    click('가상B 연봉·최대 인건비 보기');
    expect(text('detail-B')).toContain('28,800,000원');
    expect(screen.getByRole('button', { name: '연봉 모두 가리기' })).toBeTruthy(); // 펼친 칸이 있으면 '모두 가리기' (D85)
    click('가상B 연봉·최대 인건비 가리기');
    click('연봉 모두 보기');
    expect(text('detail-B')).toContain('28,800,000원');
    click('연봉 모두 가리기');
    act(() => void appStore.getState().setHideAmounts(true)); // 급여 정산 화면용 설정
    expect(text('review-inKind')).toBe('28,800,000원');
    expect(text('detail-B')).not.toContain('28,800,000');
  });

  it('전문연구사업자 신고를 켜면 전원 현금 가능(전문연구사업자)과 공고 확인 안내 (D76)', () => {
    render(<ReviewPage />);
    fill();
    expect(screen.queryByTestId('review-specialist')).toBeNull();
    act(() => appStore.getState().setCompany({ size: 'sme', specialistRegistered: true }));
    expect([text('review-inKind'), text('review-cash')]).toEqual(['0원', '28,800,000원']);
    expect(fundReason('가상B')).toContain('현금 가능(전문연구사업자)');
    expect(text('review-specialist')).toContain('기관부담금 현금·현물 비율 조건이 있을 수 있음 — 공고 확인');
  });

  it('지급구분 선택: 제안 이유, 합계는 고른 값 기준, 검토안에 저장, 과제 만들기에 반영. 현금 가능이 아니면 고를 수 없음 (D77)', () => {
    render(<App />);
    fill();
    fillNeed();
    expect(screen.queryByLabelText('가상B 지급구분')).toBeNull();
    expect(fundReason('가상B')).toContain('현금 근거 없음 · 현물 고정');
    expect(text('review-B')).not.toContain('현금 근거 없음'); // 이유는 펼친 줄에만
    act(() => appStore.getState().setCompany({ size: 'sme', specialistRegistered: true }));
    const pick = () => screen.getByLabelText('가상B 지급구분') as HTMLSelectElement;
    expect(pick().value).toBe('cash');
    expect(fundReason('가상B')).toContain("제안 현금 · 직급 '연구원': 현물 우선 직급 아님");
    fireEvent.change(pick(), { target: { value: 'inKind' } });
    expect([text('review-inKind'), text('review-cash')]).toEqual(['28,800,000원', '0원']);
    click('검토안 저장');
    expect(current().capacityScenarios![0]!.funds).toEqual({ B: 'inKind' });
    click('+ 새 검토안');
    click('2027 신규 과제(검토) 열기');
    expect(pick().value).toBe('inKind');
    click('이 구성으로 과제 만들기');
    const dlg = within(screen.getByRole('dialog', { name: '과제 만들기' }));
    expect((dlg.getByLabelText('가상B 지급구분') as HTMLSelectElement).value).toBe('inKind');
    fireEvent.change(dlg.getByLabelText('가상C 지급구분'), { target: { value: 'inKind' } });
    const before = current().assignments.length;
    fireEvent.click(dlg.getByRole('button', { name: '과제 만들기' }));
    expect(current().assignments.slice(before).map((a) => [a.personId, a.fundSource])).toEqual([['E', 'cashSpecialist'], ['C', 'inKind'], ['H', 'cashSpecialist'], ['B', 'inKind']]);
  });

  it("설정 '현물 우선 직급': 바꾸면 제안이 바뀌고, 기본값으로 되돌림 (D77)", () => {
    navStore.setState({ tab: 'settings' });
    render(<App />);
    const field = () => screen.getByLabelText('현물 우선 직급') as HTMLInputElement;
    expect(field().value).toBe('대표, 사장, 부사장, 전무, 상무, 이사, 연구소장');
    fireEvent.change(field(), { target: { value: '이사, 연구원,, 이사' } });
    fireEvent.blur(field());
    expect(current().company.inKindPositions).toEqual(['이사', '연구원']);
    expect(field().value).toBe('이사, 연구원');
    click('기본값으로');
    expect(current().company.inKindPositions).toBeUndefined();
    expect(field().value).toContain('연구소장');
  });

  it('가정으로 포함: 확인 창에서 고친 값으로 고정, 다른 검토안에 반영, 저장해도 유지, 과제를 만들면 해제 (D80)', () => {
    const before = appendixData();
    render(<ReviewPage />);
    fill();
    click('검토안 저장');
    const toggle = (name: string) => screen.getByRole('switch', { name: `${name} 가정으로 포함` }) as HTMLInputElement;
    const A = '2027 신규 과제(검토)';
    expect(toggle(A).disabled).toBe(true); // 필요 인력이 없어 제안 없음
    expect(screen.getByText(/포함할 수 없음 · 배정 제안 없음/)).toBeTruthy();
    check('연구책임자 필요');
    type('연구책임자 최소 참여율', '30');
    type('1인 참여율 상한', '100');
    type('참여연구원 인원', '9');
    type('참여연구원 최소 참여율', '20');
    click('변경 저장');
    expect(screen.getByText(/포함할 수 없음 · 책임자 미지정/)).toBeTruthy(); // D81
    type('연구책임자 선택', 'E');
    click('변경 저장');
    expect(screen.getByText(/포함할 수 없음 · 부족: 참여연구원 4명/)).toBeTruthy();
    type('참여연구원 인원', '1');
    click('변경 저장');

    // 켜면 확인 창, 취소하면 그대로
    fireEvent.click(toggle(A));
    fireEvent.click(within(screen.getByRole('dialog', { name: '가정으로 포함' })).getByRole('button', { name: '취소' }));
    expect(current().capacityScenarios![0]!.assumed).toBeUndefined();
    fireEvent.click(toggle(A));
    const dlg = within(screen.getByRole('dialog', { name: '가정으로 포함' }));
    fireEvent.change(dlg.getByLabelText('가상E 참여율'), { target: { value: '35' } });
    fireEvent.click(dlg.getByRole('button', { name: '가정으로 포함' }));
    const picks = [{ personId: 'E', role: 'PI', rate: 35, fund: 'inKind' }, { personId: 'C', role: 'member', rate: 20, fund: 'inKind' }];
    expect(current().capacityScenarios![0]!.assumed).toEqual(picks);
    expect(toggle(A).checked).toBe(true);
    expect(screen.getByText('가상E 책임 35% 현물, 가상C 20% 현물')).toBeTruthy();
    expect([current().projects, current().assignments]).toEqual([before.projects, before.assignments]);

    // 자기 자신에는 반영하지 않고, 열어 둔 입력을 다시 저장해도 켜진 상태 유지
    expect(screen.queryByTestId('review-assumed')).toBeNull();
    expect(text('now-E')).toBe('0%');
    click('변경 저장');
    expect(current().capacityScenarios![0]!.assumed).toEqual(picks);

    // 새 검토안에는 반영
    click('+ 새 검토안');
    type('과제명', '신규B');
    type('사업기간 시작', '2027-01-01');
    type('사업기간 종료', '2027-12-31');
    expect(text('review-assumed')).toContain('가정 포함: 2027 신규 과제(검토)(2027-01~12)');
    expect(text('review-E')).toContain('65%');
    expect(text('review-E')).toContain('책임 1/3 · 참여 1/5');

    // 데이터가 바뀌어 맞지 않으면 끄지 않고 알림
    act(() => appStore.getState().upsertPerson({ ...current().persons.find((p) => p.id === 'E')!, resignDate: '2026-12-31' }));
    expect(screen.getByText('다시 확인 필요 · 가상E 기간에 재직하지 않거나 휴직')).toBeTruthy();
    expect(toggle(A).checked).toBe(true);
    act(() => appStore.getState().upsertPerson(before.persons.find((p) => p.id === 'E')!));

    // 과제를 만들면 고정한 값으로 시작하고, 만든 뒤 가정에서 빠짐
    click(`${A} 열기`);
    click('이 구성으로 과제 만들기');
    const make = within(screen.getByRole('dialog', { name: '과제 만들기' }));
    expect((make.getByLabelText('가상E 참여율') as HTMLInputElement).value).toBe('35');
    fireEvent.click(make.getByRole('button', { name: '과제 만들기' }));
    expect(current().assignments.slice(before.assignments.length).map((a) => [a.personId, a.role, a.rate])).toEqual([['E', 'PI', 35], ['C', 'member', 20]]);
    expect(current().capacityScenarios![0]!.assumed).toBeUndefined();
  });

  it('가정으로 포함 끄기: 바로 빠짐', () => {
    act(() => appStore.getState().replaceDataset({ ...appendixData(), capacityScenarios: [{ id: 's', name: '신규A', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-23T09:00', assumed: [{ personId: 'E', role: 'member', rate: 30 }] }] }));
    render(<ReviewPage />);
    fill();
    expect(text('review-E')).toContain('70%');
    fireEvent.click(screen.getByRole('switch', { name: '신규A 가정으로 포함' }));
    expect(current().capacityScenarios![0]).not.toHaveProperty('assumed');
    expect(text('review-E')).toContain('100%');
    expect(screen.queryByTestId('review-assumed')).toBeNull();
  });

  it('급여 정산을 켰을 때만 월별 금액·필요 인상률로 바꿔 볼 수 있음', () => {
    render(<ReviewPage />);
    expect(screen.queryByRole('tab')).toBeNull();
    act(() => void appStore.getState().setSettlement(true));
    fireEvent.click(screen.getByRole('tab', { name: '월별 금액·필요 인상률' }));
    expect(screen.getByLabelText('목표 현금')).toBeTruthy();
  });
});

describe('배정 방식 · 책임자 지정 · 여유 남기기 (D81)', () => {
  /** 가상B 4,800만 · 가상C 3,600만, 전문연구사업자 */
  const paid = () => ({
    ...appendixData({ persons: (p) => (p.id === 'C' ? { ...p, salaryHistory: [openSalaryRecord(36_000_000)] } : p.id === 'F' ? { ...p, piCapable: true as const } : p) }),
    company: { size: 'sme' as const, specialistRegistered: true },
  });
  const only = (...ids: string[]) => {
    click('모두 해제');
    for (const id of ids) check(`가상${id} 대상`);
  };
  const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
  beforeEach(() => act(() => appStore.getState().replaceDataset(paid())));

  it('새 검토안 기본값: 목표 맞추기, 1인 상한 100%, 예비 여유 0, 동시수행 상한은 후순위. 고정 안내', () => {
    render(<ReviewPage />);
    expect((screen.getByLabelText('목표 금액에 맞춰 배정') as HTMLInputElement).checked).toBe(true);
    expect(screen.getAllByRole('radio').filter((x) => x.getAttribute('name') === 'plan-method').map((x) => [x.closest('label')!.textContent, x.closest('div')!.querySelector('p')!.textContent])).toEqual([
      ['최소로 배정', '필요 인력 조건만 맞춤'],
      ['목표 금액에 맞춰 배정', '입력한 현금·현물 금액이 될 때까지 참여율을 올림'],
      ['최대로 배정', '1인 상한까지 최대한 넣음'],
    ]);
    expect([value('1인 참여율 상한'), value(RESERVE), value('올리는 순서')]).toEqual(['100', '', 'room']);
    expect((screen.getByLabelText('이 과제로 3책5공이 꽉 차는 사람은 나중에 배정') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('여유 남기기 (선택)')).toBeTruthy();
    // 번호 단계, 여유 남기기는 접힌 채 한 줄 요약 (D83)
    expect(['과제 정보', '배정 방식과 목표 금액', '필요 인력 (선택)'].every((name, i) => screen.getByRole('region', { name }).querySelector('h2')!.textContent === `${i + 1}${name}`)).toBe(true);
    expect([text('margin-summary'), screen.getByTestId('margin-summary').closest('details')!.open]).toEqual(['1인 상한 100% · 남길 잔여 0%', false]);
    type(RESERVE, '300');
    expect(text('margin-summary')).toBe('1인 상한 100% · 남길 잔여 300%');
    expect(text('plan-notice')).toBe('참여율은 실제 업무 비중으로 정해야 함(고시 제65조②) — 배정 결과는 계획 검토용');
  });

  it('현금 목표를 채운 결과 → 과제 만들기에 그대로, 배정 참여율을 넣으면 나머지만 자동 배정', () => {
    render(<App />);
    fill();
    only('B', 'C');
    type('1인 참여율 상한', '100');
    type('참여연구원 인원', '2');
    type('참여연구원 최소 참여율', '10');
    expect(text('plan-notes')).toContain('목표 금액이 없어 최소 참여율만 넣음');
    expect(text('plan-targets')).toBe('목표 금액 없음');
    expect(text('review-no-target')).toBe('목표 금액을 넣으면 사람별 배정이 채워집니다');
    // 최대 인건비는 이번 배정이 아니라 접어 둠 (D100)
    expect((screen.getByTestId('review-limits') as HTMLDetailsElement).open).toBe(false);
    expect(screen.getByLabelText('최대 인건비').textContent).toContain('최대 인건비 · 현금');
    expect(text('review-notes')).toContain('남은 참여율을 전부 이 과제에 넣었을 때 · 사업기간 12개월 합계');
    type('현금 목표 금액', '0');
    expect(screen.getByTestId('review-no-target')).toBeTruthy();
    type('현금 목표 금액', '30000000');
    expect(screen.queryByTestId('review-no-target')).toBeNull();
    expect([text('review-verdict'), text('plan-targets')]).toEqual(['목표 달성 · 2명 배정', '현금 100% 목표 30,000,000원']);
    expect(text('review-B')).toContain('금액 가림');
    type('가상C 배정 참여율', '30');
    expect(text('plan-targets')).toBe('현금 100% 목표 30,000,000원');
    type('가상B 배정 참여율', '30');
    expect([text('review-verdict'), text('plan-targets')]).toEqual(['목표 미달 · 현금 4,800,000원 부족', '현금 84% 목표 30,000,000원 (인력 부족 4,800,000원)']);
    type('가상B 배정 참여율', '');
    type('가상C 배정 참여율', '');
    click('검토안 저장');
    expect(current().capacityScenarios![0]).toMatchObject({ plan: { method: 'target' }, targetCash: 30_000_000, margin: { personCap: 100, limitLast: true } });
    expect(current().capacityScenarios![0]).not.toHaveProperty('fixedRates');
    const before = current().assignments.length;
    click('이 구성으로 과제 만들기');
    fireEvent.click(within(screen.getByRole('dialog', { name: '과제 만들기' })).getByRole('button', { name: '과제 만들기' }));
    const made = current().assignments.slice(before);
    expect(made.map((a) => a.fundSource)).toEqual(['cashSpecialist', 'cashSpecialist']);
    expect(48_000_000 * made.find((a) => a.personId === 'B')!.rate! + 36_000_000 * made.find((a) => a.personId === 'C')!.rate!).toBeGreaterThanOrEqual(3_000_000_000);
  });

  it('인원 추가 허용: 기본 켬(더 넣은 인원 표시), 끄면 인력 부족, 저장', () => {
    render(<ReviewPage />);
    fill();
    const box = () => screen.getByLabelText('인원 추가 허용') as HTMLInputElement;
    expect([box().checked, box().disabled]).toEqual([true, true]); // 필요 인력을 넣기 전
    only('B', 'C');
    type('1인 참여율 상한', '100');
    type('참여연구원 인원', '1');
    type('참여연구원 최소 참여율', '10');
    type('현금 목표 금액', '50000000');
    expect([box().checked, box().disabled]).toEqual([true, false]);
    expect(text('plan-notes')).toContain('필요 인원보다 참여연구원 1명 더 배정');
    fireEvent.click(box());
    expect(text('plan-targets')).toBe('현금 59% 목표 50,000,000원 (인력 부족 20,480,000원)');
    expect(screen.queryByTestId('plan-notes')).toBeNull();
    click('검토안 저장');
    expect(current().capacityScenarios![0]!.plan).toEqual({ method: 'target', noExtra: true });
    fireEvent.click(box());
    click('변경 저장');
    expect(current().capacityScenarios![0]!.plan).toEqual({ method: 'target' });
  });

  it('연차별 목표에서 고른 지급구분은 모든 연차에 같음: 가상B 현금 → 1·2차 모두 현금, 섞인 재원 경고 없음 (D78)', () => {
    render(<App />);
    fill();
    type('사업기간 종료', '2028-12-31');
    only('B', 'C');
    type('1인 참여율 상한', '100');
    type('참여연구원 인원', '2');
    type('참여연구원 최소 참여율', '10');
    check('연차별');
    // 1차는 현금만, 2차는 현금·현물 목표. 가상B는 현금, 가상C는 현물
    fireEvent.change(screen.getByLabelText('가상B 지급구분'), { target: { value: 'cash' } });
    fireEvent.change(screen.getByLabelText('가상C 지급구분'), { target: { value: 'inKind' } });
    type('1차 현금 목표', '10000000');
    type('2차 현금 목표', '20000000');
    type('2차 현물 목표', '15000000');
    const before = current().assignments.length;
    click('이 구성으로 과제 만들기');
    fireEvent.click(within(screen.getByRole('dialog', { name: '과제 만들기' })).getByRole('button', { name: '과제 만들기' }));
    const made = current().assignments.slice(before);
    const of = (id: string) => made.filter((a) => a.personId === id).map((a) => [a.autoYear, a.fundSource]);
    expect(of('B')).toEqual([[1, 'cashSpecialist'], [2, 'cashSpecialist']]);
    expect(of('C')).toEqual([[1, 'inKind'], [2, 'inKind']]);
    const projectId = made[0]!.projectId;
    expect(computeReport(current()).issues.filter((i) => i.code === 'FUND_MIXED_IN_PROJECT' && i.projectId === projectId)).toEqual([]);
  });

  it('책임자는 직접 고름: 미지정이면 제안 없음, 고를 수 없는 사람은 흐리게와 이유, 체크한 사람이 맨 위', () => {
    render(<ReviewPage />);
    check('연구책임자 필요');
    expect(screen.getByText('사업기간을 넣으면 연구책임자를 고를 수 있음')).toBeTruthy();
    fill();
    type('연구책임자 최소 참여율', '30');
    type('참여연구원 인원', '1');
    expect(text('review-verdict')).toBe('책임자 미지정');
    expect(picked()).toEqual([]);
    const options = within(screen.getByLabelText('연구책임자 선택')).getAllByRole('option') as HTMLOptionElement[];
    expect(options[1]!.textContent).toMatch(/^★ 가상F · .*책임 0\/3 · 참여 2\/5 · 더 넣을 수 있음 25% — 여유가 최소 참여율보다 적음$/);
    expect(options[1]!.disabled).toBe(true);
    expect(options.find((o) => o.value === 'H')!.textContent).toContain('책임 3/3 · 참여 3/5 · 더 넣을 수 있음 70% — 책임 과제 4개가 됨');
    expect(options.filter((o) => !o.disabled).map((o) => o.value)).toEqual(['', 'E', 'C', 'B']);
    type('연구책임자 선택', 'C');
    expect([text('lead-C'), ...picked()]).toEqual(['연구책임자', 'C 30%', 'E 10%']); // 책임자가 맨 위. 'n% 이상'을 비우면 과제의 최소 참여율 (D99)
    type('연구책임자 참여율', '40');
    expect(picked()[0]).toBe('C 40%');
    // 나중에 조건이 안 맞으면 다른 사람으로 바꾸지 않고 이유
    act(() => appStore.getState().upsertPerson({ ...current().persons.find((p) => p.id === 'C')!, resignDate: '2026-12-31' }));
    expect(text('review-verdict')).toBe('책임자 다시 확인: 사업기간에 재직하지 않거나 휴직');
    expect(value('연구책임자 선택')).toBe('C');
  });

  it('배정 후 상태와 예비 여유', () => {
    render(<ReviewPage />);
    fill();
    fillNeed();
    type('1인 참여율 상한','90');
    // 한 줄 요약. 참여율로 본 값, 3책5공 몫, 이름은 설명에 (D109)
    const tip = (el: HTMLElement) => {
      fireEvent.mouseEnter(el);
      const hint = screen.getByRole('tooltip').textContent;
      fireEvent.mouseLeave(el);
      return hint;
    };
    const spare = () => tip(screen.getByRole('button', { name: '여유 설명' }));
    expect(text('after-left')).toBe('약 4.0 → 약 3.1명분');
    expect(spare()).toContain('참여율로는 401% → 311%\n그중 40%는 3책5공 상한이라 새 과제에 못 씀');
    expect(text('review-watch')).toBe('⚠참여율 95% 이상 1명동시수행 상한 1명');
    expect([tip(screen.getByTestId('after-busy')), tip(screen.getByTestId('after-full'))]).toEqual(['배정 후 참여율 95% 이상: 가상A', '배정 후 동시수행 상한: 가상G']);
    openOut();
    click('가상B 자세히 펼치기');
    expect([text('total-B'), text('max-B')]).toEqual(['60%', '50%']);
    expect(text('detail-B')).toContain('배정 후 잔여40%');
    // 배정 후 합계 색: 이미 99%인 가상A만 주황, 빨강 없음 (D82)
    expect(screen.getByTestId('review-A').querySelector('[data-tone]')!.getAttribute('data-tone')).toBe('warn');
    expect(screen.getByRole('region', { name: '검토 결과' }).querySelectorAll('[data-tone="over"]').length).toBe(0);
    type(RESERVE, '300');
    expect(text('review-verdict')).toContain('필요 인력 충족');
    expect(text('after-left')).toContain('남겨둘 참여율 300%보다 29% 부족 (쓸 수 있는 잔여 271%)');
    type(RESERVE, '200');
    type('현금 목표 금액', '100000000');
    expect(text('plan-targets')).toMatch(/남겨둘 참여율 때문에 [\d,]+원 덜 채움/);
    expect(spare()).toContain('남겨둘 참여율 200% 지킴');
  });

  it('연차별 목표: 연차마다 결과, 합계 저장, 확인 창에 연차 칸', () => {
    render(<App />);
    fill();
    type('사업기간 종료', '2028-12-31');
    only('B', 'C');
    type('1인 참여율 상한', '100');
    type('참여연구원 인원', '2');
    type('참여연구원 최소 참여율', '10');
    check('연차별');
    type('1차 현금 목표', '15000000');
    type('2차 현금 목표', '30000000');
    expect(text('plan-targets')).toBe('현금 100% 목표 45,000,000원');
    expect(text('pick-C')).toMatch(/^1차 [\d.]+% · 2차 [\d.]+%$/);
    click('가상C 자세히 펼치기');
    expect(text('max-C')).toBe('82%'); // 2차에는 기존 과제가 끝나지만 신청은 공고일(여기서는 오늘) 기준 (D92)
    click('검토안 저장');
    expect(current().capacityScenarios![0]).toMatchObject({ targetCash: 45_000_000, targetByYear: { 1: { cash: 15_000_000 }, 2: { cash: 30_000_000 } } });
    click('이 구성으로 과제 만들기');
    const dlg = within(screen.getByRole('dialog', { name: '과제 만들기' }));
    fireEvent.change(dlg.getByLabelText('가상C 1차 참여율'), { target: { value: '' } });
    fireEvent.change(dlg.getByLabelText('가상C 2차 참여율'), { target: { value: '55' } });
    const before = current().assignments.length;
    fireEvent.click(dlg.getByRole('button', { name: '과제 만들기' }));
    expect(current().assignments.slice(before).filter((a) => a.personId === 'C').map((a) => [a.autoYear, a.rate])).toEqual([[2, 55]]);
  });

  it("인력 정보의 '연구책임자 가능' 저장, 끄면 항목을 뺌", () => {
    render(<App />);
    const toggle = () => {
      act(() => navStore.getState().openPanel({ kind: 'person', id: 'B' }));
      check(/^연구책임자 가능/);
      click('저장');
    };
    toggle();
    expect(current().persons.find((p) => p.id === 'B')!.piCapable).toBe(true);
    toggle();
    expect(current().persons.find((p) => p.id === 'B')).not.toHaveProperty('piCapable');
  });
});

describe('저장과 대상 인원', () => {
  it('저장 → 새 검토안 → 다시 열기: 필요 인력·대상 인원·공고일까지 그대로, 삭제', () => {
    render(<ReviewPage />);
    fill();
    fillNeed('C');
    type('공고일', '2026-12-20');
    fireEvent.click(screen.getByLabelText('가상E 대상'));
    expect(screen.queryByTestId('review-E')).toBeNull();
    click('검토안 저장');
    expect(current().capacityScenarios).toMatchObject([
      { name: '2027 신규 과제(검토)', announceDate: '2026-12-20', personIds: ['A', 'B', 'C', 'D', 'F', 'G', 'H'], staffing: { kind: 'roles', pi: { count: 1, minRate: 30 }, member: { count: 3, minRate: 20 } } },
    ]);
    expect(current().projects).toHaveLength(appendixData().projects.length);
    click('+ 새 검토안');
    expect((screen.getByLabelText('연구책임자 필요') as HTMLInputElement).checked).toBe(false);
    // 저장한 검토안은 접힌 선택 상자. 하나를 열면 닫히고 그 이름이 보임 (D109)
    const box = screen.getByTestId('saved-reviews') as HTMLDetailsElement;
    const title = () => box.querySelector('summary')!.textContent;
    expect([box.open, title()]).toEqual([false, '새 검토안 (저장 전)저장한 검토안 1개']);
    box.open = true;
    click('2027 신규 과제(검토) 열기');
    expect([box.open, title()]).toEqual([false, '2027 신규 과제(검토)저장한 검토안 1개']);
    expect((screen.getByLabelText('연구책임자 필요') as HTMLInputElement).checked).toBe(true);
    expect([text('lead-C'), picked()[0]]).toEqual(['연구책임자', 'C 30%']);
    click('2027 신규 과제(검토) 삭제');
    expect(current().capacityScenarios).toBeUndefined();
  });

  it('이름이 없거나 필요 인력이 잘못되면 저장하지 않음', () => {
    render(<ReviewPage />);
    type('참여연구원 최소 참여율', '30');
    click('검토안 저장');
    const alert = screen.getByRole('alert').textContent!;
    for (const t of ['과제명을 입력하세요', '사업기간(시작일~종료일)을 입력하세요', '참여연구원: 인원 수를 1 이상 정수로']) expect(alert).toContain(t);
    expect(current().capacityScenarios).toBeUndefined();
  });

  it('필요 인력 읽기와 문구', () => {
    const blank = staffingForm(undefined);
    expect(readStaffing(blank)).toEqual({ errors: [] });
    expect(readStaffing({ ...blank, memberCount: '2' }).staffing).toEqual({ kind: 'roles', member: { count: 2, minRate: 0 } });
    expect(readStaffing({ ...blank, pi: true, piRate: '120' }).errors).toHaveLength(1);
    expect(readStaffing({ ...blank, kind: 'total', total: '0' }).errors).toHaveLength(1);
    expect(staffingText({ kind: 'total', rate: 300 })).toBe('총 필요 참여율 300% (약 3.0명분)');
    expect([170_438, 160_000, 300, 0].map(headcount)).toEqual(['약 17.0명분', '약 16.0명분', '0.1명분 미만', '약 0.0명분']);
    expect([170_438, 2000, 3333, -1000].map(fmtPct)).toEqual(['1,704.38%', '20%', '33.33%', '-10%']);
    expect(staffingText({ kind: 'roles', pi: { count: 1, minRate: 30 }, member: { count: 3, minRate: 20 } })).toBe('연구책임자 1명 × 30% 이상 + 참여연구원 3명 × 20% 이상');
  });
});

describe('이 구성으로 과제 만들기', () => {
  it('제안이 채워진 확인 창에서 고친 뒤 만들어야 저장, 과제 정보가 열림', () => {
    render(<App />);
    fill();
    fillNeed();
    const before = current().assignments.length;
    click('이 구성으로 과제 만들기');
    const dlg = within(screen.getByRole('dialog', { name: '과제 만들기' }));
    const value = (label: string) => (dlg.getByLabelText(label) as HTMLInputElement).value;
    expect([value('가상E 참여율'), value('가상E 역할'), value('가상C 참여율'), value('가상C 역할')]).toEqual(['30', 'PI', '20', 'member']);
    expect((dlg.getByLabelText('가상F 배정') as HTMLInputElement).checked).toBe(false);
    expect(dlg.queryByLabelText('가상G 배정')).toBeNull();
    fireEvent.change(dlg.getByLabelText('가상C 참여율'), { target: { value: '90' } });
    expect(screen.getByTestId('create-warnings').textContent).toContain('가상C: 더 넣을 수 있음 82%를 넘음');
    fireEvent.change(dlg.getByLabelText('가상C 참여율'), { target: { value: '45' } });
    fireEvent.click(dlg.getByLabelText('가상H 배정'));
    expect(current().assignments).toHaveLength(before);
    fireEvent.click(dlg.getByRole('button', { name: '과제 만들기' }));
    const project = current().projects.at(-1)!;
    expect(project).toMatchObject({ name: '2027 신규 과제(검토)', periods: [{ start: '2027-01', end: '2027-12' }] });
    expect(current().assignments.slice(before)).toMatchObject([
      { personId: 'E', projectId: project.id, role: 'PI', rate: 30, autoSpan: true },
      { personId: 'C', projectId: project.id, role: 'member', rate: 45, autoSpan: true },
      { personId: 'B', projectId: project.id, role: 'member', rate: 20, autoSpan: true },
    ]);
    expect(navStore.getState().panel).toEqual({ kind: 'project', id: project.id });
  });

  it('참여율이 비었거나 과제명이 없으면 만들 수 없음, 취소하면 그대로', () => {
    render(<ReviewPage />);
    fill();
    type('과제명', '');
    click('이 구성으로 과제 만들기');
    const dlg = within(screen.getByRole('dialog', { name: '과제 만들기' }));
    fireEvent.click(dlg.getByLabelText('가상E 배정'));
    const rate = dlg.getByLabelText('가상E 참여율') as HTMLInputElement;
    expect(rate.value).toBe('10'); // 과제의 최소 참여율 (D99)
    fireEvent.change(rate, { target: { value: '9.99' } });
    expect(dlg.getByRole('alert').textContent).toContain('가상E: 이 과제의 최소 참여율 10% (공고 기준, ① 과제 정보에서 변경)보다 작음 · 넣지 않으려면 0%');
    fireEvent.change(rate, { target: { value: '0' } });
    expect(dlg.getByRole('alert').textContent).not.toContain('가상E');
    fireEvent.change(rate, { target: { value: '' } });
    expect(dlg.getByRole('alert').textContent).toMatch(/과제명을 입력하세요.*가상E: 참여율을 입력하세요/);
    expect((dlg.getByRole('button', { name: '과제 만들기' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(dlg.getByRole('button', { name: '취소' }));
    expect(current().projects).toHaveLength(appendixData().projects.length);
  });
});
