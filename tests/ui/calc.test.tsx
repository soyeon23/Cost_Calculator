// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { scopeAmounts, scopeOptions } from '../../src/engine/yearView';
import { createSampleDataset } from '../../src/sample/sampleData';
import { appStore } from '../../src/store';
import { AddPersonDialog } from '../../src/ui/cards/AddPersonDialog';
import { CalcPage } from '../../src/ui/cards/CalcPage';
import { employmentOf, statusScope } from '../../src/ui/cards/employment';
import { thisMonth } from '../../src/ui/calculator/model';
import { projectTable } from '../../src/ui/cards/projectTable';
import { navStore } from '../../src/ui/nav';
import { ResultsPage } from '../../src/ui/pages/ResultsPage';
import { NEW_PROJECT } from '../../src/ui/panels/ProjectPanel';
import { PersonAssignDialog } from '../../src/ui/sheet/PersonAssignDialog';
import { fmtNum, todayDate } from '../../src/ui/util';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const load = (d: Dataset) => appStore.getState().replaceDataset(d);
const current = () => appStore.getState().dataset;
const rowIds = () => screen.queryAllByTestId(/^row-/).map((e) => e.dataset.testid!.slice(4));
const expanded = (id: string) => screen.getByTestId(`row-${id}`).querySelector('[aria-expanded]')!.getAttribute('aria-expanded') === 'true';

/** 요약 3칸과 보이는 모든 행의 금액·최대 참여율이 지금 데이터의 엔진 값(전체 기간)과 같은지 */
function expectMatchesEngine() {
  const d = current();
  const r = computeReport(d);
  expect(screen.getByTestId('total').textContent).toBe(`${fmtNum(r.total.total)}원`);
  expect(screen.getByTestId('cash-inkind').textContent).toBe(`현금 ${fmtNum(r.total.cash)} · 현물 ${fmtNum(r.total.inKind)}`);
  // 과제별 표: 현재 연차 계상액 · 연구수당 한도 = 엔진 셀 합 (C10·B3)
  for (const row of projectTable(d, r, todayDate())) {
    expect(screen.getByTestId(`project-year-amount-${row.projectId}`).textContent).toBe(row.current ? fmtNum(row.current.amount) : '-');
    expect(screen.getByTestId(`project-allowance-${row.projectId}`).textContent).toBe(row.current ? fmtNum(Math.floor(row.current.amount * 0.2)) : '-');
  }
  // 목록의 인건비: 기본은 올해, '전체 기간'을 고르면 전체 (A5). 확인 뒤 원래 기준으로 되돌림
  const select = screen.getByLabelText('인건비 기준 기간') as HTMLSelectElement;
  const before = select.value;
  const view = scopeAmounts(d, r, scopeOptions(d, (screen.getByLabelText('과제로 거르기') as HTMLSelectElement).value || undefined, todayDate()).options.find((o) => o.key === before)!);
  for (const id of rowIds()) expect(screen.getByTestId(`person-total-${id}`).textContent).toBe(fmtNum(view.byPerson.get(id)?.total ?? 0));
  fireEvent.change(select, { target: { value: 'all' } });
  for (const id of rowIds()) {
    const pr = r.persons.find((x) => x.personId === id);
    expect(screen.getByTestId(`person-total-${id}`).textContent).toBe(fmtNum(pr?.total.total ?? 0));
    const bps = r.personMonths.filter((m) => m.personId === id).map((m) => m.totalBp);
    expect(screen.getByTestId(`max-rate-${id}`).textContent).toBe(`${bps.length ? Math.max(...bps) / 100 : 0}%`);
    for (const pj of d.projects) {
      const el = screen.queryByTestId(`amount-${id}-${pj.id}`);
      if (el) expect(el.textContent).toBe(fmtNum(pr?.byProject.find((x) => x.projectId === pj.id)?.total.total ?? 0));
    }
  }
  fireEvent.change(select, { target: { value: before } });
  return r;
}

const sample = () => {
  load(createSampleDataset());
  render(<CalcPage />);
  return current();
};
/** 계산기 + 앱이 함께 띄우는 창(사람별 배정 · 사람 추가) */
const renderAll = () =>
  render(
    <>
      <CalcPage />
      <PersonAssignDialog />
      <AddPersonDialog />
    </>,
  );
const typeIn = (el: HTMLElement, value: string) => {
  fireEvent.focus(el);
  fireEvent.change(el, { target: { value } });
  fireEvent.blur(el);
};
const idOf = (name: string) => current().persons.find((p) => p.name === name)!.id;

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ highlight: undefined, panel: undefined, addPersonOpen: false, assign: undefined, tab: 'calc' });
  void appStore.getState().setSettlement(true); // 계산기는 급여 정산 기능을 켰을 때의 화면 (D70)
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('요약 3칸과 목록 금액 = 엔진 값 (전체 기간)', () => {
  it('예시 데이터: 총액·현금·현물, 과제별 상위 2개 + 그 외, 사람별 인건비·최대 참여율', () => {
    sample();
    fireEvent.click(screen.getByRole('button', { name: /^정상 \d+명 더 보기$/ }));
    const r = expectMatchesEngine();
    expect(rowIds()).toHaveLength(current().persons.length);
    expect(r.isComplete).toBe(false);
    expect(screen.getByTestId('completeness').textContent).toBe('미완성 · 오류 1명');
    expect(screen.getByTestId('check-count').textContent).toBe('1명');
    expect(screen.getByTestId('check-detail').textContent).toBe('오류 1명 · 경고 0명');
  });

  it('오류가 없으면 확정, 금액을 바꾸면 바로 엔진 값으로', () => {
    load(
      dataset({
        persons: [person({ id: 'p1', name: '가나다', salaryByYear: { 2026: salary(36_000_000) } })],
        projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e9 } })],
        assignments: [{ id: 'a', personId: 'p1', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 50, fundSource: 'inKind' }],
      }),
    );
    render(<CalcPage />);
    expect(screen.getByTestId('completeness').textContent).toBe('확정');
    expect(screen.getByTestId('status-p1').textContent).toBe('정상');
    fireEvent.click(screen.getByLabelText('가나다 펼치기'));
    fireEvent.click(screen.getByRole('button', { name: '1% 늘리기' }));
    expect(current().assignments[0]!.rate).toBe(51);
    fireEvent.change(screen.getByLabelText('가나다 과제 참여율'), { target: { value: '25.55' } });
    expect(current().assignments[0]!.rate).toBe(25.55);
    const r = expectMatchesEngine();
    expect(r.total.total).toBe(9_198_000);
  });
});

describe('목록: 오류 → 경고 → 정상, 정상은 1명만', () => {
  it('예시 데이터: 이예시(오류)가 맨 위·펼침, 정상은 1명 + 더 보기', () => {
    sample();
    const lee = idOf('이예시');
    expect(rowIds()[0]).toBe(lee);
    expect(expanded(lee)).toBe(true);
    expect(rowIds()).toHaveLength(2); // 오류 1명 + 정상 1명
    expect(expanded(rowIds()[1]!)).toBe(false);
    const more = screen.getByRole('button', { name: /^정상 \d+명 더 보기$/ });
    expect(more.textContent).toBe(`정상 ${current().persons.length - 2}명 더 보기`);
    expect(screen.getByTestId(`status-${lee}`).textContent).toBe('참여율 초과 · 2027-01~2027-03');
    expect(screen.getByTestId(`hint-${lee}`).textContent).toBe('2027-01~2027-03 두 과제 합계가 110%예요. 한 과제를 10%p 줄이거나 기간을 조정하세요.');
  });

  it('같은 수준 안에서는 가장 심각한 사유 순(참여율 초과 → 퇴사 후 …), 그다음 등록 순', () => {
    const pj = project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e12 } });
    const pj2 = project({ id: 'pj2', name: '과제2', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e12 } });
    const a = (id: string, personId: string, projectId: string, rate: number) => ({ id, personId, projectId, role: 'member' as const, start: '2026-01', end: '2026-12', rate, fundSource: 'inKind' as const });
    load(
      dataset({
        persons: [
          person({ id: 'resign', name: '퇴사자', resignDate: '2026-06-30', salaryByYear: { 2026: salary(36_000_000) } }),
          person({ id: 'ok', name: '정상', salaryByYear: { 2026: salary(36_000_000) } }),
          person({ id: 'over', name: '초과자', salaryByYear: { 2026: salary(36_000_000) } }),
        ],
        projects: [pj, pj2],
        assignments: [a('1', 'resign', 'pj', 50), a('2', 'ok', 'pj', 50), a('3', 'over', 'pj', 60), a('4', 'over', 'pj2', 50)],
      }),
    );
    render(<CalcPage />);
    expect(rowIds()).toEqual(['over', 'resign', 'ok']);
  });

  it('[확인 필요 | 전체] 전환, 확인 필요 칸을 누르면 확인 필요로 거름', () => {
    sample();
    fireEvent.click(screen.getByRole('button', { name: /^정상 \d+명 더 보기$/ }));
    fireEvent.click(screen.getByRole('button', { name: '확인 필요 1명' }));
    expect(rowIds()).toEqual([idOf('이예시')]);
    expect(screen.getByRole('button', { name: '확인 필요 1' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: `전체 ${current().persons.length}` }));
    expect(rowIds()).toHaveLength(current().persons.length);
  });

  it('행을 누르면 펼치고 다시 누르면 접음', () => {
    sample();
    const id = rowIds()[1]!;
    fireEvent.click(screen.getByTestId(`row-${id}`).querySelector('[aria-expanded]')!);
    expect(expanded(id)).toBe(true);
    expect(screen.getByTestId(`hint-${id}`).textContent).toBe('오류·경고 없음');
    fireEvent.click(screen.getByTestId(`row-${id}`).querySelector('[aria-expanded]')!);
    expect(expanded(id)).toBe(false);
  });

  it('검색 중에는 정상·배정 없음도 모두 보임', () => {
    sample();
    fireEvent.change(screen.getByLabelText('이름·직급·과제로 찾기'), { target: { value: '윤인상' } });
    expect(rowIds()).toEqual([idOf('윤인상')]);
  });

  it('도구 줄: 과제로 거르기 · 상태별 인원(누르면 그 상태만) · 정렬 (C7~C9)', () => {
    sample();
    const d = current();
    // 과제 검색: 과제명으로 찾으면 그 과제 배정이 있는 사람 모두
    const pj = d.projects[0]!;
    const inPj = d.persons.filter((p) => d.assignments.some((a) => a.personId === p.id && a.projectId === pj.id)).map((p) => p.id);
    fireEvent.change(screen.getByLabelText('과제로 거르기'), { target: { value: pj.id } });
    expect(new Set(rowIds())).toEqual(new Set(inPj));
    fireEvent.change(screen.getByLabelText('과제로 거르기'), { target: { value: '' } });
    // 상태별 인원
    const counts = screen.getByTestId('status-counts');
    expect(within(counts).getByRole('button', { name: `전체 ${d.persons.length}명` })).toBeTruthy();
    const opts = scopeOptions(d, undefined, todayDate());
    const basis = statusScope(opts.options.find((o) => o.key === opts.defaultKey), thisMonth());
    // 상태는 오늘 기준이라 날짜에 따라 다름: 사람이 있는 상태를 하나 골라 확인
    const btn = within(counts)
      .getAllByRole('button')
      .find((b) => !/^전체/.test(b.textContent!) && !(b as HTMLButtonElement).disabled)!;
    const label = btn.textContent!.replace(/ \d+$/, '');
    fireEvent.click(btn);
    expect(new Set(rowIds())).toEqual(new Set(d.persons.filter((p) => employmentOf(d, p, basis).status === label).map((p) => p.id)));
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(counts).getByRole('button', { name: /^전체/ }));
    // 이름순: 배정 없음은 맨 아래, 정상도 모두 보임
    fireEvent.change(screen.getByLabelText('정렬'), { target: { value: 'name' } });
    const names = rowIds().map((id) => d.persons.find((p) => p.id === id)!.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'ko')));
    expect(screen.queryByText(/정상 \d+명 더 보기/)).toBeNull();
  });
});

describe('막대: 상태 색(D82)과 상한 세로선', () => {
  it('초과 = 빨간 막대 + 흰 세로선, 정확히 100% = 진한 회색 + 회색 세로선', () => {
    sample();
    const over = screen.getByTestId(`bar-${idOf('이예시')}`);
    expect(over.querySelector('[data-fill]')!.className).toContain('bg-red-700');
    expect(over.querySelector('[data-tick]')!.className).toContain('bg-white');
    expect((over.querySelector('[data-tick]') as HTMLElement).style.left).toMatch(/^calc\(83\.33\d*% - 1px\)$/); // 상한 = 120% 폭의 83.3%
    const ok = screen.getByTestId(`bar-${idOf('김가상')}`);
    expect(ok.querySelector('[data-fill]')!.className).toContain('bg-slate-700');
    expect(ok.querySelector('[data-tick]')!.className).toContain('bg-slate-400');
  });
});

describe('배정 없는 인원', () => {
  const data = () =>
    dataset({
      persons: ['p1', 'p2', 'p3'].map((id, i) => person({ id, name: `사람${i + 1}`, salaryByYear: { 2026: salary(36_000_000) } })),
      projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] })],
      assignments: [{ id: 'a', personId: 'p2', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 30, fundSource: 'inKind' }],
    });

  it('기본 숨김, 누르면 맨 아래 표시', () => {
    load(data());
    render(<CalcPage />);
    expect(rowIds()).toEqual(['p2']);
    expect(screen.getByTestId('list-note').textContent).toBe('배정 없음 2명은 숨김 · 문제가 있는 사람이 맨 위');
    fireEvent.click(screen.getByRole('button', { name: '배정 없음 2명은 숨김' }));
    expect(rowIds()).toEqual(['p2', 'p1', 'p3']);
    // 재직 중·배정 0건 = 미배정 (배정이 있는 사람은 상태 표시 없음 = 참여 중 또는 대기)
    expect(screen.getByTestId('employment-p1').textContent).toBe('미배정');
  });

  it('+ 사람 추가로 추가한 인원은 배정이 없어도 표시, + 과제 배정 → 사람별 배정 창 → 자동 기간으로 배정', () => {
    load(data());
    renderAll();
    act(() => navStore.getState().setAddPerson(true));
    fireEvent.change(screen.getByLabelText('새 사람 이름'), { target: { value: '홍가상' } });
    fireEvent.change(screen.getByLabelText('새 사람 연봉'), { target: { value: '48,000,000' } });
    // 읽을 수 없는 입사일 → 오류, 추가 안 됨 (비우는 것은 가능, D50)
    const before = current().persons.length;
    fireEvent.change(screen.getByLabelText('새 사람 입사일'), { target: { value: '2026-13' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    expect(screen.getByTestId('add-person-errors').textContent).toBe('입사일: YYYY-MM 또는 YYYY-MM-DD');
    expect(current().persons).toHaveLength(before);
    expect(screen.getByText('월 단가 = 연봉 ÷ 12 · 4대보험·퇴직급여충당금은 필요할 때 인력 상세에서 입력')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('새 사람 입사일'), { target: { value: '2026-01' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const p = current().persons.at(-1)!;
    expect(p).toMatchObject({ name: '홍가상', hireDate: '2026-01-01' });
    expect(p).not.toHaveProperty('hireDateEstimated');
    expect(rowIds()).toContain(p.id);
    const row = screen.getByTestId(`row-${p.id}`);
    expect(expanded(p.id)).toBe(true);
    // 기본은 가림, 눈 버튼으로 보기 (D60)
    expect(screen.getByTestId(`unit-price-${p.id}`).textContent).toBe('연봉 가림월 단가 ●●●●●● = 연봉 ●●●●●● ÷ 12');
    fireEvent.click(screen.getByRole('button', { name: `${p.name} 월 단가·연봉 보기` }));
    expect(screen.getByTestId(`unit-price-${p.id}`).textContent).toBe('월 단가 4,000,000 = 연봉 48,000,000 ÷ 12');
    expect(screen.queryByTestId(`estimate-notice-${p.id}`)).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: '+ 과제 배정' }));
    const dlg = within(screen.getByRole('dialog', { name: '홍가상 배정' }));
    typeIn(dlg.getByLabelText('과제 참여율'), '20');
    expect(current().assignments.filter((a) => a.personId === p.id)).toEqual([]); // 적용 전에는 저장 안 함
    // 공고일 없는 과제: 재원 제안은 현물 + 판정 불가 안내
    expect((dlg.getByLabelText('과제 재원') as HTMLSelectElement).value).toBe('inKind');
    expect(dlg.getByText(/공고일 미입력: 신규채용 판정 불가/)).toBeTruthy();
    fireEvent.click(dlg.getByRole('button', { name: '적용' }));
    expect(current().assignments.filter((a) => a.personId === p.id)).toMatchObject([{ start: '2026-01', end: '2026-12', role: 'member', rate: 20, fundSource: 'inKind', autoSpan: true }]);
  });

  it('인원·참여율 탭에서 + 사람 추가를 쓰면 탭을 옮기지 않음', () => {
    load(data());
    navStore.setState({ tab: 'sheet' });
    render(<AddPersonDialog />);
    act(() => navStore.getState().setAddPerson(true));
    fireEvent.change(screen.getByLabelText('새 사람 이름'), { target: { value: '홍가상' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    expect(current().persons.at(-1)!.name).toBe('홍가상');
    expect(navStore.getState().tab).toBe('sheet');
  });
});

describe('연도·연차 기준 인건비와 잔여 (A5·A6, D55)', () => {
  const periods = [2025, 2026, 2027].map((y, i) => ({ year: i + 1, start: y === 2025 ? '2025-04' : `${y}-01`, end: `${y}-12` }));
  const rate = (projectId: string, start: string, end: string, r: number | null) => assignment({ personId: 'a', projectId, start, end, rate: r });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 6, 15) });
    load(
      dataset({
        persons: [person({ id: 'a', name: '가상A', salaryByYear: { 2025: salary(48_000_000) } }), person({ id: 'n', name: '무연봉' })],
        projects: [project({ id: 'x', name: '과제X', periods }), project({ id: 'y', name: '과제Y', periods: [{ year: 1, start: '2027-01', end: '2027-12' }] })],
        assignments: [
          rate('x', '2025-04', '2025-12', null),
          rate('x', '2026-01', '2026-12', null),
          rate('x', '2027-01', '2027-12', 51),
          rate('y', '2027-01', '2027-12', 26),
          { ...rate('y', '2027-01', '2027-12', 40), personId: 'n' },
        ],
      }),
    );
    render(<CalcPage />);
  });
  afterEach(() => vi.useRealTimers());
  const pick = (v: string) => fireEvent.change(screen.getByLabelText('인건비 기준 기간'), { target: { value: v } });
  const cell = (k: string, id = 'a') => screen.getByTestId(`${k}-${id}`).textContent;

  it('올해: 인건비는 그 해 전체, 잔여는 이번 달부터 남은 달. 앞·뒤 기간은 전체', () => {
    expect(cell('person-total')).toBe('36,960,000');
    expect(cell('remaining')).toBe('23%5,520,000');
    expect(screen.getByTestId('scope-note').textContent).toContain('이번 달부터 남은 달 기준 (2027-07~2027-12)');
    pick('y2026');
    expect(cell('person-total')).toBe('0');
    expect(cell('remaining')).toBe('100%48,000,000미정 포함');
    expect(screen.getByTestId('scope-note').textContent).toContain('지난 기간 전체 · 참고용 (2026-01~2026-12)');
  });

  it("상태 이름표와 인원 수도 '기준' 기간을 따름, 미정은 참여 중 [참여율 미정] (D59)", () => {
    const counts = () => within(screen.getByTestId('status-counts')).getAllByRole('button').map((b) => b.textContent);
    expect(screen.getByTestId('status-basis').textContent).toContain('이번 달 기준');
    expect(counts().slice(0, 3)).toEqual(['전체 2명', '참여 중 2', '대기 0']);
    expect(screen.queryByTestId('employment-a')).toBeNull();
    pick('y2026');
    expect(screen.getByTestId('status-basis').textContent).toContain('2026년 기준 (2026-01~2026-12 중 한 달이라도 해당)');
    expect(counts().slice(0, 3)).toEqual(['전체 2명', '참여 중 1', '대기 1']);
    expect(cell('employment')).toBe('참여율 미정');
    fireEvent.click(within(screen.getByTestId('status-counts')).getByRole('button', { name: '대기 1' }));
    expect(rowIds()).toEqual(['n']);
    expect(cell('employment', 'n')).toBe('대기');
    // 이유: 포커스·마우스·누르기로 보이고 Esc로 닫힘. 누르기가 줄을 펼치지 않음
    const tag = screen.getByTestId('employment-n');
    act(() => tag.focus());
    expect(screen.getByRole('tooltip').textContent).toBe('2026년 참여 없음 · 2027-01부터 참여');
    expect(tag.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);
    fireEvent.keyDown(tag, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    const before = expanded('n');
    fireEvent.click(tag);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    expect(expanded('n')).toBe(before);
    act(() => tag.blur());
    fireEvent.mouseEnter(tag);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.mouseLeave(tag);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('동시수행 5개(미정 1개)·잔여 20%인 가상C: 잔여에 [3책5공 상한]과 이유, 금액은 회색으로 그대로 (D58)', () => {
    const year = [{ year: 1, start: '2027-01', end: '2027-12' }];
    const ids = ['a1', 'a2', 'a3', 'a4', 'a5'];
    act(() =>
      load(
        dataset({
          persons: [person({ id: 'c', name: '가상C', salaryByYear: { 2025: salary(48_000_000) } })],
          projects: ids.map((id) => project({ id, name: id, periods: year })),
          assignments: ids.map((id, i) => assignment({ personId: 'c', projectId: id, start: '2027-01', end: '2027-12', rate: i < 4 ? 20 : null })),
        }),
      ),
    );
    expect(cell('remaining', 'c')).toBe('20%4,800,000미정 포함3책5공 상한');
    expect(screen.getByText('4,800,000').className).toContain('text-slate-400');
    const tag = within(screen.getByTestId('remaining-c')).getByRole('button', { name: '3책5공 상한' });
    act(() => tag.focus());
    expect(screen.getByRole('tooltip').textContent).toBe('새 과제에 추가 참여 불가(동시수행 5개)');
  });

  it('연봉 미입력이면 잔여율만', () => {
    expect(cell('person-total', 'n')).toBe('연봉 미입력');
    expect(cell('remaining', 'n')).toBe('60%연봉 미입력');
  });

  it('과제를 고르면 그 과제의 연차, 펼친 행에 연차별 금액', () => {
    fireEvent.click(screen.getByLabelText('가상A 펼치기'));
    expect(cell('years', 'a-x')).toBe('1차 미정2차 미정3차 24,480,000');
    expect(cell('amount', 'a-y')).toBe('12,480,000');
    fireEvent.change(screen.getByLabelText('과제로 거르기'), { target: { value: 'x' } });
    expect((screen.getByLabelText('인건비 기준 기간') as HTMLSelectElement).value).toBe('p3');
    expect(cell('person-total')).toBe('24,480,000');
    expect(cell('remaining')).toBe('23%5,520,000'); // 잔여는 모든 과제 기준
    expect(cell('amount', 'a-y')).toBe('-');
  });
});

describe('새 배정의 자동 기간 (A3, D53)', () => {
  it('넣은 연차만 자동 기간으로 한 줄씩, 입사 전 연차에 넣으면 창에서 바로 오류', () => {
    const periods = [2025, 2026, 2027].map((y, i) => ({ year: i + 1, start: `${y}-01`, end: `${y}-12` }));
    load(
      dataset({
        persons: [person({ id: 'p1', name: '가나다', hireDate: '2026-03-16', salaryByYear: { 2026: salary(48_000_000) } })],
        projects: [project({ id: 'pj', name: '과제', periods }), project({ id: 'pk', name: '다른 과제', periods })],
        assignments: [assignment({ personId: 'p1', projectId: 'pk', start: '2027-01', end: '2027-12', rate: 10 })],
      }),
    );
    renderAll();
    fireEvent.click(screen.getByLabelText('가나다 펼치기'));
    fireEvent.click(screen.getByRole('button', { name: '+ 과제 배정' }));
    const dlg = within(screen.getByRole('dialog', { name: '가나다 배정' }));
    if (dlg.queryByRole('button', { name: /^종료 과제 보기/ })) fireEvent.click(dlg.getByRole('button', { name: /^종료 과제 보기/ }));
    fireEvent.click(dlg.getByRole('button', { name: '과제 연차별로 다르게' }));
    typeIn(dlg.getByLabelText('과제 1차 2025년 참여율'), '20');
    expect(dlg.getByTestId('assign-issues').textContent).toContain('입사');
    typeIn(dlg.getByLabelText('과제 1차 2025년 참여율'), '');
    fireEvent.click(screen.getByRole('button', { name: '이 해 참여 빼기' }));
    typeIn(dlg.getByLabelText('과제 2차 2026년 참여율'), '20');
    typeIn(dlg.getByLabelText('과제 3차 2027년 참여율'), '20');
    fireEvent.click(dlg.getByRole('button', { name: '적용' }));
    expect(current().assignments.filter((a) => a.projectId === 'pj').map((a) => [a.autoYear, a.start, a.end, a.rate])).toEqual([[2, '2026-03-16', '2026-12', 20], [3, '2027-01', '2027-12', 20]]);
  });
});

describe('참여율 비우기', () => {
  const base = (a: Partial<Dataset['assignments'][number]>) =>
    dataset({
      persons: [person({ id: 'p1', name: '가나다', salaryByYear: { 2026: salary(36_000_000) } })],
      projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] })],
      assignments: [{ id: 'a', personId: 'p1', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 30, fundSource: 'inKind', ...a }],
    });
  const clear = () => {
    fireEvent.click(screen.getByLabelText('가나다 펼치기'));
    const input = screen.getByLabelText('가나다 과제 참여율') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    return input;
  };

  it('비우면 삭제하지 않고 참여율 미정, 삭제는 설정 창에서', () => {
    load(base({}));
    renderAll();
    expect(clear().placeholder).toBe('미정');
    expect(window.confirm).not.toHaveBeenCalled();
    expect(current().assignments).toMatchObject([{ id: 'a', rate: null }]);
    fireEvent.click(screen.getByLabelText('가나다 과제 배정 설정'));
    const dlg = within(screen.getByRole('dialog', { name: '가나다 배정' }));
    typeIn(dlg.getByLabelText('과제 참여율'), '');
    fireEvent.click(screen.getByRole('button', { name: '이 과제 참여 빼기' }));
    fireEvent.click(dlg.getByRole('button', { name: '적용' }));
    expect(current().assignments).toEqual([]);
  });

  it('여러 연차에 걸친 배정은 숫자만 보이고, 누르면 배정 창에서 연차별로 고침', () => {
    const d = base({ end: '2027-12' });
    load({ ...d, projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }, { year: 2, start: '2027-01', end: '2027-12' }] })] });
    renderAll();
    fireEvent.click(screen.getByLabelText('가나다 펼치기'));
    expect(screen.queryByLabelText('가나다 과제 참여율')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '가나다 과제 참여율 30% · 연차 2개에 같은 참여율, 눌러서 연차별로 수정' }));
    const dlg = within(screen.getByRole('dialog', { name: '가나다 배정' }));
    typeIn(dlg.getByLabelText('과제 2차 2027년 참여율'), '40');
    fireEvent.click(dlg.getByRole('button', { name: '적용' }));
    expect(current().assignments.map((a) => [a.start, a.end, a.rate])).toEqual([['2026-01', '2026-12', 30], ['2027-01', '2027-12', 40]]);
  });

  it('기본값이 아닌 배정은 이름표(줄임 없이), 설정 버튼, 비워도 기간·역할은 그대로', () => {
    load(base({ start: '2026-03', end: '2026-08', role: 'PI' }));
    render(<CalcPage />);
    fireEvent.click(screen.getByLabelText('가나다 펼치기'));
    const tags = screen.getByLabelText('가나다 과제 기본값과 다른 항목');
    expect([...tags.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['기간: 2026-03~2026-08', '역할: 연구책임자']);
    expect(screen.getByLabelText('가나다 과제 배정 설정').textContent).toBe('설정');
    expect(document.body.textContent).not.toMatch(/⋯|└|만 ·/);
    fireEvent.click(screen.getByLabelText('가나다 접기'));
    expect(clear().value).toBe('');
    expect(current().assignments).toMatchObject([{ start: '2026-03', end: '2026-08', role: 'PI', rate: null }]);
  });
});

describe('빈 화면', () => {
  const guide = () => within(screen.getByTestId('start-guide'));
  const step = () => screen.getByTestId('start-guide').querySelector('[aria-current=step]')!.textContent;

  it('처음: 사람 등록부터 안내 + 예시 데이터로 둘러보기, 요약은 0원·0명·과제 없음', () => {
    load(dataset({}));
    render(<CalcPage />);
    expect(step()).toContain('사람 등록');
    expect((guide().getByRole('button', { name: '참여율 입력' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(guide().getByRole('button', { name: '사람 등록' }));
    expect(navStore.getState().tab).toBe('sheet');
    expect(screen.getByTestId('total').textContent).toBe('0원');
    expect(screen.getByTestId('check-count').textContent).toBe('0명');
    expect(screen.getByTestId('project-summary').textContent).toBe('과제 없음');
    expect(screen.getByTestId('completeness').textContent).toBe('입력 전');
    fireEvent.click(guide().getByRole('button', { name: '+ 과제' }));
    expect(navStore.getState().panel).toEqual({ kind: 'project', id: NEW_PROJECT });
    fireEvent.click(screen.getByRole('button', { name: '예시 데이터로 둘러보기' }));
    expect(current().persons.length).toBe(createSampleDataset().persons.length);
  });

  it('과제만 있으면 사람 등록, 둘 다 있고 배정이 없으면 참여율 입력 + 목록', () => {
    const projects = [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] })];
    load(dataset({ projects }));
    render(<CalcPage />);
    expect(step()).toContain('사람 등록');
    expect(screen.getByTestId('check-count').textContent).toBe('0명');
    cleanup();
    load(dataset({ projects, persons: [person({ id: 'p1', name: '가나다' })] }));
    render(<CalcPage />);
    expect(step()).toContain('참여율 입력');
    fireEvent.click(guide().getByRole('button', { name: '참여율 입력' }));
    expect(navStore.getState().tab).toBe('sheet');
    expect(screen.getByTestId('row-p1')).toBeTruthy();
  });
});

describe('과제별 표 (C10)', () => {
  it('과제명 → 과제 패널, 행 → 목록을 그 과제로 거름(다시 누르면 해제), 계상표 › → 상세 결과', () => {
    const d = sample();
    const pj = d.projects[0]!;
    fireEvent.click(within(screen.getByTestId(`project-row-${pj.id}`)).getByRole('button', { name: pj.name }));
    expect(navStore.getState().panel).toEqual({ kind: 'project', id: pj.id });
    expect((screen.getByLabelText('과제로 거르기') as HTMLSelectElement).value).toBe(''); // 이름은 패널만
    fireEvent.click(screen.getByTestId(`project-row-${pj.id}`));
    expect((screen.getByLabelText('과제로 거르기') as HTMLSelectElement).value).toBe(pj.id);
    expect(new Set(rowIds())).toEqual(new Set(d.persons.filter((p) => d.assignments.some((a) => a.personId === p.id && a.projectId === pj.id)).map((p) => p.id)));
    fireEvent.click(screen.getByTestId(`project-row-${pj.id}`));
    expect((screen.getByLabelText('과제로 거르기') as HTMLSelectElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: '계상표 ›' }));
    expect(navStore.getState()).toMatchObject({ tab: 'detail', detailView: 'table' });
  });

  it('한도를 넘은 연차는 빨간 %, 연구수당 한도 안내 문구', () => {
    load(
      dataset({
        persons: [person({ id: 'p1', name: '가나다', salaryByYear: { 2026: salary(120_000_000), 2027: salary(120_000_000) } })],
        projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2027-12' }], laborCostCapByYear: { 1: 100_000_000 } })],
        assignments: [{ id: 'a', personId: 'p1', projectId: 'pj', role: 'member', start: '2026-01', end: '2027-12', rate: 50, fundSource: 'inKind' }],
      }),
    );
    render(<CalcPage />);
    const cell = screen.getByTestId('project-cap-pct-pj');
    expect(cell.textContent).toBe('120%');
    expect(cell.className).toContain('text-red-700');
    expect(screen.getByTestId('project-allowance-pj').textContent).toBe('24,000,000');
    expect(screen.getByText(/고시 제26조①: 수정인건비의 20% 이내\(미지급 인건비가 있으면 제외\)/, { selector: 'p' })).toBeTruthy();
  });

  it('상세 결과 › 계상표: 과제 필터, 과제명을 누르면 과제 패널', () => {
    const d = createSampleDataset();
    load(d);
    render(<ResultsPage />);
    const pj = d.projects[1]!;
    fireEvent.click(within(screen.getByRole('group', { name: '과제 필터' })).getByRole('button', { name: pj.name }));
    expect(screen.getAllByRole('button', { name: /과제/ }).filter((b) => b.title === '눌러서 과제 정보 수정').map((b) => b.textContent)).toEqual([pj.name]);
    fireEvent.click(screen.getByTitle('눌러서 과제 정보 수정'));
    expect(navStore.getState().panel).toEqual({ kind: 'project', id: pj.id });
  });
});

describe('기간 나누기 · 초과 기간만 나누기 (C4·C5)', () => {
  const two = () =>
    dataset({
      persons: [person({ id: 'p1', name: '가나다', salaryByYear: { 2026: salary(36_000_000) } })],
      projects: [
        project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] }),
        project({ id: 'pk', name: '다른 과제', periods: [{ year: 1, start: '2026-04', end: '2026-06' }] }),
      ],
      assignments: [
        { id: 'a', personId: 'p1', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 60, fundSource: 'inKind' },
        { id: 'b', personId: 'p1', projectId: 'pk', role: 'member', start: '2026-04', end: '2026-06', rate: 50, fundSource: 'inKind' },
      ],
    });

  it('설정 → 배정 창의 기간 나누기: 두 줄로, 참여율을 바꾸고 적용해야 저장', () => {
    load(two());
    renderAll();
    fireEvent.click(screen.getByLabelText('가나다 과제 배정 설정'));
    const dlg = within(screen.getByRole('dialog', { name: '가나다 배정' }));
    fireEvent.click(dlg.getByRole('button', { name: '과제 연차별로 다르게' }));
    fireEvent.click(dlg.getByRole('button', { name: '과제 1차 기간 나누기' }));
    typeIn(dlg.getByLabelText('과제 1차 2번째 참여율'), '40');
    expect(current().assignments).toHaveLength(2); // 아직 저장 안 함
    fireEvent.click(dlg.getByRole('button', { name: '적용' }));
    expect(current().assignments.filter((a) => a.projectId === 'pj').map((a) => [a.start, a.end, a.rate])).toEqual([['2026-01', '2026-06', 60], ['2026-07', '2026-12', 40]]);
  });

  it('참여율 초과 → [초과 기간만 나누기] → 초과 구간 앞뒤로 나뉜 배정 창, 참여율은 직접 정함', () => {
    load(two());
    renderAll();
    expect(expanded('p1')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '초과 기간만 나누기' }));
    const dlg = within(screen.getByRole('dialog', { name: '가나다 배정' }));
    // '다른 과제'는 배정 전체가 초과 기간이라 나눌 수 없음 → '과제'만 펼침
    expect(dlg.getAllByLabelText(/번째 참여율$/).map((e) => (e as HTMLInputElement).value)).toEqual(['60%', '60%', '60%']);
    expect(dlg.getByText('참여율 초과 기간')).toBeTruthy();
    expect(current().assignments).toHaveLength(2);
    typeIn(dlg.getByLabelText('과제 1차 2번째 참여율'), '50');
    fireEvent.click(dlg.getByRole('button', { name: '적용' }));
    expect(current().assignments.filter((a) => a.projectId === 'pj').map((a) => [a.start, a.end, a.rate])).toEqual([
      ['2026-01', '2026-03', 60],
      ['2026-04', '2026-06', 50],
      ['2026-07', '2026-12', 60],
    ]);
    expect(screen.queryByRole('button', { name: /^초과 기간만 나누기/ })).toBeNull(); // 초과가 풀림
  });
});

describe('예시 데이터 안내 (C1)', () => {
  it('고친 것이 없으면 바로 지우고 처음 화면', () => {
    sample();
    expect(screen.getByTestId('sample-banner').textContent).toContain('예시 데이터를 보고 있습니다');
    fireEvent.click(screen.getByRole('button', { name: '예시 지우고 시작하기' }));
    expect(window.confirm).not.toHaveBeenCalled();
    expect(current().projects).toEqual([]);
    expect(screen.getByTestId('start-guide')).toBeTruthy();
    expect(screen.queryByTestId('sample-banner')).toBeNull();
  });

  it('고친 것이 있으면 확인창 (취소하면 그대로)', () => {
    sample();
    fireEvent.click(screen.getAllByRole('button', { name: '1% 늘리기' })[0]!);
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: '예시 지우고 시작하기' }));
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(current().projects).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: '예시 지우고 시작하기' }));
    expect(current().projects).toEqual([]);
  });

  it('직접 연구원을 추가하면 안내가 사라짐', () => {
    sample();
    render(<AddPersonDialog />);
    act(() => navStore.getState().setAddPerson(true));
    fireEvent.change(screen.getByLabelText('새 사람 이름'), { target: { value: '홍가상' } });
    fireEvent.change(screen.getByLabelText('새 사람 연봉'), { target: { value: '48,000,000' } });
    fireEvent.change(screen.getByLabelText('새 사람 입사일'), { target: { value: '2026-01' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    expect(screen.queryByTestId('sample-banner')).toBeNull();
  });
});
