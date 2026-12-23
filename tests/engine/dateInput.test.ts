/** 날짜·연월 읽기 (fix-batch-3): 화면 입력칸과 엑셀이 함께 쓰는 규칙 */
import { describe, expect, it } from 'vitest';
import { readDate, readMonth } from '../../src/domain/dateInput';

const v = (t: string) => {
  const r = readDate(t);
  return r.ok ? r.value : r.reason;
};

describe('readDate', () => {
  it.each([
    ['20250401', '2025-04-01'],
    ['202504', '2025-04'],
    ['2025.04.01', '2025-04-01'],
    ['2025/04/01', '2025-04-01'],
    ['2025-04-01', '2025-04-01'],
    ['2025-04', '2025-04'],
    ['2025.04', '2025-04'],
    ['2025/4', '2025-04'],
    ['2025.4.1', '2025-04-01'],
    ['2025. 4. 1.', '2025-04-01'],
    [' 20271231 ', '2027-12-31'],
  ])('%s → %s', (text, want) => expect(v(text)).toBe(want));

  it('윤년: 2028-02-29는 있고 2027-02-29는 없음', () => {
    expect(v('20280229')).toBe('2028-02-29');
    expect(v('20270229')).toBe('day');
    expect(v('2100-02-29')).toBe('day'); // 100으로 나뉘는 해는 평년
    expect(v('2000-02-29')).toBe('2000-02-29');
  });

  it('없는 달·없는 날짜·읽을 수 없는 값', () => {
    expect(v('2025-13')).toBe('month');
    expect(v('20250001')).toBe('month');
    expect(v('2025-02-30')).toBe('day');
    expect(v('2025-04-00')).toBe('day');
    for (const t of ['', '2025', '2025-', '내년 3월', '2025040', '250401', '2025-04-01~', '04/01/2025']) expect(v(t)).toBe('format');
  });

  it('연월만 받는 칸은 날짜를 그 달로, 없는 날짜는 그대로 오류', () => {
    expect(readMonth('20250416')).toEqual({ ok: true, value: '2025-04' });
    expect(readMonth('202504')).toEqual({ ok: true, value: '2025-04' });
    expect(readMonth('2025-02-30')).toEqual({ ok: false, reason: 'day' });
  });
});
