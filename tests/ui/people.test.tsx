// @vitest-environment jsdom
/** 조직 인원 표: 붙여넣기 · 칸별 점검 · 저장 (수정 묶음 A2, D54) */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { datasetSchema } from '../../src/domain/schema';
import { appStore } from '../../src/store';
import { PeoplePage } from '../../src/ui/pages/PeoplePage';
import { parseClipboard, pasteCells, readWon, rowErrors, toPersons, toRow, type PeopleRow } from '../../src/ui/people/model';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const row = (x: Partial<PeopleRow>): PeopleRow => ({ id: 'r', name: '', position: '', hireDate: '', annual: '', resignDate: '', ...x });
let n = 0;
const newId = () => `new${++n}`;

describe('붙여넣기 해석', () => {
  it('탭·줄바꿈, 따옴표 칸, 끝의 빈 줄', () => {
    expect(parseClipboard('가\t책임\r\n"나\n다"\t"a""b"\r\n')).toEqual([['가', '책임'], ['나 다', 'a"b']]);
    expect(parseClipboard('가\t\n\t\n')).toEqual([['가', '']]);
  });
  it('머리글은 건너뛰고, 날짜·금액 표기를 맞추고, 줄이 모자라면 추가', () => {
    const r = pasteCells([row({ id: 'a' })], 0, 'name', parseClipboard('이름\t직급\t입사일\t연봉\t퇴사일\n가상A\t책임\t20200302\t48000000\t\n가상B\t\t2021.3\t36,000,000원\t2027/12/31'), newId);
    expect(r).toMatchObject({ pasted: 2, skipped: 0 });
    expect(r.rows).toMatchObject([
      { id: 'a', name: '가상A', position: '책임', hireDate: '2020-03-02', annual: '48,000,000', resignDate: '' },
      { name: '가상B', hireDate: '2021-03', annual: '36,000,000', resignDate: '2027-12-31' },
    ]);
  });
  it('가운데 칸부터 붙여넣으면 그 칸부터, 넘치는 열은 버림, 고칠 수 없는 연봉은 건너뜀', () => {
    const r = pasteCells([row({ id: 'a', name: '가' }), row({ id: 'b', name: '나', annual: '10', locked: '급여 이력 2건' })], 0, 'annual', [['1', '2027-01', '넘침'], ['2', '2027-02']], newId);
    expect(r.rows.map((x) => [x.name, x.annual, x.resignDate])).toEqual([['가', '1', '2027-01'], ['나', '10', '2027-02']]);
    expect(r.skipped).toBe(1);
  });
  it('연봉 읽기', () => {
    expect([readWon(''), readWon(' 48,000,000 원'), readWon('₩1'), readWon('5천만'), readWon('1.5'), readWon('-1')]).toEqual([undefined, 48_000_000, 1, null, null, null]);
  });
  it('칸별 오류, 빈 줄은 통과', () => {
    expect(rowErrors(row({}))).toEqual({});
    expect(Object.keys(rowErrors(row({ position: '책임', hireDate: '2027-02-29', annual: '많이' }))).sort()).toEqual(['annual', 'hireDate', 'name']);
    expect(rowErrors(row({ name: '가', hireDate: '2027-03', resignDate: '2027-02' }))).toEqual({ resignDate: '입사일보다 뒤여야 함' });
    expect(rowErrors(row({ name: '가', hireDate: '2027-03', resignDate: '2027-03' }))).toEqual({});
  });
});

describe('표 → 인력', () => {
  const ym = '2026-12';
  const simple = person({ id: 'a', name: '가', hireDate: '2020-01-01', salaryHistory: [{ effectiveFrom: '2026-01', components: salary(40_000_000) }] });
  const itemised = person({ id: 'b', name: '나', hireDate: '2020-01-01', salaryHistory: [{ effectiveFrom: '2026-01', components: salary(40_000_000, { bonus: 2_000_000 }) }] });
  it('고치지 않으면 같은 객체 (기존 데이터 불변)', () => {
    const list = [simple, itemised];
    const out = toPersons(list.map((p) => toRow(p, ym)), list, ym);
    expect(out.every((p, i) => p === list[i])).toBe(true);
  });
  it('연봉은 기존 이력의 기본급만 바꾸고, 비우면 연봉 미입력. 항목별 입력은 잠금', () => {
    const edit = (annual: string) => toPersons([{ ...toRow(simple, ym), annual }], [simple], ym)[0]!.salaryHistory;
    expect(edit('50,000,000')).toEqual([{ effectiveFrom: '2026-01', components: salary(50_000_000) }]);
    expect(edit('')).toEqual([]);
    expect(toRow(itemised, ym)).toMatchObject({ annual: '42,000,000', locked: '항목별 입력' });
    expect(toPersons([{ ...toRow(itemised, ym), name: '다' }], [itemised], ym)[0]).toEqual({ ...itemised, name: '다' });
  });
});

describe('화면', () => {
  beforeEach(() => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    act(() => appStore.getState().replaceDataset(dataset({})));
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const paste = (label: string, text: string) => fireEvent.paste(screen.getByLabelText(label), { clipboardData: { getData: () => text } });
  const saveBtn = () => screen.getByRole('button', { name: '저장' }) as HTMLButtonElement;

  it('빈 표에 여러 행 붙여넣기 → 저장 전에는 반영 안 됨 → 저장 (이름만 있는 사람 포함)', () => {
    render(<PeoplePage />);
    expect(screen.getAllByTestId('people-row')).toHaveLength(5);
    expect(saveBtn().disabled).toBe(true);
    paste('1행 이름', '가상A\t책임\t2020-03-02\t48,000,000\n가상B\n가상C\t\t2026-13');
    expect(screen.getByTestId('people-message').textContent).toBe('3행을 붙여넣음 · 확인 후 저장 · 고칠 칸 1개 · 고치면 저장할 수 있음');
    expect(saveBtn().disabled).toBe(true);
    expect(appStore.getState().dataset.persons).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('3행 입사일'), { target: { value: '' } });
    fireEvent.click(saveBtn());
    const d = appStore.getState().dataset;
    expect(d.persons.map(({ id: _id, ...p }) => p)).toEqual([
      { name: '가상A', position: '책임', hireDate: '2020-03-02', salaryHistory: [{ effectiveFrom: '2020-03', components: salary(48_000_000), openStart: true }], leaves: [] },
      { name: '가상B', position: '', salaryHistory: [], leaves: [] },
      { name: '가상C', position: '', salaryHistory: [], leaves: [] },
    ]);
    expect(datasetSchema.safeParse(d).success).toBe(true);
    expect(screen.getByTestId('people-count').textContent).toBe('3명');
  });

  it('저장하지 않은 표는 탭을 옮겨도 남고, 되돌리기로 지움', () => {
    render(<PeoplePage />);
    fireEvent.change(screen.getByLabelText('1행 이름'), { target: { value: '가상' } });
    cleanup();
    render(<PeoplePage />);
    expect((screen.getByLabelText('1행 이름') as HTMLInputElement).value).toBe('가상');
    expect(screen.getByTestId('people-count').textContent).toBe('1명 · 저장하지 않은 변경 있음');
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    expect((screen.getByLabelText('1행 이름') as HTMLInputElement).value).toBe('');
  });

  it('행 삭제: 배정 건수를 알리고 저장할 때 함께 삭제, 취소하면 그대로', () => {
    act(() =>
      appStore.getState().replaceDataset(
        dataset({
          persons: [person({ id: 'a', name: '가' }), person({ id: 'b', name: '나' })],
          projects: [project({ id: 'x', periods: [{ year: 1, start: '2026-01', end: '2026-12' }] })],
          assignments: [assignment({ personId: 'a', projectId: 'x', start: '2026-01', end: '2026-12', rate: 10 })],
        }),
      ),
    );
    render(<PeoplePage />);
    fireEvent.click(screen.getByLabelText('1행 삭제'));
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(saveBtn());
    expect(appStore.getState().dataset.persons).toHaveLength(2);
    fireEvent.click(saveBtn());
    expect(vi.mocked(window.confirm).mock.calls.at(-1)![0]).toBe('가 1명을 삭제할까요?\n참여 배정 1건도 함께 삭제됩니다.');
    expect(appStore.getState().dataset).toMatchObject({ persons: [{ id: 'b' }], assignments: [] });
  });
});
