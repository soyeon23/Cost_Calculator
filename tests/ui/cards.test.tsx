// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { createSampleDataset } from '../../src/sample/sampleData';
import { appStore } from '../../src/store';
import { CardsPage } from '../../src/ui/cards/CardsPage';
import { navStore } from '../../src/ui/nav';
import { fmtNum } from '../../src/ui/util';
import { dataset, person, project, salary } from '../engine/fixtures';

const load = (d: Dataset) => appStore.getState().replaceDataset(d);
const current = () => appStore.getState().dataset;
const won = (n: number) => `${fmtNum(n)}원`;

/** 오른쪽 패널과 모든 카드의 금액·최대 참여율이 지금 데이터의 엔진 값(전체 기간)과 같은지 */
function expectMatchesEngine() {
  const d = current();
  const r = computeReport(d);
  expect(screen.getByTestId('panel-total').textContent).toBe(won(r.total.total));
  expect(screen.getByTestId('panel-cash-inkind').textContent).toBe(`현금 ${fmtNum(r.total.cash)} · 현물 ${fmtNum(r.total.inKind)}`);
  for (const p of d.projects) {
    const total = r.projects.find((x) => x.projectId === p.id)?.total.total ?? 0;
    expect(screen.getByTestId(`panel-project-${p.id}`).textContent).toMatch(new RegExp(`^${won(total)} \\(`));
  }
  for (const p of d.persons) {
    const pr = r.persons.find((x) => x.personId === p.id);
    expect(screen.getByTestId(`person-total-${p.id}`).textContent).toBe(won(pr?.total.total ?? 0));
    const bps = r.personMonths.filter((m) => m.personId === p.id).map((m) => m.totalBp);
    expect(screen.getByTestId(`max-rate-${p.id}`).textContent).toBe(`${bps.length ? Math.max(...bps) / 100 : 0}%`);
    // 펼친 카드: 소계·과제별 금액
    const sub = screen.queryByTestId(`subtotal-${p.id}`);
    if (sub) expect(sub.textContent).toBe(won(pr?.total.total ?? 0));
    for (const pj of d.projects) {
      const el = screen.queryByTestId(`amount-${p.id}-${pj.id}`);
      if (el) expect(el.textContent).toBe(won(pr?.byProject.find((x) => x.projectId === pj.id)?.total.total ?? 0));
    }
  }
  // 합계 = 엔진 합계의 단순 합 (화면에서 다시 반올림하지 않음)
  expect(r.projects.reduce((s, p) => s + p.total.total, 0)).toBe(r.total.total);
  return r;
}

const one = () =>
  dataset({
    persons: [person({ id: 'p1', name: '가나다', salaryByYear: { 2026: salary(36_000_000) } })],
    projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e9 } })],
  });

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ highlight: undefined, panel: undefined, addPersonOpen: false });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('카드 화면 금액 = 엔진 값 (전체 기간)', () => {
  it('예시 데이터: 패널 총액·과제별 배분, 카드 인건비·최대 참여율 (접힘)', () => {
    load(createSampleDataset());
    render(<CardsPage />);
    fireEvent.click(screen.getByRole('button', { name: '모두 접기' }));
    const r = expectMatchesEngine();
    expect(r.isComplete).toBe(false);
    expect(screen.getByText('미완성')).toBeTruthy();
  });

  it('예시 데이터: 모두 펼치면 카드 소계·과제별 금액도 엔진 값', () => {
    load(createSampleDataset());
    render(<CardsPage />);
    fireEvent.click(screen.getByRole('button', { name: '모두 펼치기' }));
    expect(screen.getAllByTestId(/^subtotal-/)).toHaveLength(current().persons.length);
    expectMatchesEngine();
    expect(screen.getAllByTestId(/^amount-/).length).toBe(new Set(current().assignments.map((a) => `${a.personId}-${a.projectId}`)).size);
  });

  it('오류가 없으면 미완성 표시 없음, 상태 배지는 사실만', () => {
    load({ ...one(), assignments: [{ id: 'a', personId: 'p1', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 50 }] });
    render(<CardsPage />);
    const r = expectMatchesEngine();
    expect(r.isComplete).toBe(true);
    expect(r.total.total).toBe(18_000_000);
    expect(screen.queryByText('미완성')).toBeNull();
    expect(screen.getByTestId('status-p1').textContent).toBe('합계 50%');
    expect(screen.getByTestId('count-p1').textContent).toBe('산입 1/5');
  });

  it('슬라이더·숫자 입력 → 기본값 배정 생성, 금액이 바로 엔진 값으로 갱신', () => {
    load(one());
    render(<CardsPage />);
    fireEvent.click(screen.getByLabelText('참여 없는 인원 숨기기')); // 배정 없는 인원은 기본 숨김
    fireEvent.click(screen.getByRole('button', { name: '모두 펼치기' }));
    fireEvent.click(screen.getByRole('button', { name: '⊕ 과제 배정 추가' }));
    fireEvent.click(within(screen.getByTestId('card-p1')).getByRole('button', { name: '과제' }));
    expect(current().assignments).toEqual([]); // 0% 행은 저장 안 함
    fireEvent.change(screen.getByLabelText('가나다 과제 참여율'), { target: { value: '25.55' } });
    expect(current().assignments).toMatchObject([{ personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12', role: 'member', rate: 25.55 }]);
    expectMatchesEngine();
    fireEvent.change(screen.getByLabelText('가나다 과제 참여율 슬라이더'), { target: { value: '40' } });
    expect(current().assignments[0]!.rate).toBe(40);
    fireEvent.click(screen.getByRole('button', { name: '1% 늘리기' }));
    expect(current().assignments[0]!.rate).toBe(41);
    const r = expectMatchesEngine();
    expect(r.total.total).toBe(14_760_000);
  });

  it('잘못된 참여율은 반영하지 않음', () => {
    load({ ...one(), assignments: [{ id: 'a', personId: 'p1', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 30 }] });
    render(<CardsPage />);
    fireEvent.click(screen.getByRole('button', { name: '모두 펼치기' }));
    const input = screen.getByLabelText('가나다 과제 참여율') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '150' } });
    fireEvent.change(input, { target: { value: '1.234' } });
    expect(current().assignments[0]!.rate).toBe(30);
    fireEvent.blur(input);
    expect(input.value).toBe('30');
  });
});

describe('배정 지우기', () => {
  it('기본값 배정은 확인 없이 삭제', () => {
    load({ ...one(), assignments: [{ id: 'a', personId: 'p1', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 30 }] });
    render(<CardsPage />);
    fireEvent.click(screen.getByRole('button', { name: '모두 펼치기' }));
    const input = screen.getByLabelText('가나다 과제 참여율');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(current().assignments).toEqual([]);
  });

  it('기본값이 아닌 배정(•)은 확인창, 취소하면 유지', () => {
    load({ ...one(), assignments: [{ id: 'a', personId: 'p1', projectId: 'pj', role: 'PI', start: '2026-03', end: '2026-12', rate: 30 }] });
    render(<CardsPage />);
    fireEvent.click(screen.getByRole('button', { name: '모두 펼치기' }));
    expect(screen.getByLabelText('가나다 과제 기간·역할·재원 (기본값 아님)')).toBeTruthy();
    vi.mocked(window.confirm).mockReturnValue(false);
    const input = screen.getByLabelText('가나다 과제 참여율') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(current().assignments).toHaveLength(1);
    expect(input.value).toBe('30');
  });
});

describe('카드 펼침·필터·검색', () => {
  it('오류·경고 카드만 기본 펼침', () => {
    load(createSampleDataset());
    render(<CardsPage />);
    const r = computeReport(current());
    const withProblem = new Set(r.issues.filter((i) => i.level !== 'info' && i.personId).map((i) => i.personId));
    for (const p of current().persons) {
      expect(screen.getByTestId(`card-${p.id}`).querySelector('[aria-expanded]')!.getAttribute('aria-expanded')).toBe(String(withProblem.has(p.id)));
    }
  });

  it('이름 검색과 과제 필터', () => {
    load(createSampleDataset());
    render(<CardsPage />);
    const d = current();
    fireEvent.change(screen.getByLabelText('이름 검색'), { target: { value: '김가상' } });
    expect(screen.getAllByTestId(/^card-/)).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('이름 검색'), { target: { value: '' } });
    const pj = d.projects[2]!;
    fireEvent.click(document.getElementById(`chip-${pj.id}`)!);
    const inProject = new Set(d.assignments.filter((a) => a.projectId === pj.id).map((a) => a.personId));
    expect(screen.getAllByTestId(/^card-/)).toHaveLength(inProject.size);
  });

  it('상한 초과 카드: 빨간 배지, 초과 구간 보기는 데이터를 바꾸지 않음', () => {
    load(createSampleDataset());
    render(<CardsPage />);
    const before = current();
    const lee = before.persons.find((p) => p.name === '이예시')!;
    const card = screen.getByTestId(`card-${lee.id}`);
    expect(within(card).getByTestId(`status-${lee.id}`).textContent).toBe('상한 초과 110% (2027-01~03)');
    fireEvent.click(within(card).getByRole('button', { name: '초과 구간 보기' }));
    const dialog = screen.getByRole('dialog', { name: '이예시 초과 구간' });
    const groups = within(dialog).getAllByTestId('exceed-group');
    expect(groups).toHaveLength(1);
    expect(groups[0]!.textContent).toContain('2027-01~03');
    expect(groups[0]!.textContent).toContain('합계 110%');
    expect(within(dialog).getAllByRole('button', { name: '기간 수정' }).length).toBeGreaterThanOrEqual(2);
    expect(current()).toBe(before);
  });

  it('과제 수 배지: 미산입 과제만 있는 인원은 산입 0, 말풍선에 제외 사유', () => {
    load(createSampleDataset());
    render(<CardsPage />);
    const d = current();
    const c = d.projects.find((p) => !p.countsTowardLimit)!;
    const only = d.persons.find((p) => d.assignments.filter((a) => a.personId === p.id).every((a) => a.projectId === c.id))!;
    const badge = screen.getByTestId(`count-${only.id}`);
    expect(badge.textContent).toBe('산입 0/5');
    expect(badge.title.split('\n')[0]).toBe(`산입: 없음 / 제외: ${c.name}(3책5공 미산입)`);
  });

  it('과제 칩: 과제명만 표시, 기간은 말풍선', () => {
    load(createSampleDataset());
    render(<CardsPage />);
    for (const p of current().projects) {
      const chip = document.getElementById(`chip-${p.id}`)!;
      expect(chip.textContent).toBe(p.name);
      expect(chip.title).toContain(`기간 ${p.periods[0]!.start}~`);
    }
  });

  it('급여는 기본 마스킹, 월 기준급여는 엔진 단가(연간총액÷12)', () => {
    load(createSampleDataset());
    render(<CardsPage />);
    fireEvent.click(screen.getByRole('button', { name: '모두 펼치기' }));
    const kim = current().persons.find((p) => p.name === '김가상')!;
    const unit = screen.getByTestId(`unit-price-${kim.id}`);
    expect(unit.textContent).toBe('●●●');
    fireEvent.click(screen.getByLabelText('급여 표시'));
    const latest = [...kim.salaryHistory].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)).at(-1)!;
    const c = latest.components;
    const annual = c.baseSalary + (c.include.allowances ? c.allowances : 0) + (c.include.bonus ? c.bonus : 0) + (c.include.insuranceEmployer ? c.insuranceEmployer : 0) + (c.include.severanceReserve ? c.severanceReserve : 0);
    expect(unit.textContent).toBe(won(Math.floor(annual / 12)));
    expect((screen.getByLabelText('김가상 기본급(연)') as HTMLInputElement).value).toBe(fmtNum(c.baseSalary));
  });
});

describe('연구원 추가', () => {
  it('이름+기본급 → 추정 표시, 참고(ESTIMATED_INPUT) 1건', () => {
    load(dataset({ projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-04', end: '2027-03' }] })] }));
    render(<CardsPage />);
    act(() => navStore.getState().setAddPerson(true));
    fireEvent.change(screen.getByLabelText('새 연구원 이름'), { target: { value: '홍가상' } });
    fireEvent.change(screen.getByLabelText('새 연구원 기본급(연)'), { target: { value: '48,000,000' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const p = current().persons[0]!;
    expect(p).toMatchObject({ name: '홍가상', hireDate: '2026-04-01', hireDateEstimated: true });
    expect(p.salaryHistory[0]!.components).toMatchObject({ baseSalary: 48_000_000, insuranceEmployer: 5_040_000, severanceReserve: 4_000_000 });
    expect(within(screen.getByTestId(`card-${p.id}`)).getByText('추정')).toBeTruthy();
    expect(computeReport(current()).issues.filter((i) => i.code === 'ESTIMATED_INPUT')).toHaveLength(1);
    expect(screen.getByText(/1명 추정값/)).toBeTruthy();
  });
});

describe('상태 배지: 오류 > 경고 > 참여율, 테두리와 같은 사유', () => {
  const pj = (id: string, name: string) => project({ id, name, periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e12 } });
  const asg = (id: string, personId: string, projectId: string, rate: number, role: 'PI' | 'member' = 'member') =>
    ({ id, personId, projectId, role, start: '2026-01', end: '2026-12', rate });

  it('퇴사 후 배정(오류)이 책임자 초과(경고)보다 먼저, 외 N건, 말풍선에 전체 목록', () => {
    load(
      dataset({
        persons: [person({ id: 'p', name: '가나다', resignDate: '2026-06-30', salaryByYear: { 2026: salary(36_000_000) } })],
        projects: [pj('a', 'A'), pj('b', 'B'), pj('c', 'C'), pj('d', 'D')],
        assignments: [asg('1', 'p', 'a', 10, 'PI'), asg('2', 'p', 'b', 10, 'PI'), asg('3', 'p', 'c', 10, 'PI'), asg('4', 'p', 'd', 10, 'PI')],
      }),
    );
    render(<CardsPage />);
    const badge = screen.getByTestId('status-p');
    // 퇴사 후 6개월 × 배정 4건 = 계상 제외 24개월 (엔진 excluded 기준)
    expect(badge.textContent).toBe('퇴사 후 배정 24개월 외 1건');
    expect(badge.title).toBe('오류 퇴사 후 배정 24개월\n경고 책임자 4/3 (2026-01~12)'); // 엔진은 퇴사 후 달도 과제 수에 셈 (배정이 남아 있으므로)
    expect(badge.className).toContain('bg-red-100');
    expect(screen.getByTestId('card-p').className).toContain('border-red-400');
  });

  it('경고만 있으면 주황 배지·주황 테두리 (동시수행)', () => {
    load(
      dataset({
        persons: [person({ id: 'p', name: '가나다', salaryByYear: { 2026: salary(36_000_000) } })],
        projects: ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => pj(x, x.toUpperCase())),
        assignments: ['a', 'b', 'c', 'd', 'e', 'f'].map((x, i) => asg(String(i), 'p', x, 10)),
      }),
    );
    render(<CardsPage />);
    const badge = screen.getByTestId('status-p');
    expect(badge.textContent).toBe('동시수행 6/5 (2026-01~12)');
    expect(badge.className).toContain('bg-orange-100');
    expect(screen.getByTestId('card-p').className).toContain('border-orange-300');
  });

  it('휴직 중 배정, 예시 데이터의 상한 초과', () => {
    load(createSampleDataset());
    render(<CardsPage />);
    const lee = current().persons.find((p) => p.name === '이예시')!;
    expect(screen.getByTestId(`status-${lee.id}`).textContent).toBe('상한 초과 110% (2027-01~03)');
    const yoon = current().persons.find((p) => p.name === '윤인상')!;
    act(() => appStore.getState().upsertPerson({ ...yoon, leaves: [{ start: '2027-06', end: '2027-11', type: '육아휴직' }] }));
    expect(screen.getByTestId(`status-${yoon.id}`).textContent).toBe('휴직 중 배정 6개월');
  });
});

describe('참여 없는 인원 숨기기', () => {
  const data = () =>
    dataset({
      persons: [
        person({ id: 'p1', name: '가', salaryByYear: { 2026: salary(36_000_000) } }),
        person({ id: 'p2', name: '나', salaryByYear: { 2026: salary(36_000_000) } }),
        person({ id: 'p3', name: '다', salaryByYear: { 2026: salary(36_000_000) } }),
        person({ id: 'p4', name: '라', salaryByYear: { 2026: salary(36_000_000) } }),
      ],
      projects: [project({ id: 'pj', name: '과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] })],
      assignments: [{ id: 'a', personId: 'p2', projectId: 'pj', role: 'member', start: '2026-01', end: '2026-12', rate: 30 }],
      externalParticipations: [{ id: 'x', personId: 'p4', title: '외부', organization: '가상대', role: 'member', start: '2026-01', end: '2026-03', rate: 10 }],
    });

  it('기본으로 숨김, 숨긴 수 표시, 끄면 맨 아래 (외부 과제만 있는 인원은 참여)', () => {
    load(data());
    render(<CardsPage />);
    expect((screen.getByLabelText('참여 없는 인원 숨기기') as HTMLInputElement).checked).toBe(true);
    expect(screen.getAllByTestId(/^card-/).map((e) => e.dataset.testid)).toEqual(['card-p2', 'card-p4']);
    expect(screen.getByTestId('shown-count').textContent).toBe('표시 2명 / 전체 4명 · 비참여 2명 숨김');
    fireEvent.click(screen.getByLabelText('참여 없는 인원 숨기기'));
    expect(screen.getAllByTestId(/^card-/).map((e) => e.dataset.testid)).toEqual(['card-p2', 'card-p4', 'card-p1', 'card-p3']);
    expect(screen.getByTestId('shown-count').textContent).toBe('표시 4명 / 전체 4명');
  });

  it('연구원 추가 직후에는 배정이 없어도 표시', () => {
    load(data());
    render(<CardsPage />);
    act(() => navStore.getState().setAddPerson(true));
    fireEvent.change(screen.getByLabelText('새 연구원 이름'), { target: { value: '홍가상' } });
    fireEvent.change(screen.getByLabelText('새 연구원 기본급(연)'), { target: { value: '48000000' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const p = current().persons.at(-1)!;
    expect(screen.getByTestId(`card-${p.id}`)).toBeTruthy();
  });
});
