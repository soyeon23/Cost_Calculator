// @vitest-environment jsdom
/** 과제 패널: 월 중 계산 방식 · 일 단위 연차 기간 (A3, D37) */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { appStore } from '../../src/store';
import { navStore } from '../../src/ui/nav';
import { NEW_PROJECT, ProjectPanel } from '../../src/ui/panels/ProjectPanel';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  navStore.setState({ highlight: undefined, panel: undefined, addPersonOpen: false, tab: 'calc' });
  void appStore.getState().setSettlement(true); // 급여 정산 기능을 켰을 때의 화면 (D70)
  appStore.getState().replaceDataset(dataset({ projects: [project({ id: 'old', name: '이전 과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] })] }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** 날짜 칸에 쓰고 칸을 벗어남 (그때 형식을 바꾸고 연차를 나눔) */
const fill = (label: string, value: string) => {
  const el = screen.getByLabelText(label);
  fireEvent.focus(el);
  fireEvent.change(el, { target: { value } });
  fireEvent.blur(el);
};
const valueOf = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;

describe('날짜 입력 형식 (fix-batch-3)', () => {
  it('숫자만 넣어도 칸을 벗어나면 YYYY-MM-DD로 바뀌고 연차가 나뉨, 쓰는 중에는 나누지 않음', () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    fill('협약 시작', '20260101');
    expect(valueOf('협약 시작')).toBe('2026-01-01');
    const end = screen.getByLabelText('협약 종료');
    fireEvent.focus(end);
    fireEvent.change(end, { target: { value: '20271231' } });
    expect(screen.queryByLabelText('1차년도 시작월')).toBeNull();
    expect(screen.queryByText('날짜 형식을 확인하세요(예: 2025-04-01)')).toBeNull();
    fireEvent.keyDown(end, { key: 'Enter' }); // Enter로도 정해짐
    expect(valueOf('협약 종료')).toBe('2027-12-31');
    expect([1, 2].map((y) => [valueOf(`${y}차년도 시작월`), valueOf(`${y}차년도 종료월`)])).toEqual([['2026-01', '2026-12'], ['2027-01', '2027-12']]);
  });

  it.each(['2025-02-30', '내년 3월', '250401'])("읽을 수 없는 값 '%s': 칸 아래 안내, 연차를 나누지 않고 저장도 막음", (bad) => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    fireEvent.change(screen.getAllByRole('textbox').find((e) => e.getAttribute('aria-label') === null)!, { target: { value: '가상 날짜 과제' } });
    fill('협약 시작', bad);
    fill('협약 종료', '2027-12');
    expect(screen.getByText('날짜 형식을 확인하세요(예: 2025-04-01)')).toBeTruthy();
    expect(screen.queryByLabelText('1차년도 시작월')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    expect(screen.getByText('협약 시작: 날짜 형식을 확인하세요(예: 2025-04-01)')).toBeTruthy();
    expect(appStore.getState().dataset.projects).toHaveLength(1);
  });

  it('연차를 고친 뒤 협약 기간 칸을 그냥 지나가면 다시 나누지 않음', () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    fill('협약 시작', '2026-01');
    fill('협약 종료', '2026-12');
    fill('1차년도 종료월', '20261130');
    expect(valueOf('1차년도 종료월')).toBe('2026-11-30');
    fireEvent.focus(screen.getByLabelText('협약 종료'));
    fireEvent.blur(screen.getByLabelText('협약 종료'));
    expect(valueOf('1차년도 종료월')).toBe('2026-11-30');
  });
});

describe('연차 다시 나누기 · + 연차 (D40, fix-batch-3)', () => {
  const periodsOf = () => {
    const out: string[][] = [];
    for (let y = 1; screen.queryByLabelText(`${y}차년도 시작월`); y++) out.push([valueOf(`${y}차년도 시작월`), valueOf(`${y}차년도 종료월`)]);
    return out;
  };
  /** 이전 12개월 분할로 저장된 과제: 2025-04-01~2028-03-31 */
  const OLD = [['2025-04', '2026-03'], ['2026-04', '2027-03'], ['2027-04', '2028-03']];
  const NEW = [['2025-04', '2025-12'], ['2026-01', '2026-12'], ['2027-01', '2027-12'], ['2028-01', '2028-03']];
  const load = (over: Partial<Project> = {}) => {
    const pj = project({
      id: 'y3',
      name: '가상 3년 과제',
      periods: OLD.map(([start, end], i) => ({ year: i + 1, start: start!, end: end! })),
      laborCostCapByYear: { 2: 50_000_000 },
      ...over,
    });
    appStore.getState().replaceDataset(dataset({ projects: [pj] }));
    render(<ProjectPanel projectId="y3" />);
  };
  const savedProject = () => appStore.getState().dataset.projects[0]!;
  const save = () => fireEvent.click(screen.getByRole('button', { name: '저장' }));
  const lastMessage = () => vi.mocked(window.confirm).mock.calls.at(-1)![0] as string;

  it('저장된 연차는 열고 저장해도 그대로 (자동으로 다시 나누지 않음)', () => {
    load();
    expect(periodsOf()).toEqual(OLD);
    fireEvent.focus(screen.getByLabelText('협약 종료'));
    fireEvent.blur(screen.getByLabelText('협약 종료'));
    save();
    expect(savedProject().periods.map((x) => [x.start, x.end])).toEqual(OLD);
    expect(savedProject().laborCostReviewYears).toBeUndefined();
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('다시 나누기: 전 → 후 확인창, 값은 두고 확인 필요, 저장하면 참고 항목', () => {
    load();
    fireEvent.click(screen.getByRole('button', { name: '1월~12월로 다시 나누기' }));
    expect(lastMessage()).toContain('2차 2026-04~2027-03 → 2026-01~2026-12');
    expect(lastMessage()).toContain('4차 (없음) → 2028-01~2028-03');
    expect(lastMessage()).not.toContain('협약 기준과');
    expect(periodsOf()).toEqual(NEW);
    expect(screen.getByTestId('cost-review-2').textContent).toContain('기간이 바뀐 연차 — 협약 인건비 확인 필요');
    expect(screen.queryByTestId('cost-review-1')).toBeNull();
    save();
    expect(savedProject()).toMatchObject({ laborCostCapByYear: { 2: 50_000_000 }, laborCostReviewYears: [2] });
    const issues = computeReport(appStore.getState().dataset).issues.filter((i) => i.code === 'LABOR_COST_REVIEW');
    expect(issues).toMatchObject([{ level: 'info', projectId: 'y3', projectYear: 2 }]);
  });

  it.each(['확인 누르기', '값 고치기'])('확인 필요는 %s로 사라지고 저장에도 남지 않음', (how) => {
    load({ laborCostReviewYears: [2] });
    expect(screen.getByTestId('cost-review-2')).toBeTruthy();
    if (how === '확인 누르기') fireEvent.click(screen.getByRole('button', { name: '2차년도 협약 인건비 확인' }));
    else fireEvent.change(screen.getByLabelText('2차년도 협약 인건비 현금'), { target: { value: '60000000' } });
    expect(screen.queryByTestId('cost-review-2')).toBeNull();
    save();
    expect(savedProject().laborCostReviewYears).toBeUndefined();
    expect(savedProject().laborCostCapByYear).toEqual({ 2: 50_000_000 });
    expect(savedProject().laborCostAgreedByYear).toEqual(how === '확인 누르기' ? undefined : { 2: { cash: 60_000_000 } });
  });

  it('손으로 고친 연차가 있을 때 협약 기간을 바꾸면 물어보고, 취소하면 그대로 + 다름 표시', () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    fill('협약 시작', '2025-04-01');
    fill('협약 종료', '2026-12-31');
    fill('1차년도 종료월', '2025-11');
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fill('협약 종료', '2027-12-31');
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(periodsOf()).toEqual([['2025-04', '2025-11'], ['2026-01', '2026-12']]);
    expect(screen.getByTestId('periods-differ').textContent).toContain('연차가 협약 기간과 다름');
    fireEvent.click(screen.getByRole('button', { name: '+ 연차' }));
    expect(periodsOf().at(-1)).toEqual(['2027-01', '2027-12']);
    fireEvent.click(screen.getByRole('button', { name: '1월~12월로 다시 나누기' }));
    expect(periodsOf()).toEqual([['2025-04', '2025-12'], ['2026-01', '2026-12'], ['2027-01', '2027-12']]);
  });

  it('고치지 않았고 값도 없으면 협약 기간을 바꿔도 묻지 않고 다시 나눔', () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    fill('협약 시작', '20250401');
    fill('협약 종료', '20271231');
    expect(periodsOf()).toEqual([['2025-04', '2025-12'], ['2026-01', '2026-12'], ['2027-01', '2027-12']]);
    fill('협약 종료', '20260630');
    expect(periodsOf()).toEqual([['2025-04', '2025-12'], ['2026-01', '2026-06']]);
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('+ 연차: 협약 기간이 비면 먼저 넣으라고, 다 나뉘었으면 안내', () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    const add = screen.getByRole('button', { name: '+ 연차' });
    fireEvent.click(add);
    expect(screen.getByText('협약 기간을 먼저 넣으세요')).toBeTruthy();
    expect(periodsOf()).toEqual([]);
    fill('협약 시작', '2025-04-16');
    fill('협약 종료', '2026-06-15');
    fireEvent.click(add);
    expect(screen.getByText('협약 기간이 모두 나뉘었어요')).toBeTruthy();
    expect(periodsOf()).toEqual([['2025-04-16', '2025-12'], ['2026-01', '2026-06-15']]);
    fireEvent.click(screen.getByRole('button', { name: '마지막 연차 삭제' }));
    expect(screen.queryByText('협약 기간이 모두 나뉘었어요')).toBeNull();
    fireEvent.click(add);
    expect(periodsOf().at(-1)).toEqual(['2026-01', '2026-06-15']);
  });

  it('협약 기준이 있으면 확인창에 안내, 없어지는 연차의 값은 목록으로 보이고 확인하면 지움', () => {
    load({
      laborCostCapByYear: { 1: 10_000_000, 3: 70_000_000 },
      costMethod: 'finalRate',
      finalRateAdjust: { 3: { target: 1_000_000, personId: 'p1' } },
      stages: [{ name: '1단계', fromYear: 1, toYear: 3 }],
    });
    fireEvent.click(screen.getByRole('button', { name: '협약 기준으로 저장' }));
    const before = savedProject().agreements!;
    fill('협약 종료', '2026-06');
    expect(lastMessage()).toContain('협약 기준과 연차 기간이 달라집니다. 협약 변경 승인 후 새 협약 기준을 저장하세요');
    expect(lastMessage()).toContain('확인하면 지웁니다');
    expect(lastMessage()).toContain('3차 협약 인건비 기존 합계 70,000,000원');
    expect(lastMessage()).toContain('3차 끝자리 조정');
    expect(lastMessage()).toContain("단계 '1단계'의 3~3차");
    save();
    expect(savedProject()).toMatchObject({ laborCostCapByYear: { 1: 10_000_000 }, laborCostReviewYears: [1], stages: [{ name: '1단계', fromYear: 1, toYear: 2 }] });
    expect(savedProject().finalRateAdjust).toBeUndefined();
    expect(savedProject().agreements).toEqual(before);
  });
});

describe('참여 인원 → 참여율 현황 (수정 묶음 3, D61)', () => {
  const load = () =>
    appStore.getState().replaceDataset(
      dataset({
        persons: [person({ id: 'a', name: '가상A' })],
        projects: [project({ id: 'x', name: '과제X', periods: [{ year: 1, start: '2023-01', end: '2023-12' }, { year: 2, start: '2024-01', end: '2024-12' }] })],
        assignments: [1, 2].map((y) => assignment({ personId: 'a', projectId: 'x', start: `${2022 + y}-01`, end: `${2022 + y}-12`, rate: 10, autoYear: y })),
      }),
    );
  const link = () => screen.getByRole('button', { name: '참여율 현황에서 이 과제 보기' });

  it('참여 인원 표 대신 링크: 과제로 거른 참여율 현황을 엶', () => {
    load();
    render(<ProjectPanel projectId="x" />);
    expect(screen.getByTestId('project-people-count').textContent).toBe('참여 인원 1명');
    expect(screen.queryByRole('button', { name: '인원 불러오기' })).toBeNull();
    fireEvent.click(link());
    expect(window.confirm).not.toHaveBeenCalled();
    expect(navStore.getState()).toMatchObject({ tab: 'sheet', panel: undefined, sheet: { projectId: 'x' } });
  });

  it('저장하지 않은 변경이 있으면 확인하고 이동', () => {
    load();
    act(() => navStore.setState({ tab: 'calc' }));
    render(<ProjectPanel projectId="x" />);
    fireEvent.change(screen.getByDisplayValue('과제X'), { target: { value: '과제X 수정' } });
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(link());
    expect(window.confirm).toHaveBeenCalledWith('저장하지 않은 과제 변경이 있습니다.\n저장하지 않고 이동할까요?');
    expect(navStore.getState().tab).toBe('calc');
  });

  it('새 과제를 추가하면 패널이 그 과제로 이어지고 링크가 보임', () => {
    appStore.getState().replaceDataset(dataset({}));
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    expect(screen.queryByRole('button', { name: '참여율 현황에서 이 과제 보기' })).toBeNull();
    fireEvent.change(document.querySelector('[role=dialog] input')!, { target: { value: '새 과제' } });
    for (const [label, v] of [['협약 시작', '20250401'], ['협약 종료', '20271231']] as const) {
      const el = screen.getByLabelText(label);
      fireEvent.focus(el);
      fireEvent.change(el, { target: { value: v } });
      fireEvent.blur(el);
    }
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const id = appStore.getState().dataset.projects[0]!.id;
    expect(navStore.getState().panel).toEqual({ kind: 'project', id });
    cleanup();
    render(<ProjectPanel projectId={id} />);
    expect(screen.getByTestId('project-people-count').textContent).toBe('참여 인원 없음');
    expect(link()).toBeTruthy();
  });
});

describe('월 중 계산 방식', () => {
  it('이전 과제(값 없음)는 한 달로 표시, 건드리지 않고 저장하면 값 없음 그대로', () => {
    render(<ProjectPanel projectId="old" />);
    expect((screen.getByLabelText('월 중 계산 방식') as HTMLSelectElement).value).toBe('full');
    expect(screen.queryByTestId('project-tags')).toBeNull(); // 이전 과제: 이름표 없음
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.projects[0]).not.toHaveProperty('partialMonth');
  });

  it('새 과제 기본값은 일할, 반월을 고르면 기관 관행 안내, 연차 기간에 날짜 입력', () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    expect((screen.getByLabelText('월 중 계산 방식') as HTMLSelectElement).value).toBe('daily');
    // 새 과제의 기본 이름표 (D38)
    expect([...screen.getByTestId('project-tags').querySelectorAll('span span')].map((e) => e.textContent)).toEqual(['월 중 계산: 일할', '반올림: 천 원 · 구간 행별']);
    // 새 과제 반올림 기본값: 천 원 · 구간 행별 (D38)
    expect((screen.getByRole('checkbox', { name: /^프리셋 그대로/ }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText('반올림 단위') as HTMLSelectElement).value).toBe('1000');
    expect((screen.getByLabelText('반올림 위치') as HTMLSelectElement).value).toBe('row');
    expect(screen.getByText("계획서·협약 표는 '천 원 · 구간 행별', 월 집행액은 '원 · 월별'")).toBeTruthy();
    fireEvent.change(screen.getByLabelText('월 중 계산 방식'), { target: { value: 'half' } });
    expect(screen.getByTestId('partial-note').textContent).toContain('고시 기준이 아닌 기관 관행 — 전문기관 지침 확인');
    fireEvent.change(screen.getAllByRole('textbox').find((e) => e.getAttribute('aria-label') === null)!, { target: { value: '가상 새 과제' } });
    fill('협약 시작', '2026-07-16');
    fill('협약 종료', '2026-12-31');
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const saved = appStore.getState().dataset.projects.find((p) => p.name === '가상 새 과제')!;
    expect(saved).toMatchObject({ partialMonth: 'half', roundingOverride: { unit: 1000, position: 'row' }, periods: [{ year: 1, start: '2026-07-16', end: '2026-12' }] });
  });
});

describe('과제 속성 (D48)', () => {
  it("중앙행정기관·전문기관 저장, 이름표에는 정보성 항목을 빼고 계산·점검 설정만", () => {
    render(<ProjectPanel projectId="old" />);
    const summary = () => screen.getByTestId('project-advanced').querySelector('summary')!.textContent!;
    for (const [label, value] of [['중앙행정기관', ' 예시부 '], ['전문기관', '예시평가원'], ['사업명', '예시 사업'], ['공고일', '2026-01-05']] as const) fill(label, value);
    for (const t of ['예시부', '예시평가원', '예시 사업', '공고일', '전담기관']) expect(summary()).not.toContain(t);
    fireEvent.click(screen.getByRole('checkbox', { name: /3책5공/ }));
    expect(summary()).toContain('3책5공: 산입 안 함');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.projects[0]).toMatchObject({ ministry: '예시부', agency: '예시평가원', businessName: '예시 사업', announceDate: '2026-01-05' });
  });
});

describe('금액 반올림 (D38)', () => {
  it('기본은 프리셋 그대로(값 없음), 해제하면 천 원 · 구간 행별, 단위·위치를 바꿔 저장', () => {
    render(<ProjectPanel projectId="old" />);
    const keep = screen.getByRole('checkbox', { name: /^프리셋 그대로/ }) as HTMLInputElement;
    expect(keep.checked).toBe(true);
    fireEvent.click(keep);
    expect((screen.getByLabelText('반올림 위치') as HTMLSelectElement).value).toBe('row');
    fireEvent.change(screen.getByLabelText('반올림 단위'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('반올림 위치'), { target: { value: 'month' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.projects[0]!.roundingOverride).toEqual({ unit: 1, position: 'month' });
  });

  it('방법: 기본 버림(값 없음), 반올림을 고르면 저장 (D47)', () => {
    render(<ProjectPanel projectId="old" />);
    fireEvent.click(screen.getByRole('checkbox', { name: /^프리셋 그대로/ }));
    expect((screen.getByLabelText('반올림 방법') as HTMLSelectElement).value).toBe('floor');
    fireEvent.change(screen.getByLabelText('반올림 방법'), { target: { value: 'round' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.projects[0]!.roundingOverride).toEqual({ unit: 1000, position: 'row', mode: 'round' });
  });
});

describe('계상 표기 방식 (D39)', () => {
  it('기본은 구간별 분리(값 없음), 최종 참여율 + 1차년도 끝자리 조정을 저장', () => {
    const d = appStore.getState().dataset;
    appStore.getState().replaceDataset({
      ...d,
      persons: [person({ id: 'B', name: '가상B' })],
      assignments: [assignment({ id: 'b1', personId: 'B', projectId: 'old', start: '2026-01', end: '2026-12', rate: 40 })],
    });
    render(<ProjectPanel projectId="old" />);
    expect((screen.getByLabelText('계상 표기 방식') as HTMLSelectElement).value).toBe('segment');
    fireEvent.change(screen.getByLabelText('계상 표기 방식'), { target: { value: 'finalRate' } });
    fireEvent.change(screen.getByLabelText('1차년도 목표 금액'), { target: { value: '26,500,000' } });
    expect((screen.getByLabelText('1차년도 조정 인원') as HTMLSelectElement).value).toBe('B');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.projects[0]).toMatchObject({ costMethod: 'finalRate', finalRateAdjust: { 1: { target: 26_500_000, personId: 'B' } } });
  });
});

describe('연차별 계상액 · 연구수당 한도 (B3)', () => {
  it('모든 연차의 값, 연구수당 한도 = 연차 인건비 × 20%', () => {
    appStore.getState().replaceDataset(
      dataset({
        persons: [person({ id: 'B', name: '가상B', salaryByYear: { 2026: salary(48_000_000), 2027: salary(48_000_000) } })],
        projects: [project({ id: 'old', name: '이전 과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }, { year: 2, start: '2027-01', end: '2027-06' }] })],
        assignments: [assignment({ id: 'b1', personId: 'B', projectId: 'old', start: '2026-01', end: '2027-06', rate: 50 })],
      }),
    );
    render(<ProjectPanel projectId="old" />);
    expect(screen.getByTestId('allowance-1').textContent).toBe('4,800,000');
    expect(screen.getByTestId('allowance-2').textContent).toBe('2,400,000');
  });
});

describe('과제 추가: 필수 항목 먼저, 협약 기간 자동 분할, 추가 설정 접힘 (C11)', () => {
  it('시작은 빈칸·연차 없음 → 협약 기간을 넣으면 1월~12월 단위 연차, 연차를 고쳐 저장', () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    expect((screen.getByLabelText('협약 시작') as HTMLInputElement).value).toBe('');
    expect(screen.queryByLabelText('1차년도 시작월')).toBeNull();
    expect(screen.getByText('협약 기간을 넣으면 연차가 만들어져요')).toBeTruthy();
    // 추가 설정은 접혀 있고, 새 과제의 계산 방식 이름표가 제목에 보임
    const adv = screen.getByTestId('project-advanced') as HTMLDetailsElement;
    expect(adv.open).toBe(false);
    expect(adv.querySelector('summary')!.textContent).toContain('기본값과 다른 항목 2개');
    expect(adv.querySelector('summary')!.textContent).toContain('반올림: 천 원 · 구간 행별');
    fireEvent.change(screen.getAllByRole('textbox').find((e) => e.getAttribute('aria-label') === null)!, { target: { value: '가상 다년 과제' } });
    fill('협약 시작', '2026-04');
    fill('협약 종료', '2028-12');
    expect([1, 2, 3].map((y) => [valueOf(`${y}차년도 시작월`), valueOf(`${y}차년도 종료월`)])).toEqual([
      ['2026-04', '2026-12'],
      ['2027-01', '2027-12'],
      ['2028-01', '2028-12'],
    ]);
    expect(window.confirm).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('2차년도 협약 인건비 현금'), { target: { value: '50,000,000' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const saved = appStore.getState().dataset.projects.find((p) => p.name === '가상 다년 과제')!;
    expect(saved.periods).toHaveLength(3);
    expect(saved.laborCostAgreedByYear).toEqual({ 2: { cash: 50_000_000 } });
    expect(saved.laborCostCapByYear).toBeUndefined();
  });

  it('협약 기간 없이 추가하면 오류', () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    fireEvent.change(screen.getAllByRole('textbox').find((e) => e.getAttribute('aria-label') === null)!, { target: { value: '가상' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    expect(screen.getByText(/협약 기간: 입력 필요/)).toBeTruthy();
  });
});

describe('협약 인건비 칸 (D46, fix-batch-3)', () => {
  const load = (over: Partial<Project> = {}) => {
    appStore.getState().replaceDataset(dataset({ projects: [project({ id: 'c', name: '가상', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], ...over })] }));
    render(<ProjectPanel projectId="c" />);
  };
  const put = (fund: '현금' | '현물', value: string) => fireEvent.change(screen.getByLabelText(`1차년도 협약 인건비 ${fund}`), { target: { value } });
  const total = () => screen.getByTestId('agreed-total-1').textContent;
  const save = () => fireEvent.click(screen.getByRole('button', { name: '저장' }));
  const saved = () => appStore.getState().dataset.projects[0]!;

  it('현금·현물을 넣으면 합계를 계산해 보여 주고, 둘 다 저장', () => {
    load();
    expect(screen.getByText('사업계획서(협약서) 사업비 표의 해당 연차 인건비 금액')).toBeTruthy();
    put('현금', '30000000');
    expect(total()).toBe('-');
    put('현물', '70,000,000');
    expect(total()).toBe('100,000,000');
    save();
    expect(saved().laborCostAgreedByYear).toEqual({ 1: { cash: 30_000_000, inKind: 70_000_000 } });
  });

  it('기존 합계: 그대로 보이고 열어서 저장해도 유지, 둘 다 채우면 새 합계 + 다르면 표시', () => {
    load({ laborCostCapByYear: { 1: 120_000_000 } });
    expect(total()).toBe('120,000,000');
    expect(screen.getByTestId('legacy-total-1').textContent).toContain('기존 합계');
    expect(valueOf('1차년도 협약 인건비 현금')).toBe(''); // 짐작해서 나누지 않음
    put('현금', '30000000');
    expect(total()).toBe('120,000,000');
    put('현물', '70000000');
    expect(total()).toBe('100,000,000');
    expect(screen.getByTestId('legacy-total-1').textContent).toContain('기존 합계 120,000,000과 다름');
    put('현물', '90000000');
    expect(screen.queryByTestId('legacy-total-1')).toBeNull();
    save();
    expect(saved()).toMatchObject({ laborCostCapByYear: { 1: 120_000_000 }, laborCostAgreedByYear: { 1: { cash: 30_000_000, inKind: 90_000_000 } } });
  });

  it('기존 합계 지우기', () => {
    load({ laborCostCapByYear: { 1: 120_000_000 } });
    fireEvent.click(screen.getByRole('button', { name: '1차년도 기존 합계 지우기' }));
    expect(total()).toBe('-');
    save();
    expect(saved().laborCostCapByYear).toBeUndefined();
  });
});

describe('협약 기준 (B1, D41)', () => {
  const load = () => {
    const pj = project({ id: 'pj', name: '가상 협약 과제', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e12 } });
    appStore.getState().replaceDataset(
      dataset({
        persons: [person({ id: 'p1', name: '가상', salaryByYear: { 2026: salary(48_000_000) } })],
        projects: [pj],
        assignments: [assignment({ id: 'a1', personId: 'p1', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 50, fundSource: 'cashNewHire' })],
      }),
    );
    render(<ProjectPanel projectId="pj" />);
  };
  const setRate = (rate: number) =>
    act(() => appStore.getState().upsertAssignment({ ...appStore.getState().dataset.assignments[0]!, rate }));

  it('미저장 안내 → 저장하면 목록에 기준, 금액이 바뀌면 연차별 사전 승인 필요', () => {
    load();
    expect(screen.getByTestId('agreement-none').textContent).toContain('협약 기준 미저장');
    fireEvent.click(screen.getByRole('button', { name: '협약 기준으로 저장' }));
    const snaps = appStore.getState().dataset.projects[0]!.agreements!;
    expect(snaps.map((s) => [s.label, s.cells])).toEqual([['최초 협약', [{ projectYear: 1, fundSource: 'cashNewHire', amount: 24_000_000 }]]]);
    expect(screen.getByTestId('agreement-list').textContent).toContain('최초 협약기준');
    expect(screen.getByTestId('agreement-diff-1').textContent).not.toContain('사전 승인 필요');

    setRate(40);
    const row = screen.getByTestId('agreement-diff-1');
    expect(row.textContent).toContain('사전 승인 필요(제73조①제4호)');
    expect(row.textContent).toContain('24,000,000 → 19,200,000');
    expect(row.textContent).toContain('−4,800,000');
  });

  it('두 번째 저장은 기본 이름 "1차 변경 승인", 최신이 기준 · 기준 삭제는 확인창', () => {
    load();
    fireEvent.click(screen.getByRole('button', { name: '협약 기준으로 저장' }));
    setRate(40);
    expect((screen.getByLabelText('협약 기준 이름') as HTMLInputElement).placeholder).toBe('1차 변경 승인');
    fireEvent.click(screen.getByRole('button', { name: '협약 기준으로 저장' }));
    expect(appStore.getState().dataset.projects[0]!.agreements!.map((s) => s.label)).toEqual(['최초 협약', '1차 변경 승인']);
    expect(screen.getByTestId('agreement-diff-1').textContent).not.toContain('사전 승인 필요');

    vi.mocked(window.confirm).mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: '1차 변경 승인 삭제' }));
    expect(vi.mocked(window.confirm).mock.calls.at(-1)![0]).toContain("기준이 '최초 협약'(으)로 바뀝니다");
    expect(appStore.getState().dataset.projects[0]!.agreements!.map((s) => s.label)).toEqual(['최초 협약']);
    expect(screen.getByTestId('agreement-diff-1').textContent).toContain('사전 승인 필요');
  });

  it('과제에 오류가 있으면 확인창 (취소하면 저장 안 함)', () => {
    load();
    act(() => appStore.getState().upsertAssignment(assignment({ id: 'bad', personId: 'p1', projectId: 'pj', start: '2027-01', end: '2027-01', rate: 10, fundSource: 'inKind' })));
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: '협약 기준으로 저장' }));
    expect(vi.mocked(window.confirm).mock.calls.at(-1)![0]).toContain('오류 1건이 있는 상태로');
    expect(appStore.getState().dataset.projects[0]!.agreements).toBeUndefined();
  });
});

describe('사업명·단계 (D41, 별지 제3호서식용)', () => {
  const twoYears = () => {
    render(<ProjectPanel projectId={NEW_PROJECT} />);
    fireEvent.change(screen.getAllByRole('textbox').find((e) => e.getAttribute('aria-label') === null)!, { target: { value: '가상 단계 과제' } });
    fill('협약 시작', '2026-04');
    fill('협약 종료', '2027-12');
  };

  it('사업명과 단계를 저장, 제목 이름표에 표시', () => {
    twoYears();
    fireEvent.change(screen.getByLabelText('사업명'), { target: { value: '가상 기술개발사업' } });
    fireEvent.click(screen.getByRole('button', { name: '+ 단계' }));
    expect((screen.getByLabelText('1번째 단계 이름') as HTMLInputElement).value).toBe('1단계');
    fireEvent.change(screen.getByLabelText('1번째 단계 끝 연차'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: '+ 단계' }));
    expect((screen.getByLabelText('2번째 단계 시작 연차') as HTMLSelectElement).value).toBe('2');
    expect(screen.getByTestId('project-advanced').querySelector('summary')!.textContent).toContain('단계: 2개');
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    const saved = appStore.getState().dataset.projects.find((p) => p.name === '가상 단계 과제')!;
    expect(saved.businessName).toBe('가상 기술개발사업');
    expect(saved.stages).toEqual([
      { name: '1단계', fromYear: 1, toYear: 1 },
      { name: '2단계', fromYear: 2, toYear: 2 },
    ]);
  });

  it('단계 연차가 겹치거나 없는 연차면 오류', () => {
    twoYears();
    fireEvent.click(screen.getByRole('button', { name: '+ 단계' }));
    fireEvent.click(screen.getByRole('button', { name: '+ 단계' }));
    fireEvent.change(screen.getByLabelText('2번째 단계 시작 연차'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    expect(screen.getByText(/단계의 연차 범위가 겹칩니다/)).toBeTruthy();
    // 연차를 줄이면 단계의 연차가 사라짐
    fireEvent.change(screen.getByLabelText('2번째 단계 시작 연차'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '마지막 연차 삭제' }));
    fireEvent.click(screen.getByRole('button', { name: '추가' }));
    expect(screen.getByText("단계 '2단계': 2차년도가 없음")).toBeTruthy();
  });

  it('패널이 열린 뒤 저장된 협약 기준은 패널 저장으로 지워지지 않음', () => {
    const pj = project({ id: 'pj', name: '가상', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] });
    appStore.getState().replaceDataset(dataset({ projects: [pj] }));
    render(<ProjectPanel projectId="pj" />);
    const snap = { id: 'ag1', savedAt: '2026-12-22T10:00', label: '최초 협약', periods: pj.periods, cells: [], rows: [] };
    act(() => appStore.getState().upsertProject({ ...pj, agreements: [snap] }));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(appStore.getState().dataset.projects[0]!.agreements).toEqual([snap]);
  });
});
