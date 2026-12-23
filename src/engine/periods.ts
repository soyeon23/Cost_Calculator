/**
 * 협약 기간 → 연차 자동 분할 (C11, D40): 연차 = 시작일부터 1년 뒤 전날까지, 다음 연차 시작 = 이전 연차 종료 + 1일
 * (겹침·빈틈 없음). 마지막 연차는 협약 종료까지.
 * 1년 뒤 같은 날이 없으면(2월 29일) 다음 날(3월 1일)로 본다: 2028-02-29 시작 → 1차 ~2029-02-28, 2차 2029-03-01~.
 * 경계가 1일·말일이면 YYYY-MM으로, 아니면 YYYY-MM-DD로 쓴다(월만 쓴 과제는 지금과 같은 결과).
 * 과제 패널(협약 기간)과 추가 과제 여력(가상 과제 기간, D44)이 함께 쓴다.
 */
import { readDate } from '../domain/dateInput';
import type { ProjectPeriod } from '../domain/types';
import { endDateOf, isYmOrDate, startDateOf } from '../domain/yearMonth';

const parse = (date: string) => date.split('-').map(Number) as [number, number, number];
const fmt = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** y년 m월 d일 (범위를 넘으면 다음 달로 넘어감: 2029-02-29 → 2029-03-01) */
function dateOf(y: number, m: number, d: number): string {
  const t = new Date(Date.UTC(y, m - 1, d));
  return fmt(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** 1년 뒤 같은 날 (없으면 다음 날) */
function nextYearSameDay(date: string): string {
  const [y, m, d] = parse(date);
  return dateOf(y + 1, m, d);
}

function dayBefore(date: string): string {
  const [y, m, d] = parse(date);
  return dateOf(y, m, d - 1);
}

const asStart = (date: string) => (date.endsWith('-01') ? date.slice(0, 7) : date);
const asEnd = (date: string) => {
  const [y, m, d] = parse(date);
  return d === lastDay(y, m) ? date.slice(0, 7) : date;
};

/** 협약 기간을 연차로. 잘못된 입력·시작 > 종료면 null. 연차는 최대 20개 */
export function splitAgreement(start: string, end: string): ProjectPeriod[] | null {
  if (!isYmOrDate(start) || !isYmOrDate(end) || !readDate(start).ok || !readDate(end).ok) return null; // 없는 날짜(2025-02-30)도 나누지 않음
  const s = startDateOf(start);
  const e = endDateOf(end);
  if (s > e) return null;
  const out: ProjectPeriod[] = [];
  let ys = s;
  for (let k = 0; k < 20 && ys <= e; k++) {
    const next = nextYearSameDay(ys);
    const ye = dayBefore(next) < e ? dayBefore(next) : e;
    out.push({ year: k + 1, start: asStart(ys), end: asEnd(ye) });
    ys = next; // 다음 연차 시작 = 이 연차 종료 + 1일
  }
  return out;
}
