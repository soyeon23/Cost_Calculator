/** 인원·참여율 표 붙여넣기 (수정 묶음 3, D62). 이름·금액은 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { openSalaryRecord } from '../../src/engine/estimate';
import { yearCells } from '../../src/engine/yearRates';
import { parseClipboard } from '../../src/ui/people/model';
import { cellText, visibleColumns, type OptionalColumn } from '../../src/ui/sheet/model';
import { looksLikeRatio, planPaste, readPastedRate, type PasteInput } from '../../src/ui/sheet/paste';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const YEARS = [
  { year: 1, start: '2026-01', end: '2026-12' },
  { year: 2, start: '2027-01', end: '2027-12' },
];
const base = (over: Partial<Dataset> = {}) =>
  dataset({
    persons: ['a', 'b', 'c'].map((id) => person({ id, name: `가상${id.toUpperCase()}`, salaryHistory: [openSalaryRecord(48_000_000)] })),
    projects: [project({ id: 'x', name: '과제X', periods: YEARS }), project({ id: 'y', name: '과제Y', periods: YEARS })],
    ...over,
  });
let seq = 0;
const cols = (d: Dataset, shown: OptionalColumn[] = []) => visibleColumns(d, 2027, undefined, new Set(shown));
/** 열: 0 이름 · 1 연봉 · 2 과제X 2차 · 3 과제Y 2차 */
const plan = (d: Dataset, text: string, opts: Partial<PasteInput> = {}) => planPaste(d, { cells: parseClipboard(text), cols: cols(d), ym: '2026-12', newId: () => `n${++seq}`, ...opts });
const rates = (d: Dataset) => Object.fromEntries(d.persons.map((p) => [p.name, ['x', 'y'].map((id) => cellText(yearCells(d, p.id, id)[1]!))]));

describe('범위 맞추기', () => {
  it('3명 × 2과제: 선택한 칸부터', () => {
    const d = base();
    const p = plan(d, '51\t26\n30\t?\n0\t10%', { at: { row: 0, col: 2 } });
    expect(p).toMatchObject({ newPeople: [], problems: [], kept: 0 });
    expect(p.changes).toHaveLength(6);
    expect(rates(p.apply(d))).toEqual({ 가상A: ['51%', '26%'], 가상B: ['30%', '미정'], 가상C: ['0%', '10%'] });
  });

  it('첫 열이 이름이면 이름으로 찾고, 없는 이름은 새 사람. 빈칸은 기존 값 유지', () => {
    const d = base({ assignments: [assignment({ personId: 'c', projectId: 'y', start: '2027-01', end: '2027-12', rate: 40 })] });
    for (const at of [{ row: 0, col: 2 }, { row: 1, col: 0 }]) {
      const text = at.col === 0 ? '가상C\t\t51\t\n가상N\t30,000,000\t20\t30\n가상A\t\t\t5' : '가상C\t51\t\n가상N\t20\t30\n가상A\t\t5';
      const p = plan(d, text, { at });
      expect(p.newPeople).toEqual(['가상N']);
      const next = p.apply(d);
      expect(rates(next)).toEqual({ 가상A: ['', '5%'], 가상B: ['', ''], 가상C: ['51%', '40%'], 가상N: ['20%', '30%'] });
      expect(next.persons.at(-1)!.salaryHistory[0]?.components.baseSalary).toBe(at.col === 0 ? 30_000_000 : undefined);
      expect(next.persons.slice(0, 3)).toEqual(d.persons);
    }
  });

  it('머리글이 있으면 열 순서와 상관없이 이름으로 맞추고, 꺼 둔 열도 받고, 모르는 열은 알림', () => {
    const d = base();
    const p = plan(d, '과제Y 2차\t이름\t비고\t직급\t연봉 (원)\t입사일\t과제X\n26\t가상A\t메모\t책임\t50,000,000\t20250401\t51');
    expect(p.problems).toMatchObject([{ line: 1, column: '비고' }]);
    const next = p.apply(d);
    expect(rates(next)['가상A']).toEqual(['51%', '26%']);
    expect(next.persons[0]).toMatchObject({ position: '책임', hireDate: '2025-04-01' });
    expect(next.persons[0]!.salaryHistory[0]!.components.baseSalary).toBe(50_000_000);
    expect(p.changes.find((c) => c.column === '연봉')?.secret).toBe(true);
  });

  it('조직 인원에서 쓰던 순서(이름·직급·입사일·연봉·퇴사일)는 열을 켜면 그대로', () => {
    const d = base({ persons: [] });
    const p = plan(d, '가상A\t책임\t2020-03-02\t48,000,000\t\n가상B\t\t\t36000000원\t2027-06', { cols: cols(d, ['position', 'hireDate', 'resignDate']) });
    expect(p.newPeople).toEqual(['가상A', '가상B']);
    expect(p.apply(d).persons).toMatchObject([
      { name: '가상A', position: '책임', hireDate: '2020-03-02' },
      { name: '가상B', resignDate: '2027-06-30' },
    ]);
  });
});

describe('바꾸지 않고 이유를 적는 값', () => {
  it('못 읽는 참여율·날짜·연봉, 넘치는 줄과 열', () => {
    const d = base();
    const p = plan(d, 'abc\t26\n101\t5\n12.345\t5\n7\t5\t9', { at: { row: 0, col: 2 } });
    expect(p.problems.map((x) => [x.line, x.column, x.text])).toEqual([
      [1, '과제X 2차', 'abc'],
      [2, '과제X 2차', '101'],
      [3, '과제X 2차', '12.345'],
      [4, '이름', '7 5 9'],
    ]);
    expect(p.changes).toHaveLength(3);
    const q = plan(d, '이름\t입사일\t연봉\t퇴사일\n가상A\t2025-02-30\t오천만\t2019-01');
    expect(q.problems.map((x) => x.column)).toEqual(['입사일', '연봉', '퇴사일']);
    expect(q.apply(d).persons).toEqual(d.persons);
  });

  it('동명이인, 붙여넣은 이름 중복, 나뉜 칸, 항목별 연봉', () => {
    const d = base({
      persons: [
        person({ id: 'a', name: '가상A', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(30_000_000, { bonus: 1_000_000 }) }] }),
        person({ id: 'b', name: '가상B' }),
        person({ id: 'c', name: '가상B' }),
      ],
      assignments: [
        assignment({ personId: 'a', projectId: 'x', start: '2027-01', end: '2027-06', rate: 30 }),
        assignment({ personId: 'a', projectId: 'x', start: '2027-07', end: '2027-12', rate: 50 }),
      ],
    });
    const p = plan(d, '가상A\t40,000,000\t20\t10\n가상B\t\t20\t10\n가상A\t\t1\t2', { at: { row: 0, col: 0 } });
    expect(p.problems.map((x) => [x.line, x.column, x.secret ?? false])).toEqual([
      [1, '과제X 2차', false],
      [1, '연봉', true],
      [2, '이름', false],
      [3, '이름', false],
    ]);
    expect(p.problems[0]!.reason).toContain('30→50%');
    expect(rates(p.apply(d))['가상A']).toEqual(['30→50%', '10%']);
  });
});

describe('참여율 숫자 해석 (엑셀 % 서식)', () => {
  const d = base();
  const at = { row: 0, col: 2 };
  const result = (text: string, mode?: 'ratio' | 'asis') => {
    const p = plan(d, text, { at, mode });
    return { to: p.changes.map((c) => c.to), check: p.changes.map((c) => c.check !== undefined), choice: p.ratioChoice };
  };
  it('[0.51, 0.26] → 비율로 51%, 26%(기본). 그대로 읽기를 고르면 0.51%, 0.26%', () => {
    expect(result('0.51\t0.26')).toEqual({ to: ['51%', '26%'], check: [false, false], choice: true });
    expect(result('0.51\t0.26', 'asis')).toEqual({ to: ['0.51%', '0.26%'], check: [false, false], choice: true });
  });
  it('[51, 0.5] → 그대로 51%, 0.5%(확인 필요). 비율 선택은 없음', () => {
    expect(result('51\t0.5')).toEqual({ to: ['51%', '0.5%'], check: [false, true], choice: false });
    expect(result('51\t0.5', 'ratio').to).toEqual(['51%', '0.5%']);
  });
  it("['51%'] → 51%, % 기호가 붙은 값은 비율로 읽을 때도 그대로", () => {
    expect(result('51%')).toEqual({ to: ['51%'], check: [false], choice: false });
    expect(result('0.51\t0.5%').to).toEqual(['51%', '0.5%']);
  });
  it('0과 1 포함, 빈칸·미정은 빼고 판단. 0만 있으면 고를 것이 없음', () => {
    expect(looksLikeRatio(['0', '1', '', '미정', '?'])).toBe(true);
    expect(looksLikeRatio(['0', '0'])).toBe(false);
    expect(looksLikeRatio(['', '미정'])).toBe(false);
    expect(result('1\t미정').to).toEqual(['100%', '미정']);
    expect(readPastedRate('0.3333', true)).toBe(33.33);
    expect(readPastedRate('0.33333', true)).toBeUndefined();
    expect(readPastedRate('0.07', true)).toBe(7);
  });
  it('연봉 숫자는 판단에 넣지 않음', () => {
    const p = plan(d, '가상A\t48,000,000\t0.51', { at: { row: 0, col: 0 } });
    expect(p.ratioChoice).toBe(true);
    expect(p.changes.map((c) => c.to)).toEqual(['51%']);
  });
});
