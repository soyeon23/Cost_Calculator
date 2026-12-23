/**
 * 사람이 쓴 날짜·연월 읽기 (fix-batch-3). 화면 입력칸과 엑셀 불러오기가 함께 쓴다.
 * - 받는 형식: YYYYMMDD · YYYYMM · YYYY.MM.DD · YYYY/MM/DD · YYYY-MM-DD · YYYY-MM (한 자리 월·일, 구분자 옆 빈칸, 끝의 점도 허용)
 * - 결과는 YYYY-MM-DD 또는 YYYY-MM. 없는 날짜(2027-02-29 등)는 읽지 않는다.
 * - 연도는 1900~2100만: 250401 같은 YYMMDD를 2504년 1월로 잘못 읽지 않기 위함.
 */
export type ReadDate =
  | { ok: true; value: string }
  /** format: 형식이 아님 / month: 없는 달 / day: 없는 날짜 */
  | { ok: false; reason: 'format' | 'month' | 'day' };

const DIGITS = /^(\d{4})(\d{2})(\d{2})?$/;
const SEPARATED = /^(\d{4})\s*[-./]\s*(\d{1,2})(?:\s*[-./]\s*(\d{1,2}))?\s*\.?$/;
const pad2 = (n: number) => String(n).padStart(2, '0');

export function readDate(text: string): ReadDate {
  const t = text.trim();
  const hit = DIGITS.exec(t) ?? SEPARATED.exec(t);
  if (!hit) return { ok: false, reason: 'format' };
  const [y, m] = [Number(hit[1]), Number(hit[2])];
  if (y < 1900 || y > 2100) return { ok: false, reason: 'format' };
  if (m < 1 || m > 12) return { ok: false, reason: 'month' };
  if (hit[3] === undefined) return { ok: true, value: `${y}-${pad2(m)}` };
  const d = Number(hit[3]);
  if (d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return { ok: false, reason: 'day' };
  return { ok: true, value: `${y}-${pad2(m)}-${pad2(d)}` };
}

/** 연월만 받는 칸: 날짜를 써도 그 달로 */
export function readMonth(text: string): ReadDate {
  const r = readDate(text);
  return r.ok ? { ok: true, value: r.value.slice(0, 7) } : r;
}

export const DATE_HINT = '날짜 형식을 확인하세요(예: 2025-04-01)';
export const MONTH_HINT = '날짜 형식을 확인하세요(예: 2025-04)';
