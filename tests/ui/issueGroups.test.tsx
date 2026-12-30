// @vitest-environment jsdom
/** 검증 목록 묶기 (D103): 사람별, 이어지는 달은 한 줄, 고칠 방법. 이름은 모두 가상 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Dataset, Issue } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { appStore } from '../../src/store';
import { groupIssues, monthsText } from '../../src/ui/pages/issueGroups';
import { IssuesPage } from '../../src/ui/pages/IssuesPage';
import { assignment, dataset, external, person, project } from '../engine/fixtures';

const periods = [{ year: 1, start: '2027-01', end: '2027-12' }];
const asg = (id: string, personId: string, projectId: string, rate: number, over = {}) => assignment({ id, personId, projectId, start: '2027-01', end: '2027-12', rate, ...over });

/** 가상A: 1~6월 105%, 9월 105%, 10~11월 110%(9월과 이어짐). 가상B: 6월 말 퇴사. 가상C: 책임 4개(3~4월) */
const data = (): Dataset =>
  dataset({
    persons: [
      person({ id: 'c', name: '가상C' }),
      person({ id: 'a', name: '가상A' }),
      person({ id: 'b', name: '가상B', resignDate: '2027-06-30' }),
    ],
    projects: ['x', 'y', 'z', 'w'].map((id) => project({ id, name: `과제${id.toUpperCase()}`, periods })),
    assignments: [
      asg('1', 'a', 'x', 80),
      asg('2', 'a', 'y', 25, { end: '2027-06' }),
      asg('3', 'a', 'y', 25, { start: '2027-09', end: '2027-09' }),
      asg('4', 'a', 'y', 30, { start: '2027-10', end: '2027-11' }),
      asg('5', 'b', 'x', 20),
      ...['x', 'y', 'z', 'w'].map((p, k) => asg(`c${p}`, 'c', p, 10, { role: 'PI', ...(k === 3 ? { start: '2027-03', end: '2027-04' } : {}) })),
    ],
  });
/** 급여·협약 항목은 뺌 */
const CODES = new Set(['RATE_OVER', 'AFTER_RESIGN', 'PI_OVER', 'CONCURRENT_OVER', 'RATE_OVERLAP_DAY']);
const grouped = (d: Dataset, keep: (i: Issue) => boolean = (i) => CODES.has(i.code)) => {
  const r = computeReport(d);
  const issues = r.issues.filter(keep);
  return { issues, groups: groupIssues(d, r.personMonths, issues) };
};

describe('사람별로 묶기', () => {
  it('이어지는 달은 한 줄로, 떨어진 달은 따로. 값이 달라지면 범위와 최대. 묶어도 빠지는 건수 없음', () => {
    const { issues, groups } = grouped(data());
    const a = groups.find((g) => g.personId === 'a')!;
    expect(a.lines.map((x) => [x.when, x.what, x.fix])).toEqual([
      ['2027년 1~6월', '참여율 합계 105% (상한 100%)', '5%p 줄이기'],
      ['2027년 9~11월', '참여율 합계 105~110% (상한 100%)', '최대 10%p 줄이기'],
    ]);
    expect(groups.flatMap((g) => g.lines).reduce((n, x) => n + x.issues.length, 0)).toBe(issues.length);
    expect(issues).toHaveLength(6 + 3 + 1 + 2);
  });

  it('오류가 있는 사람이 먼저. 퇴사 후 배정·책임자 과제 수의 고칠 방법', () => {
    const { groups } = grouped(data());
    expect(groups.map((g) => g.personId)).toEqual(['a', 'b', 'c']);
    expect(groups[1]!.lines[0]).toMatchObject({ when: '2027년 7월부터', what: '퇴사일 2027-06-30 이후 배정 6개월 (2027-07부터, 계상 제외)', fix: '배정 종료를 퇴사일(2027-06-30)까지로' });
    expect(groups[2]!.lines).toMatchObject([{ level: 'warning', when: '2027년 3~4월', what: '책임자 과제 4개 (상한 3개)', fix: '책임자 과제 1개 줄이기' }]);
  });

  it('외부 과제가 들어 있으면 표시하고, 사람이 없는 항목은 과제별로', () => {
    const d = { ...data(), externalParticipations: [external({ personId: 'b', start: '2027-01', end: '2027-02', rate: 90 })] };
    const { groups } = grouped(d, (i) => CODES.has(i.code) || i.code === 'CAP_NOT_SET');
    expect(groups.find((g) => g.personId === 'b')!.lines[0]!.what).toBe('참여율 합계 110% (상한 100%, 외부 과제 포함)');
    const x = groups.find((g) => g.projectId === 'x')!;
    expect(x.lines).toMatchObject([{ level: 'info', when: '1차년도', fix: '협약 인건비 입력' }]);
    expect(x.lines[0]!.what).not.toContain('과제X');
    expect(groups.at(-1)!.projectId).toBeDefined(); // 참고뿐인 과제는 맨 아래
  });

  it('기간 표기: 같은 해, 한 달, 해를 넘김', () => {
    expect([monthsText('2027-01', '2027-06'), monthsText('2027-04'), monthsText('2026-11', '2027-02')]).toEqual(['2027년 1~6월', '2027년 4월', '2026년 11월~2027년 2월']);
  });
});

describe('검증 목록 화면', () => {
  afterEach(cleanup);
  it('사람마다 이름은 한 번, 문제 수와 달마다 센 건수, 거르기', () => {
    act(() => appStore.getState().replaceDataset(data()));
    render(<IssuesPage />);
    const a = within(screen.getByTestId('issues-a'));
    expect(a.getAllByRole('rowheader').map((x) => x.textContent)).toEqual(['가상A']);
    expect(a.getAllByTestId('issue-line')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('코드'), { target: { value: 'RATE_OVER' } });
    expect(screen.getByTestId('issues-count').textContent).toBe('사람 1명 · 문제 2개?');
    act(() => screen.getByRole('button', { name: '문제 수 설명' }).focus());
    expect(screen.getByRole('tooltip').textContent).toContain('달마다 1건으로 세면 9건');
    expect(screen.queryByTestId('issues-b')).toBeNull();
  });
});
