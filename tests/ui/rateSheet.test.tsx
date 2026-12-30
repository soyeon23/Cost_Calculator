// @vitest-environment jsdom
/** 참여율 현황 표 (D61, 개편 4차 G2 · D66). 이름·금액은 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assignment, CapacityScenario, Dataset } from '../../src/domain/types';
import { PersonPanel } from '../../src/ui/panels/PersonPanel';
import { openSalaryRecord } from '../../src/engine/estimate';
import { appStore } from '../../src/store';
import { navStore } from '../../src/ui/nav';
import { RateSheetPage } from '../../src/ui/sheet/RateSheetPage';
import { sinceText } from '../../src/ui/sheet/screen';
import { assignment, dataset, external, person, project, salary } from '../engine/fixtures';
import { appendixData } from '../engine/rateFixture';

const YEARS = [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-12' },
];
const SPAN = '2025-04~2027-12';
const current = () => appStore.getState().dataset;
/** 총 사업기간 참여율 하나 */
const asg = (projectId: string, rate: number | null, extra: Partial<Assignment> = {}) => assignment({ personId: 'a', projectId, start: '2025-04', end: '2027-12', rate, autoSpan: true, ...extra });
const base = (over: Partial<Dataset> = {}) =>
  dataset({
    persons: [person({ id: 'a', name: '가상A', salaryHistory: [openSalaryRecord(48_000_000)] }), person({ id: 'b', name: '가상B', salaryHistory: [openSalaryRecord(36_000_000)] })],
    projects: [project({ id: 'x', name: '과제X', periods: YEARS }), project({ id: 'y', name: '과제Y', periods: YEARS })],
    ...over,
  });
const byYear = () => [
  assignment({ id: 'q1', personId: 'a', projectId: 'x', start: '2025-04', end: '2025-12', rate: 30 }),
  assignment({ id: 'q2', personId: 'a', projectId: 'x', start: '2026-01', end: '2027-12', rate: 50 }),
];
const open = (d: Dataset, sheet: Partial<ReturnType<typeof navStore.getState>['sheet']> = {}) => {
  act(() => {
    appStore.getState().replaceDataset(d);
    navStore.setState({ sheet: { shown: [], ...sheet } });
  });
  render(<RateSheetPage />);
};
const heads = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
const text = (id: string) => screen.getByTestId(id).textContent;
/** 보이는 사람 줄의 순서 */
const rowIds = () => screen.queryAllByTestId(/^sheet-row-/).map((r) => r.dataset.testid!.replace('sheet-row-', ''));
/** 사람별 금액은 연봉과 함께 가려져 있으므로 값을 확인할 때 모두 보기 (D71) */
const showAll = () => act(() => navStore.getState().setShowSecrets(true));
const setDate = (v: string) => {
  const el = screen.getByLabelText('기준 시점');
  fireEvent.change(el, { target: { value: v } });
  fireEvent.blur(el);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23) });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ tab: 'sheet', panel: undefined, assign: undefined, showSecrets: false });
});
afterEach(async () => {
  cleanup();
  await act(() => appStore.getState().setSettlement(false));
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('가정 포함 보기 (D80)', () => {
  const withA = (): Dataset => ({
    ...appendixData(),
    capacityScenarios: [{ id: 'sa', name: '신규A', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-23T09:00', assumed: [{ personId: 'E', role: 'PI', rate: 30, fund: 'inKind' }, { personId: 'C', role: 'member', rate: 20, fund: 'inKind' }] }],
  });
  const toggle = () => screen.getByRole('checkbox', { name: /가정 포함 보기/ }) as HTMLInputElement;

  // 화면을 여러 번 그리는 느린 테스트라, 여러 묶음을 동시에 돌리면 기본 5초를 넘을 수 있음
  it('기본 꺼짐. 켜면 읽기 전용 (가정) 열과 합계·잔여·3책5공에 반영, 시작 전이면 안내, 끄면 그대로', { timeout: 20_000 }, () => {
    open(withA());
    const saved = current();
    expect(toggle().checked).toBe(false);
    expect(heads().join()).not.toContain('(가정)');
    fireEvent.click(toggle());
    expect(heads().join()).toContain('(가정) 신규A시작 전2027-01~2027-12');
    expect(text('total-E')).toBe('0%'); // 기준 시점 2026-12-23에는 시작 전
    expect(text('left-E')).toBe('100%→ 1월부터 70%'); // 가정도 앞으로 줄어드는 잔여에 반영 (D101)
    expect(text('sheet-assumed')).toContain('기준 시점(2026-12-23)에 시작 전인 가정 1건은 합계에 없음');
    fireEvent.click(screen.getByRole('button', { name: '2027-01-01 기준으로 보기' }));
    expect(text('sheet-assumed')).toBe('가정 포함: 신규A(2027-01~12) · 실제 배정은 그대로');
    expect([text('total-E'), text('left-E'), text('limit-E')]).toEqual(['30%', '70%', '책임 1/3 · 참여 1/5']);
    expect([text('total-C'), text('left-C'), text('total-B')]).toEqual(['38%', '62%', '40%']);
    expect(text('assumed-sa-E')).toBe('연구책임자현물30%');
    expect(text('assumed-sa-B')).toBe('·');
    expect(within(screen.getByTestId('assumed-sa-E')).queryByRole('textbox')).toBeNull();
    fireEvent.click(toggle());
    expect(text('total-E')).toBe('0%');
    expect(current()).toBe(saved); // 보기만 바뀌고 데이터는 그대로
  });

  it('켜진 가정이 없으면 스위치 없음', () => {
    open(appendixData(), { assumed: true });
    expect(screen.queryByRole('checkbox', { name: /가정 포함 보기/ })).toBeNull();
    expect(screen.queryByTestId('sheet-assumed')).toBeNull();
  });
});

describe('앞으로 줄어드는 잔여 (D101)', () => {
  /** 가상A: 지금 과제 없음, 2027-03부터 80%. 가상B: 지금 40%, 2027-03부터 50% 더, 2027-06부터 20% 더(초과) */
  const later = (): Dataset => {
    const from = (start: string) => [{ year: 1, start, end: '2027-12' }];
    return base({
      projects: [project({ id: 'x', name: '과제X', periods: YEARS }), project({ id: 'y', name: '과제Y', periods: from('2027-03') }), project({ id: 'z', name: '과제Z', periods: from('2027-06-16') })],
      assignments: [
        asg('y', 80, { id: '1', start: '2027-03' }),
        asg('x', 40, { id: '2', personId: 'b' }),
        asg('y', 50, { id: '3', personId: 'b', start: '2027-03' }),
        asg('z', 20, { id: '4', personId: 'b', start: '2027-06-16' }),
      ],
    });
  };
  it("'100% → 3월부터 20%', 더 낮아지면 최저도, 막대의 진한 몫은 가장 낮은 값. 까닭은 설명에", () => {
    open(later());
    expect(text('left-a')).toBe('100%→ 3월부터 20%');
    expect(text('left-b')).toBe('60%→ 3월부터 10% · 최저 -10%');
    expect(screen.getByTestId('later-a').className).toContain('text-orange-700');
    expect(screen.getByTestId('later-b').className).toContain('text-red-700'); // 앞으로 상한을 넘음
    expect((screen.getByTestId('left-a').querySelector('[data-fill-later]') as HTMLElement).style.width).toBe('20%');
    act(() => screen.getByTestId('later-b').focus());
    expect(screen.getByRole('tooltip').textContent).toBe('앞으로의 잔여 (이미 넣은 과제 기준)\n2027-03-01부터 10% (과제Y 0% → 50%)\n2027-06-16부터 -10% (과제Z 0% → 20%)\n2028-01-01부터 100% (과제X 40% → 0%, 과제Y 50% → 0%, 과제Z 20% → 0%)');
  });
  it('요약 카드와 금액도 앞으로의 값을 함께. 연봉을 가리면 사람별 금액은 없음', () => {
    open(later());
    expect(text('card-left')).toBe('잔여 합 · 재직 2명 기준약 1.6명분 160%가장 빠듯할 때 약 0.2명분?');
    expect(text('card-amount')).toContain('69,600,000원가장 빠듯할 때 9,600,000원');
    const tips = screen.getAllByRole('button', { name: '가장 빠듯할 때 설명' });
    expect(tips).toHaveLength(2);
    act(() => tips[1]!.focus());
    expect(screen.getByRole('tooltip').textContent).toBe('사람마다 잔여가 가장 낮아지는 때를 더한 보수적인 값');
    expect(screen.queryByTestId('later-amount-a')).toBeNull();
    showAll();
    expect([text('left-amount-a'), text('left-amount-b')]).toEqual(['48,000,000→ 9,600,000', '21,600,000→ 0']);
  });
  it('지금 잔여가 같으면 줄어드는 사람이 아래. 줄어들지 않으면(늘기만 하면) 표시 없음', () => {
    const d = later();
    open({ ...d, assignments: d.assignments.filter((a) => a.personId === 'a') });
    expect(rowIds()).toEqual(['b', 'a']);
    expect(text('left-b')).toBe('100%');
    setDate('2027-06');
    expect(text('left-a')).toBe('20%'); // 과제Y가 끝나면 늘어남
  });
  it('기준 시점에서 12개월 뒤는 연도까지, 달 중간이면 날짜까지', () => {
    expect(['2027-03-01', '2027-06-16', '2027-12-01', '2028-01-01', '2028-02-10'].map((x) => sinceText(x, '2026-12-23'))).toEqual(['3월부터', '6월 16일부터', '2027-12부터', '2028-01부터', '2028-02-10부터']);
  });
});

describe("'연구 인력' 체크와 연구 인력만 보기 (D102)", () => {
  /** 이사·수석은 과제 이력이 없음 */
  const staff = (off: string[] = []): Dataset =>
    base({
      persons: [
        person({ id: 'a', name: '가상A', position: '이사' }),
        person({ id: 'b', name: '가상B', position: '영업팀장' }),
        person({ id: 'c', name: '가상C', position: '생산팀장' }),
        person({ id: 'e', name: '가상E', position: '수석' }),
      ].map((p) => (off.includes(p.id) ? { ...p, researcher: false as const } : p)),
      assignments: [asg('x', 30, { personId: 'c' })],
    });
  const box = () => within(screen.getByTestId('sheet-research')).getByRole('checkbox') as HTMLInputElement;
  const offIds = () => appStore.getState().dataset.persons.filter((p) => p.researcher === false).map((p) => p.id);
  const more = (name: string, item: string) => {
    fireEvent.click(screen.getByRole('button', { name: `${name} 정보 수정·퇴사·삭제` }));
    fireEvent.click(screen.getByRole('menuitem', { name: item }));
  };

  it('직급·과제 이력과 관계없이 끈 사람만 표·요약·합계 줄에서 빠짐 (이력 없는 이사·수석은 남음, 과제가 있어도 끄면 빠짐)', () => {
    open(staff(['b', 'c']));
    expect([box().checked, rowIds()]).toEqual([false, ['a', 'b', 'e', 'c']]);
    fireEvent.click(box());
    expect(rowIds()).toEqual(['a', 'e']);
    expect(text('sheet-research')).toContain('연구 인력만 보기 · 2명 숨김');
    expect(text('card-left')).toContain('재직 2명 기준약 2.0명분');
    expect(text('sheet-summary')).toContain('연구 인력 2명');
    act(() => screen.getByRole('button', { name: '연구 인력만 보기 설명' }).focus());
    expect(screen.getByRole('tooltip').textContent).toContain('끈 사람 2명: 가상B, 가상C');
  });
  it("처음에는 전원 켬이라 거를 것이 없음. '⋯'에서 끄면 쓸 수 있고, 다시 켜거나 되돌릴 수 있음", () => {
    open(staff());
    expect([box().disabled, offIds()]).toEqual([true, []]);
    more('가상B', '연구 인력 끄기');
    expect([box().disabled, offIds()]).toEqual([false, ['b']]);
    fireEvent.click(box());
    expect(rowIds()).toEqual(['a', 'e', 'c']);
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    expect([offIds(), rowIds()]).toEqual([[], ['a', 'b', 'e', 'c']]);
    more('가상B', '연구 인력 끄기');
    fireEvent.click(box()); // 켜 둔 '연구 인력만 보기'를 끔
    more('가상B', '연구 인력 켜기');
    expect(appStore.getState().dataset.persons.some((p) => 'researcher' in p)).toBe(false);
  });
  it('여러 명을 골라 한꺼번에 끄고 켬', () => {
    open(staff());
    for (const n of ['가상B', '가상C']) fireEvent.click(screen.getByLabelText(`${n} 선택`));
    const bar = () => within(screen.getByTestId('sheet-picked'));
    const button = (name: string) => bar().getByRole('button', { name }) as HTMLButtonElement;
    expect(button('연구 인력 켜기').disabled).toBe(true);
    fireEvent.click(button('연구 인력 끄기'));
    expect(offIds()).toEqual(['b', 'c']);
    fireEvent.click(button('연구 인력 켜기'));
    expect(offIds()).toEqual([]);
  });
  it('다른 화면에서 끈 사람으로 이동하면 거르기가 풀림', () => {
    open(staff(['b']), { researchOnly: true });
    expect(rowIds()).not.toContain('b');
    act(() => navStore.getState().focus({ kind: 'row', personId: 'b' }));
    expect(rowIds()).toContain('b');
  });
});

describe('부록 8명 (기준 시점 2026-12-23)', () => {
  it('합계 · 잔여 · 3책5공 · 추가 가능 인건비 · 상태', () => {
    open(appendixData());
    showAll();
    expect(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((id) => [text(`total-${id}`), text(`left-${id}`)])).toEqual([
      ['99%', '1%'], ['40%', '60%'], ['18%', '82%'], ['77%', '23%'], ['0%', '100%'], ['75%', '25%'], ['60%', '40%'], ['30%', '70%'],
    ]);
    expect(text('left-amount-B')).toBe('28,800,000');
    expect(text('left-amount-A')).toBe('연봉 미입력');
    expect(['D', 'G', 'H'].map((id) => text(`limit-${id}`))).toEqual(['책임 0/3 · 참여 2/5', '책임 0/3 · 참여 5/5', '책임 3/3 · 참여 3/5']);
    // 상한까지 하나 남았거나 닿은 쪽만 색 (D82)
    const colored = (id: string) => [...screen.getByTestId(`limit-${id}`).querySelectorAll('.text-orange-700')].map((x) => x.textContent);
    expect([colored('D'), colored('G'), colored('H')]).toEqual([[], ['참여 5/5'], ['책임 3/3']]);
    act(() => within(screen.getByTestId('limit-G')).getByRole('button').focus());
    expect(screen.getByRole('tooltip').textContent).toBe('동시수행 5개 · 새 과제에 참여할 수 없음');
    // 상태는 예외만
    expect([text('state-A'), text('state-D'), text('state-E')]).toEqual(['연차별 확인 권장', '', '미배정']);
  });

  it('합계 줄: 잔여 합(인원 환산), 연봉을 보일 때 연봉 있는 인원 · 금액 합', () => {
    open(appendixData());
    expect(text('sheet-summary')).toContain('합계 8명');
    expect(text('sum-left')).toBe('401%약 4.0명분');
    expect(screen.queryByTestId('sum-amount')).toBeNull();
    showAll();
    expect([text('sum-salary'), text('sum-amount')]).toEqual(['연봉 있음 1명', '28,800,000']);
  });

  it('요약 카드 4개: 값, 누르면 해당 인원만, 다시 누르면 전체 (D82)', () => {
    open(appendixData());
    expect(['left', 'amount', 'low', 'noSalary'].map((k) => text(`card-${k}`))).toEqual([
      '잔여 합 · 동시수행 상한 1명의 40% 포함 (새 과제 불가)약 4.0명분 401%',
      '추가 가능 인건비 (연간) · 연봉 있는 1명 기준28,800,000원',
      '잔여 5% 이하 인원1명',
      '연봉 미입력 인원 · 잔여 341%는 금액에서 제외7명',
    ]);
    const card = (k: string) => screen.getByTestId(`card-${k}`);
    fireEvent.click(card('low'));
    expect([rowIds(), within(card('low')).getByRole('button', { name: '잔여 5% 이하 인원' }).getAttribute('aria-pressed'), text('sheet-filter')]).toEqual([['A'], 'true', '잔여 5% 이하 1명만 표시 전체 보기']);
    expect(text('sheet-summary')).toContain('전체 합계 8명'); // 거르는 중에도 전체 합계
    fireEvent.click(card('amount'));
    expect(rowIds()).toEqual(['B']);
    expect(document.body.innerHTML).not.toContain('48,000,000');
    fireEvent.click(card('amount'));
    expect(screen.queryByTestId('sheet-filter')).toBeNull();
    // '잔여 합'은 거를 대상이 없어 누를 수 없음. 빨강은 초과에만
    // '잔여 합'은 누를 것이 없고, 나머지는 이름이 단추 (카드 안의 (?)와 겹치지 않게, D102)
    expect(['left', 'amount'].map((k) => within(card(k)).queryAllByRole('button').filter((b) => b.hasAttribute('aria-pressed')).length)).toEqual([0, 1]);
    expect(card('noSalary').innerHTML).toContain('text-orange-700');
    expect(screen.getByRole('group', { name: '요약' }).innerHTML).not.toContain('red');
  });

  it("'잔여 5% 이하 인원'은 연봉 유무와 관계없이 재직 인원 전체에서 셈. 두 번 그려도(StrictMode) 같음", () => {
    const people = ['a', 'b', 'c', 'd', 'e'].map((id) => person({ id, name: id, salaryHistory: id === 'd' ? [openSalaryRecord(48_000_000)] : [], ...(id === 'e' ? { resignDate: '2026-11-30' } : {}) }));
    const rates = { a: 99, b: 99, c: 99.33, d: 97, e: 100 };
    act(() => {
      appStore.getState().replaceDataset(base({ persons: people, assignments: Object.entries(rates).map(([personId, r]) => asg('x', r, { id: personId, personId })) }));
      navStore.setState({ sheet: { shown: [] } });
    });
    render(
      <StrictMode>
        <RateSheetPage />
      </StrictMode>,
    );
    expect(['a', 'b', 'c', 'd'].map((id) => text(`left-${id}`))).toEqual(['1%', '1%', '0.67%', '3%']);
    expect(text('card-low')).toBe('잔여 5% 이하 인원4명');
    fireEvent.click(screen.getByTestId('card-low'));
    expect(rowIds()).toEqual(['d', 'a', 'b', 'c']); // 퇴사한 e는 제외
  });

  it('잔여 막대는 잔여 숫자의 오른쪽. 연구책임자 아이콘은 뜻을 한 줄로 설명하고 방향키 이동을 막지 않음', () => {
    open(base({ assignments: [asg('x', 30, { role: 'PI' })] }));
    const [num, bar] = [...screen.getByTestId('left-a').querySelector('span')!.children];
    expect([num!.textContent, bar!.querySelector('[data-fill]') !== null]).toEqual(['70%', true]);
    const icon = screen.getByRole('button', { name: '연구책임자' });
    fireEvent.mouseEnter(icon);
    expect(screen.getByRole('tooltip').textContent).toBe('연구책임자 · 이 과제의 책임을 맡은 사람');
    fireEvent.mouseLeave(icon);
    act(() => rate('가상A', '과제Y').focus());
    fireEvent.keyDown(rate('가상A', '과제Y'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(rate('가상A', '과제X'));
  });

  it("'연봉 미입력' 카드: 가린 상태에서도 연봉 칸이 나오고, 넣는 즉시 목록에서 빠짐", () => {
    open(appendixData());
    expect(heads()).not.toContain('연봉');
    fireEvent.click(screen.getByTestId('card-noSalary'));
    expect(heads()).toContain('연봉');
    expect(rowIds()).toHaveLength(7);
    type(field('가상A 연봉'), '51,000,000');
    expect(rowIds()).toHaveLength(6);
    expect(document.body.innerHTML).not.toContain('51,000,000');
    expect(text('card-noSalary')).toContain('6명');
  });

  it('기본은 잔여 큰 순, 열 머리를 누르면 정렬·다시 누르면 반대. 잔여 5% 이하 행은 연한 주황 (D82)', () => {
    open(appendixData());
    expect(rowIds()).toEqual(['E', 'C', 'H', 'B', 'G', 'F', 'D', 'A']);
    expect(screen.getByTestId('sheet-row-A').className).toContain('bg-orange-50');
    expect(screen.getByTestId('sheet-row-D').className).not.toContain('bg-orange-50');
    const press = (name: string) => fireEvent.click(within(screen.getAllByRole('columnheader').find((h) => h.textContent!.startsWith(name))!).getByRole('button'));
    press('이름');
    expect(rowIds()).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    press('이름');
    expect(rowIds()[0]).toBe('H');
    press('합계');
    expect([rowIds()[0], screen.getAllByRole('columnheader').find((h) => h.textContent === '합계')!.getAttribute('aria-sort')]).toEqual(['A', 'descending']);
    // 연봉으로 정렬한 채 가리면 순서로 짐작할 수 없게 기본 순서로
    showAll();
    press('연봉');
    expect(rowIds()[0]).toBe('B');
    act(() => navStore.getState().setShowSecrets(false));
    expect(rowIds()[0]).toBe('E');
  });

  it('상태 색: 80% 미만 없음, 80~99% 주황, 정확히 100% 진한 회색 테두리, 초과 빨강 (D82)', () => {
    open(base({ persons: ['a', 'b', 'c', 'd'].map((id) => person({ id, name: id })), assignments: [79.99, 80, 100].map((r, i) => asg('x', r, { id: `t${i}`, personId: 'abc'[i]! })).concat(asg('x', 60, { id: 't3', personId: 'd' }), asg('y', 41, { id: 't4', personId: 'd' })) }));
    expect(['a', 'b', 'c', 'd'].map((id) => screen.getByTestId(`total-${id}`).dataset.tone)).toEqual(['normal', 'warn', 'full', 'over']);
    expect(screen.getByTestId('total-c').innerHTML).not.toMatch(/brand|green/);
    expect((screen.getByTestId('left-b').querySelector('[data-fill]') as HTMLElement).style.width).toBe('20%');
  });

  it('값을 고쳐도 줄이 옮겨 다니지 않고, [다시 정렬]을 누르면 새 순서로', () => {
    open(appendixData());
    const projectY = current().projects.find((p) => p.name === '과제Y')!;
    type(rate('가상E', projectY.name), '95');
    expect(rowIds()[0]).toBe('E');
    fireEvent.click(screen.getByRole('button', { name: '다시 정렬' }));
    expect([rowIds()[0], screen.queryByRole('button', { name: '다시 정렬' })]).toEqual(['C', null]);
  });

  it('기준 시점을 바꾸면 그날 진행 중인 과제만: 과제Y가 끝난 2027-09. 읽을 수 없으면 오늘', () => {
    open(appendixData());
    setDate('202709');
    expect(text('sheet-note')).toContain('2027-09-01');
    expect(['A', 'B', 'C', 'G'].map((id) => text(`left-${id}`))).toEqual(['36%', '70%', '100%', '50%']);
    expect(heads().some((h) => h!.startsWith('과제Y'))).toBe(false);
    fireEvent.click(screen.getByLabelText('끝난 과제 1개 보기'));
    expect(heads()).toContain('과제Y종료2025-09~2027-08');
    setDate('가나다');
    expect(text('sheet-note')).toContain('2026-12-23');
    fireEvent.click(screen.getByRole('button', { name: '오늘로' }));
    expect(field('기준 시점').value).toBe('2026-12-23');
  });
});

describe('표 보기', () => {
  it('열: 이름 · 연봉 · 과제마다 하나(과제명 + 사업기간) · 합계 · 잔여 · 추가 가능 인건비 · 3책5공 · 상태, 과제·열 설정', () => {
    open(base({ assignments: [asg('x', 10, { fundSource: 'cashMinistry' }), asg('y', 10, { id: 'y1' })] }));
    // 연봉을 가린 동안에는 연봉·추가 가능 인건비 열이 없음 (D82)
    expect(heads()).toEqual(['이름', `과제X${SPAN}`, `과제Y${SPAN}`, '합계', '잔여', '3책5공 ?', '상태', '메뉴']);
    showAll();
    // 연봉을 보이면 '상태'는 열 대신 이름 칸 안에, 정렬은 이름 옆 '상태'로 (D102)
    expect(heads()).toEqual(['이름 · 상태', '연봉', `과제X${SPAN}`, `과제Y${SPAN}`, '합계', '잔여', '추가 가능 인건비', '3책5공 ?', '메뉴']);
    expect(document.querySelector('[data-cell="0-0"]')!.querySelector('[data-testid^="state-"]')).not.toBeNull();
    fireEvent.change(screen.getByLabelText('과제로 거르기'), { target: { value: 'y' } });
    for (const c of ['직급', '입사일', '퇴사일', '지급구분']) fireEvent.click(screen.getByLabelText(c));
    expect(heads().slice(0, 7)).toEqual(['이름 · 상태', '직급', '입사일', '연봉', '퇴사일', '지급구분', `과제Y${SPAN}`]);
    // 잔여가 큰 가상B가 첫 줄
    expect(document.querySelector('[data-cell="0-5"]')!.textContent).toBe('-');
    expect([...document.querySelectorAll('[data-cell="1-5"] [data-fund]')].map((x) => x.textContent)).toEqual(['현금', '현물']);
  });

  it('과제 열 제목: 포커스로 전체 이름 · 과제번호 · 기간. 기간이 없는 과제도 알림', () => {
    const name = '이름이 아주 긴 가상 품질예측 인공지능 플랫폼 개발 과제';
    open(base({ projects: [project({ id: 'x', code: 'RS-0000-1', name, periods: YEARS }), project({ id: 'n', name: '기간 없음', periods: [] })] }));
    expect(heads().slice(1, 3)).toEqual([`${name}${SPAN}`, '기간 없음사업기간 없음']);
    act(() => within(screen.getAllByRole('columnheader')[1]!).getAllByRole('button')[0]!.focus());
    expect(screen.getByRole('tooltip').textContent).toContain(`${name}\n과제번호 RS-0000-1\n사업기간 ${SPAN}`);
  });

  it('사용자 예시: 과제X 51% · 과제Y 26% → 합계 77%, 잔여 23%, 11,040,000. 연봉은 가림', () => {
    open(base({ assignments: [asg('x', 51), asg('y', 26, { id: 'y1' })] }));
    expect(text('state-a')).toBe(''); // '참여 중'은 표시하지 않음 (D82)
    expect(document.body.innerHTML).not.toMatch(/48,000,000|11,040,000/);
    showAll();
    expect([text('total-a'), text('left-a'), text('left-amount-a')]).toEqual(['77%', '23%', '11,040,000']);
  });

  it("미정은 합계에 '+', 상한을 넘으면 잔여가 음수·빨강이고 월 상한 초과 표시", () => {
    open(base({ assignments: [asg('x', 50), asg('y', null, { id: 'y1' }), asg('x', 80, { id: 'b1', personId: 'b' }), asg('y', 30, { id: 'b2', personId: 'b' })] }));
    showAll();
    expect(text('total-a')).toBe('50%+');
    expect(text('state-a')).toContain('참여율 미정');
    expect(text('left-amount-a')).toBe('24,000,000미정 포함');
    expect([text('total-b'), text('left-b'), text('left-amount-b')]).toEqual(['110%', '-10%', '0']);
    expect(screen.getByTestId('total-b').innerHTML).toContain('text-red-700');
    expect(text('state-b')).toContain('월 상한 초과');
  });

  it("'연차별' 칸: 기간 가중평균과 기준일 값, 확인 권장. 누르면 배정 창", () => {
    open(base({ assignments: byYear() }));
    const cell = screen.getByRole('button', { name: /^가상A 과제X 참여율 평균 4\d(\.\d+)?%$/ });
    expect(cell.closest('td')!.textContent).toContain('연차별 · 기준일 50%');
    expect(text('total-a')).toBe('50%');
    expect(text('state-a')).toContain('연차별 확인 권장');
    fireEvent.click(cell);
    expect(navStore.getState().assign).toMatchObject({ personId: 'a', projectId: 'x' });
  });

  it('참여 기간을 따로 정한 칸은 기간을 보이고, 기준 시점에 참여하지 않으면 합계에 넣지 않음', () => {
    open(base({ assignments: [asg('x', 40, { start: '2027-03', autoSpan: undefined })] }));
    expect(rate('가상A', '과제X').closest('td')!.textContent).toContain('2027-03~2027-12');
    expect(text('total-a')).toBe('0%');
    setDate('2027-03');
    expect(text('total-a')).toBe('40%');
  });

  it('외부 과제는 합계·과제 수에 포함, 기준 시점에 퇴사한 사람은 잔여 없음 · 합계 줄에서 제외', () => {
    const d = base({ assignments: [asg('x', 40)], externalParticipations: [external({ personId: 'a', start: '2026-01', end: '2026-12', rate: 25 })] });
    open({ ...d, persons: [d.persons[0]!, { ...d.persons[1]!, resignDate: '2026-11-30' }] });
    expect(text('total-a')).toBe('65%');
    expect(screen.getByTestId('total-a').title).toBe('외부 과제 25% 포함');
    expect(text('limit-a')).toBe('책임 0/3 · 참여 2/5');
    showAll();
    expect([text('left-b'), text('left-amount-b')]).toEqual(['-', '-']);
    expect(text('sheet-summary')).toContain('합계 1명 · 1명 제외');
    expect(screen.getByTitle('입사 전·퇴사·휴직 1명 제외')).toBeTruthy();
  });

  it("연봉·사람별 금액은 열째로 숨기고 '연봉 보기' 하나로 함께 표시. ●●●·눈 아이콘 없음, 합계는 늘 표시 (D71·D82)", async () => {
    open(base()); // 가상A 48,000,000 · 가상B 36,000,000, 둘 다 참여 없음 (잔여 100%면 금액 = 연봉)
    expect([text('left-a'), screen.queryByTestId('left-amount-a')]).toEqual(['100%', null]);
    expect(document.body.innerHTML).not.toMatch(/48,000,000|36,000,000|●/);
    expect(text('card-amount')).toContain('84,000,000원');
    fireEvent.click(screen.getByRole('button', { name: '연봉 보기' }));
    expect([text('left-amount-a'), field('가상A 연봉').value]).toEqual(['48,000,000', '48,000,000']);
    expect(screen.queryByRole('button', { name: /가상A .*(보기|가리기)$/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '연봉 가리기' }));
    expect(document.body.innerHTML).not.toMatch(/48,000,000|36,000,000/);
    // 급여 정산 화면용 설정은 합계에 영향 없음
    await act(() => appStore.getState().setHideAmounts(true));
    expect(text('card-amount')).toContain('84,000,000원');
    await act(() => appStore.getState().setHideAmounts(false));
  });

  it('연봉 미입력, 항목별 연봉은 합계로', () => {
    open(base({ persons: [person({ id: 'a', name: '가상A', salaryHistory: [] }), person({ id: 'b', name: '가상B', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(30_000_000, { bonus: 5_000_000 }) }] })] }));
    showAll();
    expect([text('left-a'), text('left-amount-a'), text('left-amount-b')]).toEqual(['100%', '연봉 미입력', '35,000,000']);
  });
});

const rate = (who: string, what: string) => screen.getByLabelText(`${who} ${what} 참여율`) as HTMLInputElement;
const type = (el: HTMLElement, value: string, key = 'Enter') => {
  act(() => el.focus());
  fireEvent.change(el, { target: { value } });
  fireEvent.keyDown(el, { key });
};
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

describe('사람 칸', () => {
  it('맨 아래에 이름을 넣고 Enter로 이어서 추가, 이름만 있어도 됨', () => {
    open(base({ persons: [] }));
    type(field('사람 추가: 이름'), '가상C');
    type(field('사람 추가: 이름'), '가상D');
    expect(current().persons.map((p) => [p.name, p.hireDate, p.salaryHistory])).toEqual([['가상C', undefined, []], ['가상D', undefined, []]]);
    fireEvent.change(field('사람 추가: 이름'), { target: { value: '가상C' } });
    expect(screen.getByText('같은 이름이 있음')).toBeTruthy();
  });

  it('연봉: 보기 상태에서 고침. 비우면 연봉 미입력, 잘못된 값은 반영하지 않음', () => {
    open(base({ assignments: [asg('x', 10)] }));
    showAll();
    const el = field('가상A 연봉');
    expect(el.value).toBe('48,000,000');
    type(el, '50000000');
    expect(current().persons[0]!.salaryHistory[0]!.components.baseSalary).toBe(50_000_000);
    type(field('가상A 연봉'), '오천만');
    expect(screen.getByRole('alert').textContent).toContain('숫자(원)');
    fireEvent.keyDown(field('가상A 연봉'), { key: 'Escape' });
    type(field('가상A 연봉'), '');
    expect(current().persons[0]!.salaryHistory).toEqual([]);
    expect(text('left-amount-a')).toBe('연봉 미입력');
    expect(field('가상A 연봉').placeholder).toBe('연봉 미입력');
  });

  it('항목별·여러 건 연봉은 보기만 하고 인력 상세로', () => {
    const bonus = { effectiveFrom: '2020-01', components: salary(30_000_000, { bonus: 5_000_000 }) };
    open(base({ persons: [person({ id: 'a', name: '가상A', salaryHistory: [bonus] })] }));
    showAll();
    expect(screen.queryByRole('textbox', { name: /가상A 연봉/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '가상A 연봉: 항목별 입력 · 인력 상세에서 수정' }));
    expect(navStore.getState().panel).toEqual({ kind: 'person', id: 'a', section: 'salary' });
  });

  it('입사일·퇴사일을 고치면 자동 기간도 다시 맞추고, 한 번에 되돌림', () => {
    open(base({ assignments: [asg('x', 51)] }), { shown: ['hireDate', 'resignDate', 'position'] });
    type(field('가상A 입사일'), '20260401');
    expect(current().persons[0]!.hireDate).toBe('2026-04-01');
    expect(current().assignments[0]).toMatchObject({ start: '2026-04', end: '2027-12', autoSpan: true });
    type(field('가상A 퇴사일'), '2026-02');
    expect(screen.getByRole('alert').textContent).toBe('입사일보다 뒤여야 함');
    fireEvent.keyDown(field('가상A 퇴사일'), { key: 'Escape' });
    type(field('가상A 직급'), '책임');
    expect(current().persons[0]!.position).toBe('책임');
    ctrlZ();
    expect(current().persons[0]!.position).toBe('연구원');
  });

  it('이름을 누르면 인력 상세, 오른쪽 클릭 메뉴에도 모든 과제 배정과 정보 수정·퇴사 처리·삭제', () => {
    open(base({ assignments: [asg('x', 51)] }));
    const name = within(screen.getByTestId('sheet-row-a')).getByRole('button', { name: '가상A' });
    fireEvent.click(name);
    expect(navStore.getState().panel).toEqual({ kind: 'person', id: 'a' });
    fireEvent.contextMenu(name);
    expect(within(screen.getByRole('menu', { name: '가상A 메뉴' })).getAllByRole('menuitem').map((x) => x.textContent)).toEqual(['모든 과제 배정', '정보 수정', '퇴사 처리', '연구 인력 끄기', '삭제']);
  });
});

describe('사람 삭제·퇴사 처리 (D83)', () => {
  const scenario = (over: Partial<CapacityScenario>): CapacityScenario => ({ id: 's', name: '신규A', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-23T09:00', ...over });
  const withPlan = (over: Partial<CapacityScenario> = { assumed: [{ personId: 'a', role: 'member', rate: 20 }, { personId: 'b', role: 'member', rate: 10 }] }) =>
    base({ assignments: [asg('x', 51), asg('y', 26, { id: 'y1' }), asg('x', 10, { id: 'b1', personId: 'b' })], capacityScenarios: [scenario(over)] });
  const more = (name: string, item: string) => {
    fireEvent.click(screen.getByRole('button', { name: `${name} 정보 수정·퇴사·삭제` }));
    const menu = within(screen.getByRole('menu', { name: `${name} 메뉴` }));
    expect(menu.getAllByRole('menuitem').map((x) => x.textContent)).toEqual(['정보 수정', '퇴사 처리', '연구 인력 끄기', '삭제']);
    fireEvent.click(menu.getByRole('menuitem', { name: item }));
  };
  const dlg = (name: string) => within(screen.getByRole('dialog', { name }));

  it("줄 끝 '⋯' → 삭제: 함께 지워지는 배정·검토안과 퇴사 처리와의 차이, 삭제 뒤 합계·검토안 반영, 되돌리기로 원상 복구", () => {
    open(withPlan());
    const before = current();
    expect(text('card-left')).toContain('113%');
    more('가상A', '삭제');
    expect(text('removal-effect')).toBe("과제 2개의 참여율 배정도 함께 삭제됩니다 (과제X, 과제Y)저장된 검토안 '신규A'에서도 빠집니다 (가정으로 포함한 배정)");
    expect(text('removal-compare')).toBe('퇴사 처리 = 과거 참여 기록 유지 · 삭제 = 전부 제거');
    fireEvent.click(dlg('가상A 삭제').getByRole('button', { name: '취소' }));
    expect(current()).toBe(before);
    more('가상A', '삭제');
    fireEvent.click(dlg('가상A 삭제').getByRole('button', { name: '삭제' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect([current().persons.map((p) => p.id), saved().map((a) => a[0])]).toEqual([['b'], ['b']]);
    expect(current().capacityScenarios![0]!.assumed).toEqual([{ personId: 'b', role: 'member', rate: 10 }]);
    expect(text('card-left')).toContain('90%');
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    expect(current()).toBe(before);
    expect(text('card-left')).toContain('113%');
  });

  it('여러 명 선택 삭제: 고른 사람 수와 이름, 한 번에 되돌림. 필터로 숨은 사람은 고른 것에서 빠짐', () => {
    open(withPlan());
    const before = current();
    expect(screen.queryByTestId('sheet-picked')).toBeNull();
    fireEvent.click(field('가상A 선택'));
    expect(text('sheet-picked')).toContain('1명 선택');
    fireEvent.click(field('보이는 사람 모두 선택'));
    expect(text('sheet-picked')).toContain('2명 선택');
    act(() => navStore.getState().setSheet({ filter: 'low' })); // 해당하는 사람 없음
    expect(screen.queryByTestId('sheet-picked')).toBeNull();
    act(() => navStore.getState().setSheet({ filter: undefined }));
    fireEvent.click(screen.getByRole('button', { name: '선택한 사람 삭제' }));
    expect(screen.getByRole('dialog', { name: '2명 삭제' }).textContent).toContain('가상A, 가상B');
    expect(dlg('2명 삭제').queryByRole('button', { name: '퇴사 처리로 바꾸기' })).toBeNull();
    fireEvent.click(dlg('2명 삭제').getByRole('button', { name: '삭제' }));
    expect([current().persons, current().assignments, current().capacityScenarios![0]]).toEqual([[], [], scenario({})]); // 남은 사람이 없으면 가정에서 빠짐
    ctrlZ();
    expect(current()).toBe(before);
    expect(screen.queryByTestId('sheet-picked')).toBeNull();
  });

  it('삭제 창에서 퇴사 처리로 바꾸기: 퇴사일까지 기록은 남고 자동 기간은 줄어듦, 재직 중으로 되돌리기', () => {
    open(withPlan());
    const before = current();
    more('가상A', '삭제');
    fireEvent.click(dlg('가상A 삭제').getByRole('button', { name: '퇴사 처리로 바꾸기' }));
    const date = () => dlg('가상A 퇴사 처리').getByLabelText('퇴사일') as HTMLInputElement;
    expect(date().value).toBe('2026-12-23');
    const save = () => fireEvent.click(dlg('가상A 퇴사 처리').getByRole('button', { name: '퇴사 처리' }));
    fireEvent.change(date(), { target: { value: '2026-13' } });
    save();
    expect(dlg('가상A 퇴사 처리').getAllByRole('alert')[0]!.textContent).toContain('날짜 형식을 확인하세요');
    expect(screen.queryByTestId('resign-shrunk')).toBeNull(); // 날짜를 읽을 수 없으면 줄어드는 과제를 말하지 않음
    fireEvent.change(date(), { target: { value: '202611' } });
    expect(text('resign-shrunk')).toBe('과제 전체 기간 배정이 퇴사월까지로 줄어듭니다: 과제X, 과제Y');
    save();
    expect(current().persons[0]!.resignDate).toBe('2026-11-30');
    expect(saved().filter((a) => a[0] === 'a')).toEqual([['a', 'x', '2025-04', '2026-11', 51], ['a', 'y', '2025-04', '2026-11', 26]]);
    expect(text('state-a')).toContain('퇴사');
    more('가상A', '퇴사 처리');
    fireEvent.click(dlg('가상A 퇴사 처리').getByRole('button', { name: '재직 중으로 되돌리기' }));
    expect(current()).toEqual(before);
  });

  it("'정보 수정'은 인력 상세, 인력 상세의 삭제도 같은 확인 창과 되돌리기", () => {
    open(withPlan());
    const before = current();
    more('가상A', '정보 수정');
    expect(navStore.getState().panel).toEqual({ kind: 'person', id: 'a' });
    render(<PersonPanel personId="a" />);
    fireEvent.click(screen.getByRole('button', { name: '인력 삭제' }));
    fireEvent.click(dlg('가상A 삭제').getByRole('button', { name: '삭제' }));
    expect(current().persons.map((p) => p.id)).toEqual(['b']);
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    expect(current()).toBe(before);
  });
});

describe('칸 메뉴와 표시', () => {
  const menu = (el: HTMLElement) => {
    act(() => el.focus());
    fireEvent.contextMenu(el);
    return within(screen.getByRole('menu'));
  };
  const cellOf = (el: HTMLElement) => el.closest('td')!;

  it('급여 정산 끔: 지급구분은 현금/현물만, 현금은 요건에 맞는 재원으로 저장. 역할, 표시와 낭독 문구', () => {
    open(base({ assignments: [asg('x', 30)] }));
    const el = () => rate('가상A', '과제X');
    expect(cellOf(el()).textContent).toBe('현물');
    expect(cellOf(rate('가상A', '과제Y')).textContent).toBe(''); // 배정이 없으면 표시 없음
    const m = menu(el());
    expect(m.getAllByRole('menuitemradio').map((x) => x.textContent!.replace(/^✓/, '').trim())).toEqual(['현물', '현금', '참여연구원', '연구책임자']);
    expect(m.getByRole('menuitemradio', { name: '현물' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(m.getByRole('menuitemradio', { name: '현금' }));
    fireEvent.click(menu(el()).getByRole('menuitemradio', { name: '연구책임자' }));
    expect(current().assignments).toMatchObject([{ start: '2025-04', end: '2027-12', fundSource: 'cashMinistry', role: 'PI', autoSpan: true }]);
    expect(cellOf(el()).textContent).toBe('연구책임자현금');
    expect(document.activeElement).toBe(el()); // 메뉴를 닫으면 칸으로
    expect(document.body.innerHTML).not.toMatch(/재원 확인 필요|현금-/);
  });

  it("전문연구사업자 신고 켬: 칸 메뉴의 '현금'은 현금-전문연구사업자로 저장, 급여 정산을 끈 화면에는 '현금'으로만 (D79)", () => {
    open(base({ company: { size: 'sme', specialistRegistered: true }, assignments: [asg('x', 30)] }));
    const el = () => rate('가상A', '과제X');
    fireEvent.click(menu(el()).getByRole('menuitemradio', { name: '현금' }));
    expect(current().assignments[0]!.fundSource).toBe('cashSpecialist');
    expect(cellOf(el()).textContent).toBe('현금');
    expect(document.body.innerHTML).not.toMatch(/현금-|전문연구사업자/);
  });

  it("연차마다 지급구분이 다른 기존 배정: '지급구분 섞임' 표시, 메뉴의 하나로 맞추기(가장 긴 기간), 되돌리기 (D78)", () => {
    const rows = [asg('x', 30, { id: 'p', start: '2025-04', end: '2025-12', autoSpan: undefined }), asg('x', 30, { id: 'q', start: '2026-01', end: '2027-12', autoSpan: undefined, fundSource: 'cashMinistry' })];
    open(base({ assignments: rows }));
    const el = () => rate('가상A', '과제X');
    expect(cellOf(el()).textContent).toBe('현금현물');
    expect(screen.getByText('지급구분 섞임')).toBeTruthy();
    const m = menu(el());
    expect(m.getByText('이 과제 전체 지급구분')).toBeTruthy();
    fireEvent.click(m.getByRole('menuitem', { name: '하나로 맞추기 (현금, 가장 긴 기간 기준)' }));
    expect(current().assignments.map((a) => [a.id, a.fundSource])).toEqual([['p', 'cashMinistry'], ['q', 'cashMinistry']]);
    expect(screen.queryByText('지급구분 섞임')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    expect(current().assignments.map((a) => a.fundSource)).toEqual(['inKind', 'cashMinistry']);
  });

  it('급여 정산 켬: 세부 재원과 제안', async () => {
    await act(() => appStore.getState().setSettlement(true));
    open(base({ assignments: [asg('x', 30)] }));
    const m = menu(rate('가상A', '과제X'));
    expect(m.getByRole('menuitemradio', { name: '현물 (제안)' })).toBeTruthy();
    expect(m.queryByRole('menuitemradio', { name: '현금-전문연구사업자' })).toBeNull(); // 신고 안 함
    fireEvent.click(m.getByRole('menuitemradio', { name: '현금-신규채용' }));
    expect(current().assignments[0]!.fundSource).toBe('cashNewHire');
  });

  it('빈칸은 미정으로 참여, 배정된 칸은 미정으로 두기·이 과제 참여 빼기. 방향키로 고르고 Esc로 닫음', () => {
    open(base());
    const el = rate('가상A', '과제X');
    fireEvent.click(menu(el).getByRole('menuitem', { name: '미정으로 참여' }));
    expect(saved()).toEqual([['a', 'x', '2025-04', '2027-12', null]]);
    const m = menu(el);
    expect(m.queryByRole('menuitem', { name: '미정으로 두기' })).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' }); // 첫 항목에서 위 = 마지막 항목
    expect(document.activeElement!.textContent).toBe('이 과제 참여 빼기');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(menu(el).getByRole('menuitem', { name: '이 과제 참여 빼기' }));
    expect(saved()).toEqual([]);
  });
});

describe('붙여넣기', () => {
  const pasteInto = (el: HTMLElement, value: string) => {
    act(() => el.focus());
    return fireEvent.paste(el, { clipboardData: { getData: () => value } });
  };
  const dialog = () => within(screen.getByRole('dialog', { name: '붙여넣기 미리보기' }));

  it('여러 칸: 미리보기 → 취소하면 그대로, 반영하면 한꺼번에, 한 번에 되돌림. 연봉은 미리보기에서도 가림', () => {
    open(base());
    const before = current();
    const copied = '가상A\t50,000,000\t51\t26\n가상N\t30,000,000\t10\tabc';
    pasteInto(field('사람 추가: 이름'), copied);
    expect(dialog().getByTestId('paste-summary').textContent).toBe('바뀌는 칸 5 · 새로 만들 사람 1명 · 못 읽은 값 1');
    expect(dialog().getByText('새 사람: 가상N')).toBeTruthy();
    expect(dialog().getByTestId('paste-problems').textContent).toContain("2번째 줄 · 과제Y 'abc'");
    expect(screen.getByRole('dialog').innerHTML).not.toMatch(/50,000,000|30,000,000|48,000,000/);
    expect(dialog().queryByText(/비율로 읽기/)).toBeNull();
    fireEvent.click(dialog().getByRole('button', { name: '취소' }));
    expect(current()).toBe(before);
    pasteInto(field('사람 추가: 이름'), copied);
    fireEvent.click(dialog().getByRole('button', { name: '반영' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(current().persons.map((p) => p.name)).toEqual(['가상A', '가상B', '가상N']);
    expect(text('total-a')).toBe('77%');
    ctrlZ();
    expect(current()).toBe(before);
  });

  it('연봉만 수정 (D90): 가린 상태에서도 미리보기에 금액, 내린 사람 주황, 닫으면 다시 가림, 되돌리기 한 번에 전원 복구', () => {
    open(base({ assignments: [asg('x', 40)] }));
    const before = current();
    const paste = () => {
      fireEvent.click(screen.getByRole('button', { name: '엑셀에서 붙여넣기' }));
      fireEvent.change(dialog().getByLabelText('엑셀에서 복사한 내용'), { target: { value: '이름\t연봉\n가상A\t50,000,000\n가상B\t30,000,000\n가상Z\t10,000,000' } });
    };
    paste();
    expect(dialog().getByTestId('paste-summary').textContent).toBe('연봉만 수정 · 바뀌는 사람 2명 · 변경 없음 0명 · 찾을 수 없음 1명');
    expect(dialog().getByText('48,000,000 → 50,000,000').className).not.toContain('orange');
    expect(dialog().getByText('36,000,000 → 30,000,000 (내림)').className).toContain('text-orange-700');
    expect(dialog().getByTestId('paste-not-found').textContent).toContain('가상Z');
    fireEvent.click(dialog().getByRole('button', { name: '취소' }));
    const SALARIES = /48,000,000|36,000,000|50,000,000|30,000,000/; // 회사 합계 카드(60,000,000원)는 늘 보임
    expect(document.body.innerHTML).not.toMatch(SALARIES);
    paste();
    fireEvent.click(dialog().getByRole('button', { name: '반영' }));
    expect(document.body.innerHTML).not.toMatch(SALARIES);
    expect(current().persons.map((p) => p.salaryHistory[0]!.components.baseSalary)).toEqual([50_000_000, 30_000_000]);
    expect(current().assignments).toEqual(before.assignments);
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    expect(current()).toBe(before);
  });

  it("이름 없이 여러 줄을 붙여넣으면 막고 '이름 열이 필요합니다'. 이름이 있으면 정렬과 관계없이 그 사람에게", () => {
    open(base({ assignments: [asg('x', 10)] })); // 잔여가 큰 가상B가 첫 줄
    const before = current();
    pasteInto(rate('가상B', '과제Y'), '30\n40');
    expect(dialog().getByRole('alert').textContent).toContain('이름 열이 필요합니다');
    expect(dialog().queryByRole('button', { name: '반영' })).toBeNull();
    expect(current()).toBe(before);
    fireEvent.click(dialog().getByRole('button', { name: '다시 붙여넣기' }));
    expect(dialog().getByLabelText('엑셀에서 복사한 내용')).toBeTruthy();
    fireEvent.click(dialog().getByRole('button', { name: '취소' }));
    pasteInto(rate('가상B', '과제Y'), '가상A\t30\n가상B\t40');
    fireEvent.click(dialog().getByRole('button', { name: '반영' }));
    expect(current().assignments.filter((a) => a.projectId === 'y').map((a) => [a.personId, a.rate])).toEqual([['a', 30], ['b', 40]]);
  });

  it('0~1 숫자는 비율로 읽기가 기본, 그대로 읽기로 바꿀 수 있음. 한 칸 붙여넣기도 같음', () => {
    open(base());
    pasteInto(rate('가상A', '과제X'), '0.51');
    const radio = (name: RegExp) => dialog().getByRole('radio', { name }) as HTMLInputElement;
    expect(radio(/비율로 읽기/).checked).toBe(true);
    expect(dialog().getByTestId('paste-changes').textContent).toContain('· → 51%');
    fireEvent.click(radio(/그대로 읽기/));
    expect(dialog().getByTestId('paste-changes').textContent).toContain('· → 0.51%');
    fireEvent.click(radio(/비율로 읽기/));
    fireEvent.click(dialog().getByRole('button', { name: '반영' }));
    expect(saved().map((a) => a[4])).toEqual([51]);
    expect(pasteInto(rate('가상B', '과제X'), '30')).toBe(true); // 보통 붙여넣기에 맡김
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('과제가 없으면 경고와 칸 수, [과제 만들기] 후 다시 계산해 참여율 반영. [반영] 전에는 저장하지 않고 한 번에 되돌림', () => {
    open(base({ projects: [] }));
    const before = current();
    fireEvent.click(screen.getByRole('button', { name: '엑셀에서 붙여넣기' }));
    fireEvent.paste(dialog().getByLabelText('엑셀에서 복사한 내용'), { clipboardData: { getData: () => '이름\t과제X\t과제Y\n가상A\t51%\t26%\n가상B\t30%\t' } });
    expect(dialog().getByTestId('paste-missing').textContent).toContain("과제 '과제X', '과제Y'를 찾을 수 없어 참여율 3칸을 넣지 않습니다");
    expect((dialog().getByRole('button', { name: '반영' }) as HTMLButtonElement).disabled).toBe(true);
    const make = (name: string, start: string, end: string) => {
      fireEvent.change(dialog().getByLabelText(`${name} 사업기간 시작`), { target: { value: start } });
      fireEvent.change(dialog().getByLabelText(`${name} 사업기간 종료`), { target: { value: end } });
      fireEvent.click(within(dialog().getByRole('group', { name })).getByRole('button', { name: '과제 만들기' }));
    };
    make('과제X', '2027-12-31', '2025-04-01');
    expect(dialog().getByTestId('paste-missing').textContent).toContain('시작일과 종료일을 확인하세요');
    make('과제X', '20250401', '2027-12-31');
    expect(dialog().getByTestId('paste-missing').textContent).toContain("과제 '과제Y'를 찾을 수 없어 참여율 1칸을 넣지 않습니다");
    expect(dialog().getByTestId('paste-summary').textContent).toContain('바뀌는 칸 2');
    fireEvent.click(dialog().getByLabelText('과제Y 3책5공 산입'));
    make('과제Y', '2025-09', '2027-08');
    expect(dialog().queryByTestId('paste-missing')).toBeNull();
    expect(current()).toBe(before);
    fireEvent.click(dialog().getByRole('button', { name: '반영' }));
    expect(current().projects.map((p) => [p.name, p.countsTowardLimit, p.periods.length, p.periods[0]!.start, p.periods.at(-1)!.end])).toEqual([['과제X', true, 3, '2025-04', '2027-12'], ['과제Y', false, 3, '2025-09', '2027-08']]);
    const [x, y] = current().projects.map((p) => p.id);
    expect(saved()).toEqual([['a', x, '2025-04', '2027-12', 51], ['a', y, '2025-09', '2027-08', 26], ['b', x, '2025-04', '2027-12', 30]]);
    ctrlZ();
    expect(current()).toBe(before);
  });

  it("일부 기간만 넣은 칸: '바꾸지 않는 칸' 목록, [전체 기간 값으로 바꾸기]를 켜야 바뀜", () => {
    open(base({ assignments: [asg('x', 10, { end: '2025-12', autoSpan: undefined as never })] }));
    fireEvent.click(screen.getByRole('button', { name: '엑셀에서 붙여넣기' }));
    fireEvent.paste(dialog().getByLabelText('엑셀에서 복사한 내용'), { clipboardData: { getData: () => '이름\t과제X\n가상A\t10%' } });
    expect(dialog().getByTestId('paste-held').textContent).toContain('가상A과제X연차별 2025-04~2025-12 10%10%');
    const apply = () => dialog().getByRole('button', { name: '반영' }) as HTMLButtonElement;
    const box = dialog().getByLabelText('전체 기간 값으로 바꾸기') as HTMLInputElement;
    expect([box.checked, apply().disabled]).toEqual([false, true]);
    fireEvent.click(box);
    expect(dialog().getByTestId('paste-held')).toBeTruthy(); // 켜도 목록은 그대로
    fireEvent.click(apply());
    expect(saved()).toEqual([['a', 'x', '2025-04', '2027-12', 10]]);
  });

  it('[엑셀에서 붙여넣기]: 회사 시트(과제명 아래 지급구분 · 참여율) → 꺼 둔 직급 열을 켬. 지급구분은 열 대신 과제 칸 안에 표시', () => {
    open(base({ persons: [] }));
    fireEvent.click(screen.getByRole('button', { name: '엑셀에서 붙여넣기' }));
    fireEvent.paste(dialog().getByLabelText('엑셀에서 복사한 내용'), { clipboardData: { getData: () => '이름\t직급\t과제X\t\n\t\t지급구분\t참여율\n가상A\t책임\t현금\t51' } });
    fireEvent.click(dialog().getByRole('button', { name: '반영' }));
    expect(heads().slice(0, 3)).toEqual(['이름', '직급', `과제X${SPAN}`]);
    expect(rate('가상A', '과제X').closest('td')!.textContent).toBe('현금');
    expect(current().persons[0]).toMatchObject({ name: '가상A', position: '책임' });
    expect(saved()).toEqual([[current().persons[0]!.id, 'x', '2025-04', '2027-12', 51]]);
    expect(current().assignments[0]!.fundSource).toBe('cashMinistry');
  });

  it('처음 화면: 안내와 예시 데이터', () => {
    open(dataset({}));
    fireEvent.click(within(screen.getByTestId('start-guide')).getByRole('button', { name: '예시 데이터로 둘러보기' }));
    expect(screen.queryByTestId('start-guide')).toBeNull();
    fireEvent.click(within(screen.getByTestId('sample-banner')).getByRole('button', { name: '예시 지우고 시작하기' }));
    expect(current().persons).toEqual([]);
  });
});

const saved = () => current().assignments.map((a) => [a.personId, a.projectId, a.start, a.end, a.rate]);
const ctrlZ = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'z', ctrlKey: true });

describe('참여율 칸 입력', () => {
  it('숫자 하나 → 과제 기간 ∩ 재직 기간의 배정 한 줄, ? 또는 미정 → 미정, 0 → 불참', () => {
    const d = base();
    open({ ...d, persons: [{ ...d.persons[0]!, hireDate: '2026-03-02', resignDate: '2027-10-31' }, d.persons[1]!] });
    type(rate('가상A', '과제X'), '51');
    type(rate('가상A', '과제Y'), '?');
    type(rate('가상B', '과제X'), '미정');
    type(rate('가상B', '과제Y'), '0%');
    expect(saved()).toEqual([
      ['a', 'x', '2026-03-02', '2027-10', 51],
      ['a', 'y', '2026-03-02', '2027-10', null],
      ['b', 'x', '2025-04', '2027-12', null],
      ['b', 'y', '2025-04', '2027-12', 0],
    ]);
    expect(current().assignments.every((a) => a.autoSpan)).toBe(true);
    expect([rate('가상A', '과제X').value, rate('가상A', '과제Y').value]).toEqual(['51%', '미정']);
  });

  it('읽을 수 없는 값은 저장하지 않고 안내, Esc로 취소', () => {
    open(base({ assignments: [asg('x', 30)] }));
    const el = rate('가상A', '과제X');
    type(el, '101');
    expect(screen.getByRole('alert').textContent).toContain('0~100');
    fireEvent.keyDown(el, { key: 'Escape' });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(el.value).toBe('30%');
    expect(saved()).toHaveLength(1);
  });

  it('배정된 칸을 비우면 묻기: 미정으로 두기 / 이 과제 참여 빼기 / 취소', () => {
    open(base({ assignments: [asg('x', 30)] }));
    const el = () => rate('가상A', '과제X');
    act(() => el().focus());
    fireEvent.keyDown(el(), { key: 'Delete' });
    const ask = () => screen.getByRole('dialog', { name: /비우기$/ });
    expect(ask().textContent).toContain('미정으로 둘까요, 이 과제 참여를 뺄까요?');
    fireEvent.click(within(ask()).getByRole('button', { name: '취소' }));
    expect(current().assignments[0]!.rate).toBe(30);
    type(el(), ''); // 글자를 지우고 Enter도 같음
    fireEvent.click(within(ask()).getByRole('button', { name: '미정으로 두기' }));
    expect(saved()).toEqual([['a', 'x', '2025-04', '2027-12', null]]);
    fireEvent.keyDown(el(), { key: 'Delete' });
    fireEvent.click(within(ask()).getByRole('button', { name: '이 과제 참여 빼기' }));
    expect(saved()).toEqual([]);
    // 빈칸을 비우면 묻지 않음
    fireEvent.keyDown(el(), { key: 'Delete' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('키보드 이동: 방향키·Enter는 옆·아래 칸, 입력 중 좌우는 칸을 옮기지 않음. 지급구분 열은 건너뜀', () => {
    open(base(), { shown: ['fund'] });
    showAll();
    const focused = () => document.activeElement!.getAttribute('aria-label') ?? document.activeElement!.textContent;
    act(() => rate('가상A', '과제X').focus());
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(focused()).toBe('가상A 연봉');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(focused()).toBe('가상A 과제Y 참여율');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(focused()).toBe('가상B 과제Y 참여율');
    type(rate('가상A', '과제X'), '20');
    expect(focused()).toBe('가상B 과제X 참여율');
    fireEvent.change(document.activeElement!, { target: { value: '30' } });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(focused()).toBe('가상B 과제X 참여율');
    fireEvent.blur(document.activeElement!); // Tab·다른 곳 누르기 = 저장
    expect(saved().map((a) => a[4])).toEqual([20, 30]);
  });

  it('되돌리기: 마지막 입력 1회만(Ctrl+Z·버튼), 다른 화면에서 고친 뒤에는 되돌리지 않음', () => {
    open(base());
    const button = () => screen.getByRole('button', { name: '되돌리기' }) as HTMLButtonElement;
    expect(button().disabled).toBe(true);
    type(rate('가상A', '과제X'), '20');
    type(rate('가상B', '과제X'), '30');
    ctrlZ();
    expect(saved().map((a) => a[4])).toEqual([20]);
    expect(button().disabled).toBe(true);
    ctrlZ();
    expect(saved()).toHaveLength(1);
    type(rate('가상A', '과제X'), '40');
    fireEvent.click(button());
    expect(saved().map((a) => a[4])).toEqual([20]);
    type(rate('가상A', '과제X'), '50');
    act(() => appStore.getState().setCompany({ size: 'large', specialistRegistered: false }));
    expect(button().disabled).toBe(true);
    // 글자를 쓰는 중의 Ctrl+Z는 표를 되돌리지 않음
    type(rate('가상A', '과제X'), '60');
    act(() => rate('가상A', '과제Y').focus());
    fireEvent.change(rate('가상A', '과제Y'), { target: { value: '7' } });
    ctrlZ();
    expect(saved().map((a) => a[4])).toEqual([60]);
  });
});
