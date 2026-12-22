/**
 * 협약 기간 → 연차 자동 분할 (C11, D40): 시작일부터 12개월 단위, 마지막 연차는 협약 종료까지.
 * 경계가 1일·말일이면 YYYY-MM으로, 아니면 YYYY-MM-DD로 쓴다(월만 쓴 과제는 지금과 같은 결과).
 */
import type { ProjectPeriod } from '../../domain/types';
import { endDateOf, isYmOrDate, startDateOf } from '../../domain/yearMonth';

const parse = (date: string) => date.split('-').map(Number) as [number, number, number];
const fmt = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** date에 n개월 더함. 그 달에 없는 날이면 말일 */
function addMonthsClamped(date: string, n: number): string {
  const [y, m, d] = parse(date);
  const t = (y * 12 + (m - 1) + n);
  const ny = Math.floor(t / 12);
  const nm = (t % 12) + 1;
  return fmt(ny, nm, Math.min(d, lastDay(ny, nm)));
}

function dayBefore(date: string): string {
  const [y, m, d] = parse(date);
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  return fmt(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

const asStart = (date: string) => (date.endsWith('-01') ? date.slice(0, 7) : date);
const asEnd = (date: string) => {
  const [y, m, d] = parse(date);
  return d === lastDay(y, m) ? date.slice(0, 7) : date;
};

/** 협약 기간을 연차로. 잘못된 입력·시작 > 종료면 null. 연차는 최대 20개 */
export function splitAgreement(start: string, end: string): ProjectPeriod[] | null {
  if (!isYmOrDate(start) || !isYmOrDate(end)) return null;
  const s = startDateOf(start);
  const e = endDateOf(end);
  if (s > e) return null;
  const out: ProjectPeriod[] = [];
  for (let k = 0; k < 20; k++) {
    const ys = addMonthsClamped(s, 12 * k);
    if (ys > e) break;
    const next = addMonthsClamped(s, 12 * (k + 1));
    const ye = dayBefore(next) < e ? dayBefore(next) : e;
    out.push({ year: k + 1, start: asStart(ys), end: asEnd(ye) });
  }
  return out;
}
