/** 인원·참여율 표의 사람 칸: 복사한 글자 읽기 · 칸별 점검 · 인력으로 바꾸기 (D54·D61). 화면은 rateSheet.test.tsx */
import { describe, expect, it } from 'vitest';
import { parseClipboard, readWon, rowErrors, toPersons, toRow, type PeopleRow } from '../../src/ui/people/model';
import { person, salary } from '../engine/fixtures';

const row = (x: Partial<PeopleRow>): PeopleRow => ({ id: 'r', name: '', position: '', hireDate: '', annual: '', resignDate: '', researcher: '', ...x });

describe('칸 읽기', () => {
  it('탭·줄바꿈, 따옴표 칸, 끝의 빈 줄', () => {
    expect(parseClipboard('가\t책임\r\n"나\n다"\t"a""b"\r\n')).toEqual([['가', '책임'], ['나 다', 'a"b']]);
    expect(parseClipboard('가\t\n\t\n')).toEqual([['가', '']]);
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
