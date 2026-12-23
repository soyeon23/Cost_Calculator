// @vitest-environment jsdom
/** 인원·참여율 표 (수정 묶음 3, D61). 이름·금액은 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assignment, Dataset } from '../../src/domain/types';
import { openSalaryRecord } from '../../src/engine/estimate';
import { createSampleDataset } from '../../src/sample/sampleData';
import { appStore } from '../../src/store';
import { CalcPage } from '../../src/ui/cards/CalcPage';
import { navStore } from '../../src/ui/nav';
import { PersonAssignDialog } from '../../src/ui/sheet/PersonAssignDialog';
import { RateSheetPage } from '../../src/ui/sheet/RateSheetPage';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const YEARS = [
  { year: 1, start: '2025-04', end: '2025-12' },
  { year: 2, start: '2026-01', end: '2026-12' },
  { year: 3, start: '2027-01', end: '2027-12' },
];
const current = () => appStore.getState().dataset;
const asg = (projectId: string, year: number, rate: number | null, extra: Partial<Assignment> = {}) =>
  assignment({ personId: 'a', projectId, start: YEARS[year - 1]!.start, end: YEARS[year - 1]!.end, rate, autoYear: year, ...extra });
const base = (over: Partial<Dataset> = {}) =>
  dataset({
    persons: [person({ id: 'a', name: '가상A', salaryHistory: [openSalaryRecord(48_000_000)] }), person({ id: 'b', name: '가상B', salaryHistory: [openSalaryRecord(36_000_000)] })],
    projects: [project({ id: 'x', name: '과제X', periods: YEARS }), project({ id: 'y', name: '과제Y', periods: YEARS })],
    ...over,
  });
const open = (d: Dataset, sheet: Partial<ReturnType<typeof navStore.getState>['sheet']> = {}) => {
  act(() => {
    appStore.getState().replaceDataset(d);
    navStore.setState({ sheet: { shown: [], ...sheet } });
  });
  render(<RateSheetPage />);
};
const heads = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
const text = (id: string) => screen.getByTestId(id).textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23) });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ tab: 'sheet', panel: undefined, showSecrets: false });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('표 보기', () => {
  it('열: 이름 · 연봉 · 그 해 연차 · 합계 · 잔여 · 잔여 금액 · 상태, 연도·과제·열 설정', () => {
    open(base());
    expect(heads()).toEqual(['이름', '연봉', '과제X2차', '과제Y2차', '합계', '잔여', '잔여 금액', '상태']);
    fireEvent.change(screen.getByLabelText('기준 연도'), { target: { value: '2027' } });
    fireEvent.change(screen.getByLabelText('과제로 거르기'), { target: { value: 'y' } });
    expect(heads().slice(2, 4)).toEqual(['과제Y3차', '합계']);
    for (const c of ['직급', '입사일', '퇴사일']) fireEvent.click(screen.getByLabelText(c));
    expect(heads().slice(0, 6)).toEqual(['이름', '직급', '입사일', '연봉', '퇴사일', '과제Y3차']);
  });

  it('잔여가 달마다 다르면 범위와 시점, 포커스로 월별 목록, 낭독 문구. 계산기·배정 창도 같은 형식 (D64)', () => {
    const half = (start: string, end: string, rate: number) => asg('x', 3, rate, { id: `h${start}`, start, end, autoYear: undefined });
    open(base({ assignments: [half('2027-01', '2027-06', 100), half('2027-07', '2027-12', 50), { ...asg('x', 3, 77), id: 'b1', personId: 'b' }] }), { year: 2027 });
    expect(text('left-a')).toBe('0~50%7월부터 50%');
    expect(text('left-amount-a')).toBe('12,000,000');
    expect(text('left-b')).toBe('23%');
    const label = '잔여 0에서 50퍼센트, 7월부터 50퍼센트';
    const left = within(screen.getByTestId('left-a')).getByRole('button', { name: label });
    act(() => left.focus());
    expect(screen.getByRole('tooltip').textContent).toContain('1~6월 0%, 7~12월 50%');
    fireEvent.keyDown(left, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    // 사람별 배정 창
    act(() => navStore.getState().openAssign({ personId: 'a' }));
    render(<PersonAssignDialog />);
    expect(text('assign-left-2027')).toBe('잔여0~50%7월부터 50%');
    act(() => navStore.setState({ assign: undefined }));
    cleanup();
    // 계산기
    render(<CalcPage />);
    fireEvent.change(screen.getByLabelText('인건비 기준 기간'), { target: { value: 'y2027' } });
    expect(within(screen.getByTestId('remaining-a')).getByRole('button', { name: label }).textContent).toBe('0~50%7월부터 50%');
  });

  it('과제 열 제목: 연차 열이 여럿이면 연차와 기간, 포커스로 전체 이름 (D64)', () => {
    const name = '이름이 아주 긴 가상 품질예측 인공지능 플랫폼 개발 과제';
    open(base({ projects: [project({ id: 'x', code: 'RS-0000-1', name, periods: [{ year: 1, start: '2026-07', end: '2027-06' }, { year: 2, start: '2027-07', end: '2028-06' }] })] }), { year: 2027 });
    expect(heads().slice(2, 4)).toEqual([`${name}1차 2026-07~2027-06`, `${name}2차 2027-07~2028-06`]);
    act(() => within(screen.getAllByRole('columnheader')[2]!).getByRole('button').focus());
    expect(screen.getByRole('tooltip').textContent).toContain(`${name}\n과제번호 RS-0000-1\n1차 2026-07~2027-06`);
  });

  it('사용자 예시: 2027년 과제X 51% · 과제Y 26% → 합계 77%, 잔여 23%, 11,040,000. 연봉은 가림', () => {
    open(base({ assignments: [asg('x', 3, 51), asg('y', 3, 26)] }), { year: 2027 });
    expect(text('total-a')).toBe('77%');
    expect(text('left-a')).toBe('23%');
    expect(text('left-amount-a')).toBe('11,040,000');
    expect(text('state-a')).toContain('참여 중');
    expect(document.body.innerHTML).not.toContain('48,000,000');
  });

  it("미정은 합계에 '+', 연도 중간에 바뀌면 30→50%, 상한을 넘으면 빨강", () => {
    open(
      base({
        assignments: [
          assignment({ personId: 'a', projectId: 'x', start: '2027-01', end: '2027-06', rate: 30 }),
          assignment({ personId: 'a', projectId: 'x', start: '2027-07', end: '2027-12', rate: 50 }),
          asg('y', 3, null),
          asg('x', 3, 80, { personId: 'b' }),
          asg('y', 3, 30, { personId: 'b' }),
        ],
      }),
      { year: 2027 },
    );
    expect(text('total-a')).toBe('50%+');
    expect(within(screen.getByTestId('sheet-row-a')).getByText('30→50%')).toBeTruthy();
    expect(text('state-a')).toContain('참여율 미정');
    expect(text('left-amount-a')).toContain('미정 포함');
    expect(text('total-b')).toBe('110%');
    expect(screen.getByTestId('total-b').className).toContain('text-red-700');
  });

  it('합계 이외의 값(잔여·3책5공·상태)이 계산기 목록과 같음: 예시 데이터 + 동시수행 상한', () => {
    const d = createSampleDataset();
    const ps = [1, 2, 3, 4, 5].map((n) => project({ id: `p${n}`, name: `상한${n}`, periods: [{ year: 1, start: '2026-01', end: '2026-12' }] }));
    const full: Dataset = {
      ...d,
      persons: [...d.persons, person({ id: 'limit', name: '가상상한', salaryHistory: [openSalaryRecord(48_000_000)] })],
      projects: [...d.projects, ...ps],
      assignments: [...d.assignments, ...ps.map((p, i) => assignment({ personId: 'limit', projectId: p.id, start: '2026-01', end: '2026-12', rate: i === 4 ? null : 20 }))],
    };
    open(full);
    const values = full.persons.map((p) => {
      const rate = text(`left-${p.id}`)!;
      const amount = text(`left-amount-${p.id}`)!;
      return [rate.replace('3책5공 상한', ''), amount.replace('미정 포함', ''), rate.includes('3책5공 상한')];
    });
    const tag = within(screen.getByTestId('left-limit')).getByRole('button', { name: '3책5공 상한' });
    fireEvent.focus(tag);
    expect(screen.getByRole('tooltip').textContent).toContain('새 과제에 추가 참여 불가(동시수행 5개)');
    cleanup();
    render(<CalcPage />);
    const more = screen.queryByRole('button', { name: /^정상 \d+명 더 보기$/ });
    if (more) fireEvent.click(more);
    full.persons.forEach((p, i) => {
      const [rate, amount, limit] = values[i]!;
      const cell = screen.getByTestId(`remaining-${p.id}`).textContent!;
      expect(cell.includes('3책5공 상한')).toBe(limit);
      expect(cell.replace('3책5공 상한', '').replace('미정 포함', '')).toBe(rate === '-' ? '-' : `${rate}${amount}`);
    });
    expect(values.at(-1)).toEqual(['20%', '800,000', true]);
  });

  it("설정 '인건비 금액도 가리기'를 켜면 잔여 금액도 가림", async () => {
    await act(() => appStore.getState().setHideAmounts(true));
    open(base({ assignments: [asg('x', 3, 51), asg('y', 3, 26)] }), { year: 2027 });
    expect(text('left-amount-a')).toContain('금액 가림');
    expect(document.body.innerHTML).not.toContain('11,040,000');
    await act(() => appStore.getState().setHideAmounts(false));
  });

  it('연봉 미입력, 항목별 연봉은 합계로', () => {
    open(base({ persons: [person({ id: 'a', name: '가상A', salaryHistory: [] }), person({ id: 'b', name: '가상B', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(30_000_000, { bonus: 5_000_000 }) }] })] }), { year: 2027 });
    expect(text('left-a')).toBe('100%');
    expect(text('left-amount-a')).toBe('연봉 미입력');
    expect(text('left-amount-b')).toBe('35,000,000');
  });
});

const rate = (who: string, what: string, year = 2027) => screen.getByLabelText(`${who} ${what} ${year}년 참여율`) as HTMLInputElement;
const type = (el: HTMLElement, value: string, key = 'Enter') => {
  act(() => el.focus());
  fireEvent.change(el, { target: { value } });
  fireEvent.keyDown(el, { key });
};
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

describe('사람 칸', () => {
  it('맨 아래에 이름을 넣고 Enter로 이어서 추가, 이름만 있어도 됨', () => {
    open(base({ persons: [] }), { year: 2027 });
    type(field('사람 추가: 이름'), '가상C');
    type(field('사람 추가: 이름'), '가상D');
    expect(current().persons.map((p) => [p.name, p.hireDate, p.salaryHistory])).toEqual([['가상C', undefined, []], ['가상D', undefined, []]]);
    fireEvent.change(field('사람 추가: 이름'), { target: { value: '가상C' } });
    expect(screen.getByText('같은 이름이 있음')).toBeTruthy();
  });

  it('연봉: 가린 채로 시작, 들어가면 보이고 벗어나면 가림. 비우면 연봉 미입력, 잘못된 값은 반영하지 않음', () => {
    open(base({ assignments: [asg('x', 3, 10)] }), { year: 2027 }); // 참여가 없으면 한 해 잔여 금액이 연봉과 같은 숫자라 10%를 둠
    const el = field('가상A 연봉 가림');
    expect(el.value).toBe('');
    act(() => el.focus());
    expect(el.value).toBe('48,000,000');
    fireEvent.change(el, { target: { value: '50000000' } });
    fireEvent.keyDown(el, { key: 'Enter' });
    expect(current().persons[0]!.salaryHistory[0]!.components.baseSalary).toBe(50_000_000);
    expect(document.body.innerHTML).not.toContain('50,000,000');
    type(field('가상A 연봉 가림'), '오천만');
    expect(screen.getByRole('alert').textContent).toContain('숫자(원)');
    fireEvent.keyDown(field('가상A 연봉'), { key: 'Escape' });
    type(field('가상A 연봉'), '');
    expect(current().persons[0]!.salaryHistory).toEqual([]);
    expect(text('left-amount-a')).toBe('연봉 미입력');
    expect(field('가상A 연봉').placeholder).toBe('연봉 미입력');
  });

  it('항목별·여러 건 연봉은 보기만 하고 인력 상세로', () => {
    const bonus = { effectiveFrom: '2020-01', components: salary(30_000_000, { bonus: 5_000_000 }) };
    open(base({ persons: [person({ id: 'a', name: '가상A', salaryHistory: [bonus] })] }), { year: 2027 });
    expect(screen.queryByRole('textbox', { name: /가상A 연봉/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '가상A 연봉: 항목별 입력 · 인력 상세에서 수정' }));
    expect(navStore.getState().panel).toEqual({ kind: 'person', id: 'a', section: 'salary' });
  });

  it('입사일·퇴사일을 고치면 자동 기간도 다시 맞추고, 한 번에 되돌림', () => {
    open(base({ assignments: [asg('x', 3, 51)] }), { year: 2027, shown: ['hireDate', 'resignDate', 'position'] });
    type(field('가상A 입사일'), '20270401');
    expect(current().persons[0]!.hireDate).toBe('2027-04-01');
    expect(current().assignments[0]).toMatchObject({ start: '2027-04', end: '2027-12' });
    type(field('가상A 퇴사일'), '2027-02');
    expect(screen.getByRole('alert').textContent).toBe('입사일보다 뒤여야 함');
    fireEvent.keyDown(field('가상A 퇴사일'), { key: 'Escape' });
    type(field('가상A 직급'), '책임');
    expect(current().persons[0]!.position).toBe('책임');
    ctrlZ();
    expect(current().persons[0]!.position).toBe('연구원');
  });

  it('이름을 누르면 인력 상세, 메뉴에서 삭제(배정 건수 안내) 후 되돌리기', () => {
    open(base({ assignments: [asg('x', 3, 51)] }), { year: 2027 });
    const name = within(screen.getByTestId('sheet-row-a')).getByRole('button', { name: '가상A' });
    fireEvent.click(name);
    expect(navStore.getState().panel).toEqual({ kind: 'person', id: 'a' });
    fireEvent.contextMenu(name);
    fireEvent.click(within(screen.getByRole('menu', { name: '가상A 메뉴' })).getByRole('menuitem', { name: '사람 삭제' }));
    expect(window.confirm).toHaveBeenCalledWith('가상A 1명을 삭제할까요?\n참여 배정 1건도 함께 삭제됩니다.');
    expect([current().persons.length, current().assignments.length]).toEqual([1, 0]);
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    expect([current().persons.length, current().assignments.length]).toEqual([2, 1]);
  });
});

describe('칸 메뉴와 표시', () => {
  const menu = (el: HTMLElement) => {
    act(() => el.focus());
    fireEvent.contextMenu(el);
    return within(screen.getByRole('menu'));
  };
  const cellOf = (el: HTMLElement) => el.closest('td')!;

  it('재원·역할은 그 연차만, 현금·연구책임자 표시와 낭독 문구', () => {
    open(base({ assignments: [assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2025-04', end: '2027-12', rate: 30 })] }), { year: 2027 });
    const el = () => rate('가상A', '과제X 3차');
    expect(cellOf(el()).textContent).toBe('');
    const m = menu(el());
    expect(m.getByRole('menuitemradio', { name: '현물 (제안)' }).getAttribute('aria-checked')).toBe('true');
    expect(m.queryByRole('menuitemradio', { name: '현금-전문연구사업자' })).toBeNull(); // 신고 안 함
    fireEvent.click(m.getByRole('menuitemradio', { name: '현금-신규채용' }));
    fireEvent.click(menu(el()).getByRole('menuitemradio', { name: '연구책임자' }));
    expect(current().assignments.map((a) => [a.start, a.end, a.fundSource, a.role])).toEqual([
      ['2025-04', '2026-12', 'inKind', 'member'],
      ['2027-01', '2027-12', 'cashNewHire', 'PI'],
    ]);
    expect(cellOf(el()).textContent).toBe('연구책임자현금');
    expect(document.activeElement).toBe(el()); // 메뉴를 닫으면 칸으로
  });

  it('빈칸은 미정으로 참여, 배정된 칸은 미정으로 두기·이 해 참여 빼기. 방향키로 고르고 Esc로 닫음', () => {
    open(base(), { year: 2027 });
    const el = rate('가상A', '과제X 3차');
    fireEvent.click(menu(el).getByRole('menuitem', { name: '미정으로 참여' }));
    expect(saved()).toEqual([['a', 'x', 3, '2027-01', '2027-12', null]]);
    const m = menu(el);
    expect(m.queryByRole('menuitem', { name: '미정으로 두기' })).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' }); // 첫 항목에서 위 = 마지막 항목
    expect(document.activeElement!.textContent).toBe('이 해 참여 빼기');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(menu(el).getByRole('menuitem', { name: '이 해 참여 빼기' }));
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
    open(base(), { year: 2027 });
    const before = current();
    const copied = '가상A\t50,000,000\t51\t26\n가상N\t30,000,000\t10\tabc';
    pasteInto(field('사람 추가: 이름'), copied);
    expect(dialog().getByTestId('paste-summary').textContent).toBe('바뀌는 칸 5 · 새로 만들 사람 1명 · 못 읽은 값 1');
    expect(dialog().getByText('새 사람: 가상N')).toBeTruthy();
    expect(dialog().getByTestId('paste-problems').textContent).toContain("2번째 줄 · 과제Y 3차 'abc'");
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

  it('0~1 숫자는 비율로 읽기가 기본, 그대로 읽기로 바꿀 수 있음. 한 칸 붙여넣기도 같음', () => {
    open(base(), { year: 2027 });
    pasteInto(rate('가상A', '과제X 3차'), '0.51');
    const radio = (name: RegExp) => dialog().getByRole('radio', { name }) as HTMLInputElement;
    expect(radio(/비율로 읽기/).checked).toBe(true);
    expect(dialog().getByTestId('paste-changes').textContent).toContain('· → 51%');
    fireEvent.click(radio(/그대로 읽기/));
    expect(dialog().getByTestId('paste-changes').textContent).toContain('· → 0.51%');
    fireEvent.click(radio(/비율로 읽기/));
    fireEvent.click(dialog().getByRole('button', { name: '반영' }));
    expect(saved().map((a) => a[5])).toEqual([51]);
    expect(pasteInto(rate('가상B', '과제X 3차'), '30')).toBe(true); // 보통 붙여넣기에 맡김
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('[엑셀에서 붙여넣기]: 붙여넣을 자리 → 미리보기, 꺼 둔 열을 채우면 그 열을 켬', () => {
    open(base({ persons: [] }), { year: 2027 });
    fireEvent.click(screen.getByRole('button', { name: '엑셀에서 붙여넣기' }));
    fireEvent.paste(dialog().getByLabelText('엑셀에서 복사한 내용'), { clipboardData: { getData: () => '이름\t직급\t과제X\n가상A\t책임\t51' } });
    fireEvent.click(dialog().getByRole('button', { name: '반영' }));
    expect(heads().slice(0, 3)).toEqual(['이름', '직급', '연봉']);
    expect(current().persons[0]).toMatchObject({ name: '가상A', position: '책임' });
    expect(saved()).toEqual([[current().persons[0]!.id, 'x', 3, '2027-01', '2027-12', 51]]);
  });

  it('처음 화면: 안내와 예시 데이터', () => {
    open(dataset({}));
    fireEvent.click(within(screen.getByTestId('start-guide')).getByRole('button', { name: '예시 데이터로 둘러보기' }));
    expect(screen.queryByTestId('start-guide')).toBeNull();
    fireEvent.click(within(screen.getByTestId('sample-banner')).getByRole('button', { name: '예시 지우고 시작하기' }));
    expect(current().persons).toEqual([]);
  });
});

const saved = () => current().assignments.map((a) => [a.personId, a.projectId, a.autoYear, a.start, a.end, a.rate]);
const ctrlZ = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'z', ctrlKey: true });

describe('참여율 칸 입력', () => {
  it('숫자 → 자동 기간 배정, ? 또는 미정 → 미정, 0 → 불참, 입사일·퇴사일·과제 기간에 맞춰 자름', () => {
    const d = base();
    open({ ...d, persons: [{ ...d.persons[0]!, hireDate: '2027-03-02', resignDate: '2027-10-31' }, d.persons[1]!] }, { year: 2027 });
    type(rate('가상A', '과제X 3차'), '51');
    type(rate('가상A', '과제Y 3차'), '?');
    type(rate('가상B', '과제X 3차'), '미정');
    type(rate('가상B', '과제Y 3차'), '0%');
    expect(saved()).toEqual([
      ['a', 'x', 3, '2027-03-02', '2027-10', 51],
      ['a', 'y', 3, '2027-03-02', '2027-10', null],
      ['b', 'x', 3, '2027-01', '2027-12', null],
      ['b', 'y', 3, '2027-01', '2027-12', 0],
    ]);
    expect(rate('가상A', '과제X 3차').value).toBe('51%');
    expect(rate('가상A', '과제Y 3차').value).toBe('미정');
  });

  it('읽을 수 없는 값은 저장하지 않고 안내, Esc로 취소', () => {
    open(base({ assignments: [asg('x', 3, 30)] }), { year: 2027 });
    const el = rate('가상A', '과제X 3차');
    type(el, '101');
    expect(screen.getByRole('alert').textContent).toContain('0~100');
    fireEvent.keyDown(el, { key: 'Escape' });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(el.value).toBe('30%');
    expect(saved()).toHaveLength(1);
  });

  it('배정된 칸을 비우면 묻기: 미정으로 두기 / 이 해 참여 빼기 / 취소. 여러 연차에 걸친 배정은 그 연차만', () => {
    open(base({ assignments: [assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2025-04', end: '2027-12', rate: 30 })] }), { year: 2026 });
    const el = () => rate('가상A', '과제X 2차', 2026);
    act(() => el().focus());
    fireEvent.keyDown(el(), { key: 'Delete' });
    const ask = () => screen.getByRole('dialog', { name: /비우기$/ });
    expect(ask().textContent).toContain('미정으로 둘까요, 이 해 참여를 뺄까요?');
    fireEvent.click(within(ask()).getByRole('button', { name: '취소' }));
    expect(current().assignments).toHaveLength(1);
    type(el(), ''); // 글자를 지우고 Enter도 같음
    fireEvent.click(within(ask()).getByRole('button', { name: '미정으로 두기' }));
    expect(current().assignments.map((a) => [a.start, a.end, a.rate])).toEqual([['2025-04', '2025-12', 30], ['2026-01', '2026-12', null], ['2027-01', '2027-12', 30]]);
    fireEvent.keyDown(el(), { key: 'Delete' });
    fireEvent.click(within(ask()).getByRole('button', { name: '이 해 참여 빼기' }));
    expect(current().assignments.map((a) => a.start)).toEqual(['2025-04', '2027-01']);
    // 빈칸을 비우면 묻지 않음
    fireEvent.keyDown(el(), { key: 'Delete' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('키보드 이동: 방향키·Enter는 옆·아래 칸, 입력 중 좌우는 칸을 옮기지 않음', () => {
    open(base(), { year: 2027 });
    const focused = () => document.activeElement!.getAttribute('aria-label') ?? document.activeElement!.textContent;
    act(() => rate('가상A', '과제X 3차').focus());
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(focused()).toBe('가상A 과제Y 3차 2027년 참여율');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(focused()).toBe('가상B 과제Y 3차 2027년 참여율');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    type(rate('가상A', '과제X 3차'), '20');
    expect(focused()).toBe('가상B 과제X 3차 2027년 참여율');
    fireEvent.change(document.activeElement!, { target: { value: '30' } });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(focused()).toBe('가상B 과제X 3차 2027년 참여율');
    fireEvent.blur(document.activeElement!); // Tab·다른 곳 누르기 = 저장
    expect(saved().map((a) => a[5])).toEqual([20, 30]);
  });

  it('되돌리기: 마지막 입력 1회만(Ctrl+Z·버튼), 다른 화면에서 고친 뒤에는 되돌리지 않음', () => {
    open(base(), { year: 2027 });
    const button = () => screen.getByRole('button', { name: '되돌리기' }) as HTMLButtonElement;
    expect(button().disabled).toBe(true);
    type(rate('가상A', '과제X 3차'), '20');
    type(rate('가상B', '과제X 3차'), '30');
    ctrlZ();
    expect(saved().map((a) => a[5])).toEqual([20]);
    expect(button().disabled).toBe(true);
    ctrlZ();
    expect(saved()).toHaveLength(1);
    type(rate('가상A', '과제X 3차'), '40');
    fireEvent.click(button());
    expect(saved().map((a) => a[5])).toEqual([20]);
    type(rate('가상A', '과제X 3차'), '50');
    act(() => appStore.getState().setCompany({ size: 'large', specialistRegistered: false }));
    expect(button().disabled).toBe(true);
    // 글자를 쓰는 중의 Ctrl+Z는 표를 되돌리지 않음
    type(rate('가상A', '과제X 3차'), '60');
    act(() => rate('가상A', '과제Y 3차').focus());
    fireEvent.change(rate('가상A', '과제Y 3차'), { target: { value: '7' } });
    ctrlZ();
    expect(saved().map((a) => a[5])).toEqual([60]);
  });
});
