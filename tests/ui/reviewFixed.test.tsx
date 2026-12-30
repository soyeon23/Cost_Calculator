// @vitest-environment jsdom
/** 신규 과제 검토 화면의 배정 참여율·배정 요약·이전 상한 안내 (D84). 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { parseBackupValue } from '../../src/io/backup';
import { appStore } from '../../src/store';
import { CapacityPage } from '../../src/ui/pages/CapacityPage';
import { ReviewPage } from '../../src/ui/pages/ReviewPage';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const pay = (won: number) => [{ effectiveFrom: '2020-01', components: salary(won) }];
const saved = (over: Partial<CapacityScenario> = {}): CapacityScenario => ({
  id: 's', name: '신규', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-28T09:00',
  funds: { A: 'cash', B: 'cash', C: 'cash' }, plan: { method: 'target' }, targetCash: 50_000_000, margin: { personCap: 100, limitLast: true }, ...over,
});
const data = (...capacityScenarios: CapacityScenario[]): Dataset => ({
  ...dataset({
    persons: [person({ id: 'A', name: '가상A', salaryHistory: pay(60_000_000) }), person({ id: 'B', name: '가상B', salaryHistory: pay(48_000_000) }), person({ id: 'C', name: '가상C', salaryHistory: pay(72_000_000) })],
    projects: [project({ id: 'x', name: '기존', periods: [{ year: 1, start: '2027-01', end: '2027-12' }] })],
    assignments: [assignment({ personId: 'B', projectId: 'x', start: '2027-04', end: '2027-08', rate: 10 })],
  }),
  company: { size: 'sme', specialistRegistered: true },
  capacityScenarios,
});
/** 아직 배정하지 않은 사람의 직접 입력·지급구분은 줄을 펼치면 보임 (D108) */
const reveal = (label: string) => {
  const name = /^(가상\S+) (배정 참여율|지급구분)$/.exec(label)?.[1];
  if (name && !screen.queryByLabelText(label)) click(`${name} 자세히 펼치기`);
};
const type = (label: string, value: string) => {
  reveal(label);
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
  // 빈칸·0·최소 미만은 칸을 벗어날 때 반영 (D110)
  if (label.endsWith('배정 참여율')) fireEvent.blur(screen.getByLabelText(label));
};
const text = (id: string) => screen.getByTestId(id).textContent;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const YEARS_OPEN = '연차별 보기 ▴';
const YEARS_CLOSE = '연차별 접기 ▾';
const stored = () => appStore.getState().dataset.capacityScenarios!;
const open = (d: Dataset, name = '신규') => {
  act(() => appStore.getState().replaceDataset(d));
  render(<ReviewPage />);
  click(`${name} 열기`);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28) }); // 공고일이 비면 오늘이 기준 (D92)
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('배정 참여율', () => {
  it("가상A 30%: 요약 한 줄, '직접' 표시, 금액은 가린 동안 참여율만", () => {
    open(data(saved()));
    type('가상A 배정 참여율', '30');
    click(YEARS_OPEN);
    expect(text('fund-line-cash')).toMatch(/목표 50,000,000원 · 직접 배정 18,000,000원 · 자동 배정 3[12],\d{3},000원( · 끝자리 조정 [\d,]+원)?$/);
    const a = () => text('pick-A')!.replace(/\s+/g, ' ');
    expect(a()).toContain('직접30%');
    expect(document.body.innerHTML).not.toMatch(/30%[^<]*18,000,000/);
    expect(within(screen.getByTestId('review-A')).queryByText(/18,000,000/)).toBeNull();
    expect(text('pick-C')).not.toContain('직접');
    click('연봉 모두 보기');
    expect(text('amount-A')).toBe('18,000,000원');
    expect([text('pick-C'), text('amount-C')].join(' ')).toMatch(/^44\.\d+% 3[12],\d{3},000원$/);
    click('연봉 모두 가리기');
    expect(text('review-A')).not.toContain('18,000,000');
    // 고르게 나눠서
    type('올리는 순서', 'even');
    expect([text('pick-B'), text('pick-C')].every((x) => x!.includes('26.66%'))).toBe(true);
    // 저장 → 과제 만들기에 그대로
    click('변경 저장');
    expect(stored()[0]).toMatchObject({ fixedRates: { A: 30 }, plan: { method: 'target', order: 'even' } });
    click('이 구성으로 과제 만들기');
    expect((within(screen.getByRole('dialog', { name: '과제 만들기' })).getByLabelText('가상A 참여율') as HTMLInputElement).value).toBe('30');
  });

  it('최대를 넘으면 값은 그대로 두고 칸에 오류와 최대, 과제 만들기를 막음. 비우면 다시 자동', () => {
    open(data(saved()));
    type('가상B 배정 참여율', '95');
    const cell = () => screen.getByLabelText('가상B 배정 참여율') as HTMLInputElement;
    expect([cell().value, cell().getAttribute('aria-invalid'), text('fixed-error-B')]).toEqual(['95', 'true', '최대 90%']);
    expect(text('fixed-errors')).toContain('가상B 95% (최대 90%)');
    expect((screen.getByRole('button', { name: '이 구성으로 과제 만들기' }) as HTMLButtonElement).disabled).toBe(true);
    type('가상B 배정 참여율', '');
    expect(screen.queryByTestId('fixed-errors')).toBeNull();
    expect(cell().getAttribute('aria-invalid')).toBeNull();
  });

  it("목표를 넘으면 남은 금액 음수와 '목표 초과'", () => {
    open(data(saved()));
    expect(text('bar-left')).not.toContain('목표 초과');
    type('가상A 배정 참여율', '100');
    expect(text('bar-left')).toBe('남은 금액현금 -10,000,000원목표 초과현물 목표 없음?');
  });

  it("'최대 n%'에 근거", () => {
    open(data(saved()));
    fireEvent.mouseEnter(screen.getByTestId('max-B'));
    expect(screen.getByRole('tooltip').textContent).toBe('최대 90% = 1인 상한 100% − 기존 참여율 10% (남은 참여율이 가장 적은 2027-04~2027-08 기준)');
  });
});

describe('하단 요약 바 (D89)', () => {
  const bar = () => ['bar-cash', 'bar-inKind', 'bar-total'].map(text);
  it('참여율을 넣으면 금액이 갱신되고 바뀐 숫자만 강조. 연봉을 가려도 합계는 보임', () => {
    open(data(saved({ targetCash: undefined, funds: { A: 'cash', B: 'inKind', C: 'cash' }, fixedRates: { A: 30 } })));
    expect(bar()).toEqual(['18,000,000원', '0원', '18,000,000원']);
    expect(text('bar-left')).toBe('목표 없음');
    const lit = () => ['bar-cash', 'bar-inKind', 'bar-total'].map((id) => screen.getByTestId(id).classList.contains('flash'));
    expect(lit()).toEqual([false, false, false]);
    type('가상B 배정 참여율', '50');
    expect(bar()).toEqual(['18,000,000원', '24,000,000원', '42,000,000원']);
    expect(lit()).toEqual([false, true, true]);
    type('현금 목표 금액', '20000000');
    expect(text('bar-left')).toMatch(/^남은 금액현금 [\d,]+원현물 목표 없음\?$/);
    // 넣을 수 없는 값이면 금액 대신 안내
    type('가상B 배정 참여율', '95');
    expect(bar()).toEqual(['-', '-', '-']);
    expect(text('bar-left')).toBe('배정 참여율을 고치면 다시 계산');
    expect((screen.getByRole('button', { name: YEARS_OPEN }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('기본은 접힘, 누르면 펼치고 다시 누르거나 Esc로 접음. 저장하지 않음', () => {
    open(data(saved()));
    expect(screen.queryByTestId('year-cost-total')).toBeNull();
    click(YEARS_OPEN);
    expect(screen.getByRole('button', { name: YEARS_CLOSE }).getAttribute('aria-expanded')).toBe('true');
    expect(text('year-cost-total')).toContain(text('bar-total')!);
    click(YEARS_CLOSE);
    expect(screen.queryByTestId('year-cost-total')).toBeNull();
    click(YEARS_OPEN);
    // 창이 떠 있으면 Esc는 창에만
    click('이 구성으로 과제 만들기');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByTestId('year-cost-total')).toBeTruthy();
    if (screen.queryByRole('dialog')) click('취소');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('year-cost-total')).toBeNull();
    click(YEARS_OPEN);
    cleanup();
    render(<ReviewPage />);
    click('신규 열기');
    expect(screen.queryByTestId('year-cost-total')).toBeNull();
  });

  it('바는 표 뒤에 자리를 차지하고(sticky) 한 문장 답 → 목표 → 사람별 표 순서', () => {
    open(data(saved()));
    const order = [screen.getByTestId('review-verdict'), screen.getByTestId('plan-targets'), screen.getByRole('group', { name: '사람별 검토 결과' }), screen.getByRole('region', { name: '배정 금액 요약 바' })];
    order.slice(1).forEach((el, i) => expect(order[i]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    expect(order[3]!.className).toContain('sticky');
  });
});

describe('결과 화면 구성 (D100)', () => {
  const group = (g: string) => screen.queryByTestId(`group-${g}`)?.textContent;

  it('참여율을 넣는 동안에는 줄이 다른 칸으로 옮겨 가지 않고, 입력을 벗어나면 옮김', () => {
    open(data(saved({ fixedRates: { A: 30 } })));
    expect([group('picked'), group('more')]).toEqual(['배정된 사람 2명', '더 넣을 수 있는 사람 1명']);
    reveal('가상B 배정 참여율');
    const cell = screen.getByLabelText('가상B 배정 참여율');
    fireEvent.focus(cell);
    fireEvent.change(cell, { target: { value: '20' } });
    expect([group('picked'), group('more'), screen.queryByTestId('pick-B')]).toEqual(['배정된 사람 2명', '더 넣을 수 있는 사람 1명', null]);
    fireEvent.blur(cell);
    expect([group('picked'), group('more'), text('pick-B')]).toEqual(['배정된 사람 3명', '더 넣을 수 있는 사람 0명', '직접20%']);
  });

  it('더 넣을 수 있는 사람: 이름·직급으로 찾기, 현금·현물로 거르기 (D108)', () => {
    const many = Array.from({ length: 12 }, (_, i) => person({ id: `P${i}`, name: `가상P${i}`, position: i < 3 ? '책임' : '선임', salaryHistory: pay(48_000_000) }));
    const { targetCash: _none, ...s } = saved({ funds: { P0: 'inKind', P1: 'cash', P2: 'inKind' } });
    open({ ...data(s), persons: many, assignments: [] });
    const rows = () => screen.queryAllByTestId(/^review-P/).map((x) => x.dataset.testid!.slice(7));
    expect([group('more'), rows().length]).toEqual(['더 넣을 수 있는 사람 12명', 12]);
    type('넣을 사람 찾기', ' 책임  가상p ');
    expect(rows()).toEqual(['P0', 'P1', 'P2']);
    click('현물');
    expect([rows(), screen.getByRole('button', { name: '현물' }).getAttribute('aria-pressed')]).toEqual([['P0', 'P2'], 'true']);
    type('넣을 사람 찾기', '없는 이름');
    expect([rows(), screen.getByText('찾는 조건에 맞는 사람 없음') !== null]).toEqual([[], true]);
    click('전체');
    type('넣을 사람 찾기', '');
    expect(rows()).toHaveLength(12);
  });

  it('좁은 화면: [+ 사람 넣기]로 후보 목록을 열고, 닫기나 Esc로 닫음. 넣은 결과는 열린 목록에도 보임 (D108)', () => {
    open(data(saved({ targetCash: undefined, fixedRates: { A: 30 } })));
    const opener = screen.getByRole('button', { name: '+ 사람 넣기' });
    const side = () => screen.getByRole('region', { name: '더 넣을 수 있는 사람' });
    expect([opener.getAttribute('aria-expanded'), screen.queryByRole('button', { name: '닫기' })]).toEqual(['false', null]);
    fireEvent.click(opener);
    expect(opener.getAttribute('aria-expanded')).toBe('true');
    click('가상B 배정에 넣기');
    expect(within(side()).getByTestId('include-change').textContent).toContain('가상B 넣음');
    fireEvent.keyDown(side(), { key: 'Escape' });
    expect(opener.getAttribute('aria-expanded')).toBe('false');
    expect(within(side()).queryByTestId('include-change')).toBeNull();
    fireEvent.click(opener);
    click('닫기');
    expect(opener.getAttribute('aria-expanded')).toBe('false');
  });

  it('한 문장 답: 달성 · 미달 · 초과, 목표 칸에는 비율과 이유', () => {
    open(data(saved()));
    // 채운 진녹색 [과제 만들기]는 목표를 채웠을 때만 (D109)
    const make = () => screen.getByRole('button', { name: '이 구성으로 과제 만들기' }).className.includes('bg-brand-700');
    expect(text('review-verdict')).toMatch(/^목표 달성 · \d명 배정$/);
    expect(make()).toBe(true);
    type('현금 목표 금액', '900000000');
    expect(make()).toBe(false);
    expect(text('review-verdict')).toMatch(/^목표 미달 · 현금 [\d,]+원 부족$/);
    expect(text('goal-cash')).toMatch(/^현금 \d\d%/);
    type('현금 목표 금액', '10000000');
    type('가상A 배정 참여율', '30');
    expect(text('review-verdict')).toBe('목표 초과 · 현금 8,000,000원 많음');
  });

  it('현금이 모자라면 [n명 현금으로 바꾸기]로 한꺼번에 바꾸고 되돌림 (D109)', () => {
    open(data(saved({ funds: { A: 'cash', B: 'inKind', C: 'inKind' }, targetCash: 100_000_000 })));
    const funds = () => ['A', 'B', 'C'].map((x) => {
      reveal(`가상${x} 지급구분`);
      return (screen.getByLabelText(`가상${x} 지급구분`) as HTMLSelectElement).value;
    });
    expect([funds(), text('review-verdict')]).toEqual([['cash', 'inKind', 'inKind'], '목표 미달 · 현금 40,000,000원 부족']);
    const button = within(screen.getByTestId('plan-to-cash')).getByRole('button', { name: /명 현금으로 바꾸기$/ });
    const n = Number(button.textContent![0]);
    fireEvent.click(button);
    expect(text('review-verdict')).toMatch(/^목표 달성/);
    expect(funds().filter((x) => x === 'cash')).toHaveLength(1 + n);
    expect(text('include-change')).toMatch(new RegExp(`^${n}명 현금으로 바꿈 · 함께 바뀜: .*되돌리기$`));
    expect(screen.queryByTestId('plan-to-cash')).toBeNull();
    click('되돌리기');
    expect([funds(), text('review-verdict'), screen.queryByTestId('include-change')]).toEqual([['cash', 'inKind', 'inKind'], '목표 미달 · 현금 40,000,000원 부족', null]);
  });

  it('자동 값도 한 자리씩 지우고 고침: 지우는 중에는 오류도 다시 배정도 없음, 비우고 벗어나면 자동 (D110)', () => {
    open(data(saved({ plan: { method: 'target', order: 'even' }, minRate: 10 })));
    const cell = () => screen.getByLabelText('가상A 배정 참여율') as HTMLInputElement;
    const write = (value: string) => fireEvent.change(cell(), { target: { value } });
    const others = () => [text('pick-B'), text('pick-C')];
    act(() => cell().focus());
    const at27 = others();
    for (const x of ['27.7', '27.', '27', '2', '']) {
      write(x);
      expect([cell().value, others(), screen.queryByTestId('fixed-errors')]).toEqual([x, at27, null]);
    }
    // 새 값: '4'(최소 미만)는 아직, '45'부터 반영해 나머지를 다시 나눔
    write('4');
    expect([cell().value, others()]).toEqual(['4', at27]);
    write('45');
    expect([cell().value, text('pick-A')]).toEqual(['45', '직접45%']);
    expect(others()).not.toEqual(at27);
    // 최소 미만에서 끝내면 그때 오류
    write('4');
    fireEvent.keyDown(cell(), { key: 'Enter' });
    expect([cell().value, text('fixed-error-A')]).toEqual(['4', '최소 10%']);
    write('');
    expect(cell().value).toBe('');
    fireEvent.blur(cell());
    expect([cell().value, others(), screen.queryByTestId('fixed-errors')]).toEqual(['27.77', ['27.77%', '27.77%'], null]);
    // 고치지 않고 벗어나면 자동 그대로
    act(() => cell().focus());
    fireEvent.blur(cell());
    expect(screen.queryByTestId('by-A')).toBeNull();
  });

  it('최소 인원: 몇 명이 몇 %인지 보이고, 누르면 그 구성으로, 되돌리기 (D110)', () => {
    open(data(saved({ targetCash: 100_000_000, plan: { method: 'target', order: 'even' }, fixedRates: { B: 20 } })));
    expect(text('fewest')).toMatch(/^목표를 채우는 최소 인원 2명.*가상C (100|99\.\d+)% · 가상A 46\.\d+%최소 인원으로 바꾸기$/);
    const before = ['A', 'B', 'C'].map((id) => text(`pick-${id}`));
    click('최소 인원으로 바꾸기');
    expect(text('include-change')).toMatch(/^최소 인원 2명으로 바꿈 · 함께 바뀜: .*가상B 빠짐/);
    expect([text('pick-C'), screen.queryByRole('button', { name: '최소 인원으로 바꾸기' })]).toEqual([expect.stringMatching(/^(100|99\.\d+)%$/), null]);
    expect([text('fewest'), (screen.getByLabelText('올리는 순서') as HTMLSelectElement).value]).toEqual([expect.stringContaining('지금 배정이 최소 인원'), 'few']);
    click('되돌리기');
    expect(['A', 'B', 'C'].map((id) => text(`pick-${id}`))).toEqual(before);
    type('현금 목표 금액', '900000000'); // 모두 넣어도 모자라면 없음
    expect(screen.queryByTestId('fewest')).toBeNull();
  });

  it('참여율 숫자가 곧 입력칸: 자동 값이 그대로 보이고, 넣으면 직접, 비우면 다시 자동 (D109)', () => {
    open(data(saved({ plan: { method: 'target', order: 'even' } })));
    const cell = () => screen.getByLabelText('가상A 배정 참여율') as HTMLInputElement;
    expect([cell().value, screen.queryByTestId('by-A')]).toEqual(['27.77', null]);
    const before = cell();
    type('가상A 배정 참여율', '30');
    expect([cell().value, text('pick-A'), text('by-A'), cell() === before]).toEqual(['30', '직접30%', '직접 넣음', true]);
    type('가상A 배정 참여율', '');
    expect([cell().value, text('pick-A')]).toEqual(['27.77', '27.77%']);
  });

  it('하단 바에서 저장하고 과제 만들기. 직접 넣은 값에 오류가 있으면 만들기만 막음', () => {
    open(data(saved()));
    const bar = within(screen.getByRole('region', { name: '배정 금액 요약 바' }));
    const make = () => bar.getByRole('button', { name: '이 구성으로 과제 만들기' }) as HTMLButtonElement;
    fireEvent.click(bar.getByRole('button', { name: '변경 저장' }));
    expect(bar.getByRole('status').textContent).toContain('저장함: 신규');
    expect(make().disabled).toBe(false);
    type('가상B 배정 참여율', '95');
    expect(make().disabled).toBe(true);
    expect(screen.queryByTestId('review-verdict')).toBeNull();
  });

  it('현금은 파랑, 현물은 보라. 주황은 주의에만', () => {
    open(data(saved({ funds: { A: 'cash', B: 'inKind', C: 'cash' } })));
    const cls = (name: string) => {
      reveal(`${name} 지급구분`);
      return screen.getByLabelText(`${name} 지급구분`).className;
    };
    expect([cls('가상A').includes('blue'), cls('가상B').includes('purple'), cls('가상B').includes('orange')]).toEqual([true, true, false]);
  });
});

describe('배정에 넣기·빼기와 지급구분 (D104)', () => {
  const EVEN: CapacityScenario['plan'] = { method: 'target', order: 'even' };
  /** 배정된 사람 칸에 있는 줄 */
  const picked = () =>
    within(screen.getByRole('region', { name: '배정된 사람' }))
      .queryAllByTestId(/^review-/)
      .map((x) => x.dataset.testid!.slice(7))
      .sort();

  it('고르게 나눠서: 자동으로 배정한 사람마다 참여율·금액·연봉을 표시. 연봉은 가린 채 시작', () => {
    open(data(saved({ plan: EVEN })));
    expect([picked(), text('pick-A'), text('pick-B'), text('pick-C')]).toEqual([['A', 'B', 'C'], '27.77%', '27.77%', '27.77%']);
    // 가린 동안에는 연봉 줄이 없음 (D109)
    expect([screen.queryByTestId('annual-A'), document.body.innerHTML.includes('60,000,000')]).toEqual([null, false]);
    click('연봉 모두 보기');
    expect([text('annual-A'), text('amount-A')]).toEqual(['연봉 60,000,000', expect.stringMatching(/^16,66\d,\d{3}원$/)]);
    click('연봉 모두 가리기');
  });

  it('줄이나 [+ 넣기]를 누르면 배정된 사람으로 옮겨 가고 같은 폭으로 다시 나눔. [✕ 빼기]로 뺌, 저장', () => {
    // 가상B·C만 필요 인원, 더 넣지 않음 → 가상A는 아래 묶음
    open(data(saved({ plan: { ...EVEN, noExtra: true }, staffing: { kind: 'roles', member: { count: 2, minRate: 10 } }, funds: { A: 'cash', B: 'cash', C: 'cash' } })));
    const rest = ['A', 'B', 'C'].find((x) => !picked().includes(x))!;
    expect(picked()).toHaveLength(2);
    fireEvent.click(screen.getByTestId(`now-${rest}`));
    // 필요 인원이 2명이어도 이미 배정된 사람이 빠지지 않고 셋이 같은 참여율
    expect([picked(), new Set(['A', 'B', 'C'].map((x) => text(`pick-${x}`))).size]).toEqual([['A', 'B', 'C'], 1]);
    click(`가상${rest} 배정에서 빼기`);
    expect([picked().length, picked().includes(rest), text(`review-${rest}`)!.includes('직접 뺌')]).toEqual([2, false, true]);
    click(`가상${rest} 배정에 넣기`);
    expect(picked()).toHaveLength(3);
    // 고른 사람만 '직접 넣음', 함께 유지된 사람은 자동이라 표시 없음 (D108·D109)
    const others = ['A', 'B', 'C'].filter((x) => x !== rest);
    expect([text(`by-${rest}`), ...others.map((x) => screen.queryByTestId(`by-${x}`))]).toEqual(['직접 넣음', null, null]);
    click('변경 저장');
    expect([...stored()[0]!.includeIds!].sort()).toEqual(['A', 'B', 'C']);
    expect([...stored()[0]!.autoIds!].sort()).toEqual(others);
    expect(stored()[0]).not.toHaveProperty('fixedRates');
    expect(parseBackupValue(appStore.getState().dataset).ok).toBe(true);
  });

  it('넣거나 뺀 뒤: 그 줄 강조, 함께 바뀐 사람, [되돌리기]로 이전 배정 그대로. 다른 입력을 고치면 사라짐 (D108)', () => {
    open(data(saved({ plan: EVEN })));
    const rates = () => ['A', 'B', 'C'].map((x) => screen.queryByTestId(`pick-${x}`)?.textContent);
    expect([rates(), screen.queryByTestId('include-change')]).toEqual([['27.77%', '27.77%', '27.77%'], null]);
    click('가상A 배정에서 빼기');
    const after = rates();
    expect(after[0]).toBeUndefined();
    expect(text('include-change')).toBe(`가상A 뺌 · 함께 바뀜: 가상C 27.77% → ${after[2]}, 가상B 27.77% → ${after[1]}되돌리기`);
    expect([screen.getByTestId('review-A').classList.contains('flash'), screen.getByTestId('review-B').querySelector('.flash') !== null]).toEqual([true, true]);
    click('되돌리기');
    expect([rates(), screen.queryByTestId('include-change'), picked()]).toEqual([['27.77%', '27.77%', '27.77%'], null, ['A', 'B', 'C']]);
    click('가상A 배정에서 빼기');
    click('가상A 배정에 넣기');
    expect(text('include-change')).toMatch(/^가상A 넣음 \(27\.77%\) · 함께 바뀜: 가상C [\d.]+% → 27\.77%/);
    type('현금 목표 금액', '40000000');
    expect(screen.queryByTestId('include-change')).toBeNull();
  });

  it('참여율을 넣던 칸을 벗어나려고 다른 줄을 누른 것은 배정이 아님. 이름 옆 화살표는 펼치기만', () => {
    open(data(saved({ targetCash: undefined, fixedRates: { A: 30 } })));
    screen.getByLabelText('가상A 배정 참여율').focus();
    const row = screen.getByTestId('now-B');
    fireEvent.mouseDown(row);
    fireEvent.click(row);
    expect(picked()).toEqual(['A']);
    act(() => (document.activeElement as HTMLElement).blur());
    click('가상B 자세히 펼치기');
    expect(picked()).toEqual(['A']);
    fireEvent.mouseDown(row);
    fireEvent.click(row);
    expect([picked(), text('pick-B')]).toEqual([['A', 'B'], '10%']);
  });

  it('배정된 사람을 현금 → 현물로 바꿔도 그대로 배정에 남음(참여율 유지). 다시 현금으로 바꾸면 자동', () => {
    open(data(saved({ plan: EVEN })));
    fireEvent.change(screen.getByLabelText('가상A 지급구분'), { target: { value: 'inKind' } });
    expect([picked(), text('pick-A')]).toEqual([['A', 'B', 'C'], '직접27.77%']);
    expect(text('pick-B')).toBe(text('pick-C')); // 나머지는 현금 목표를 다시 고르게
    expect(screen.getByText(/가상A: 현물로 바꿈 · 참여율 27\.77%는 직접 입력으로 유지/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('가상A 지급구분'), { target: { value: 'cash' } });
    expect([text('pick-A'), text('pick-B'), text('pick-C')]).toEqual(['27.77%', '27.77%', '27.77%']);
  });

  it('바꾼 재원에도 목표가 있으면 자동으로 다시 계산', () => {
    open(data(saved({ plan: EVEN, targetInKind: 12_000_000 })));
    fireEvent.change(screen.getByLabelText('가상A 지급구분'), { target: { value: 'inKind' } });
    expect([picked(), text('pick-A')]).toEqual([['A', 'B', 'C'], '20%']);
  });

  it('자동 배정이 안 되는 까닭을 알림: 목표 없음, 목표와 지급구분이 다름', () => {
    open(data(saved({ plan: EVEN, targetCash: undefined, fixedRates: { A: 10 } })));
    expect(text('auto-why')).toContain('목표 금액이 없어 자동 배정하지 않음');
    type('현물 목표 금액', '10000000');
    expect(text('auto-why')).toBe('목표가 현물뿐이라 지급구분이 현금인 2명은 자동 배정하지 않음 · ②에 현금 목표를 넣거나 지급구분을 현물로 바꾸면 계산');
    type('현물 목표 금액', '');
    type('현금 목표 금액', '50000000');
    expect([screen.queryByTestId('auto-why'), picked()]).toEqual([null, ['A', 'B', 'C']]);
  });
});

describe('연차별 배정 금액 (D86)', () => {
  const five = (over: Partial<CapacityScenario> = {}) => {
    const s: CapacityScenario = { ...saved(), start: '2027-04-01', end: '2031-12-31', funds: { A: 'inKind' }, fixedRates: { A: 30 }, ...over };
    delete s.targetCash;
    const d = data(s);
    return { ...d, persons: d.persons.map((p) => (p.id === 'A' ? { ...p, salaryHistory: pay(70_000_000) } : p)) };
  };
  it('연차별 합계 표는 연봉을 가려도 보이고, 펼친 사람의 연차별 금액은 가림. 직접 배정이 있으면 목표 안내 없음', () => {
    open(five());
    click(YEARS_OPEN);
    expect(text('year-cost-1')).toBe('1차2027-04~2027-12 (9개월)0원15,750,000원15,750,000원');
    expect(text('year-cost-5')).toBe('5차2031-01~2031-12 (12개월)0원21,000,000원21,000,000원');
    expect(text('year-cost-total')).toBe('총합57개월0원99,750,000원99,750,000원');
    expect(text('year-cost-note')).toBe('연봉은 연차마다 같다고 보고 계산');
    expect(screen.queryByTestId('review-no-target')).toBeNull();
    // 배정이 없는 사람도 펼칠 수 있지만 연차별 배정은 없음 (D100)
    click('가상B 자세히 펼치기');
    expect(screen.queryByTestId('person-year-B-1')).toBeNull();
    click('가상B 자세히 접기');
    click('가상A 자세히 펼치기');
    expect(text('person-year-A-1')).toBe('1차2027-04~2027-129개월30%금액 가림●●●●●●');
    click('가상A 연차별 금액 보기');
    expect([text('person-year-A-1'), text('person-year-A-2'), text('person-year-A-total')]).toEqual(['1차2027-04~2027-129개월30%15,750,000원', '2차2028-01~2028-1212개월30%21,000,000원', '합계99,750,000원']);
    click('연봉 모두 가리기');
    expect(text('person-year-A-total')).toBe('합계금액 가림●●●●●●');
    click('가상A 자세히 접기');
    expect(screen.queryByTestId('person-year-A-1')).toBeNull();
    type('가상A 배정 참여율', '');
    expect(screen.getByTestId('review-no-target')).toBeTruthy();
  });
  it("'연차별' 목표: 펼치면 연차마다 다른 참여율", () => {
    open(five({ fixedRates: {}, end: '2028-12-31', personIds: ['A'], targetInKind: 29_750_000, targetByYear: { 1: { inKind: 15_750_000 }, 2: { inKind: 14_000_000 } } }));
    click('가상A 자세히 펼치기');
    click('연봉 모두 보기');
    expect([text('person-year-A-1'), text('person-year-A-2'), text('person-year-A-total')]).toEqual(['1차2027-04~2027-129개월30%15,750,000원', '2차2028-01~2028-1212개월20%14,000,000원', '합계29,750,000원']);
    click(YEARS_OPEN);
    expect(text('year-cost-total')).toContain('29,750,000원');
  });
});

describe('이전 검토안', () => {
  const v8 = () => {
    const { ...old } = data({ ...saved({ margin: { personCap: 90 } }), maxRates: { A: 30 } } as CapacityScenario);
    const r = parseBackupValue({ ...old, version: 8 });
    if (!r.ok) throw new Error(r.errors.join());
    return r.data;
  };
  const NOTICE = '이전 버전의 사람별 상한 값은 지원하지 않아 지웠습니다';

  it('처음 열 때 한 번 안내, 1인 상한은 저장한 90% 그대로, 배정 참여율은 직접 넣은 값이 아님', () => {
    open(v8());
    expect(text('caps-removed')).toBe(NOTICE);
    expect((screen.getByLabelText('1인 참여율 상한') as HTMLInputElement).value).toBe('90');
    expect([stored()[0]!.fixedRates, text('pick-A')]).toEqual([undefined, expect.not.stringContaining('직접')]);
    expect(stored()[0]).not.toHaveProperty('capsRemoved');
    click('신규 열기');
    expect(screen.queryByTestId('caps-removed')).toBeNull();
  });

  it('월별 금액 보기에서 열어도 같은 안내', () => {
    act(() => appStore.getState().replaceDataset(v8()));
    render(<CapacityPage />);
    click('신규 열기');
    expect(screen.getByRole('status').textContent).toContain(NOTICE);
  });
});
