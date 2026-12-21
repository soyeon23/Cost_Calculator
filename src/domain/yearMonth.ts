import type { YearMonth } from './types';

export const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isYearMonth(value: string): boolean {
  return YEAR_MONTH_RE.test(value);
}

/** 연월을 비교 가능한 정수 인덱스로 변환 (year * 12 + month - 1) */
export function ymToIndex(ym: YearMonth): number {
  if (!isYearMonth(ym)) throw new Error(`잘못된 연월 형식: ${ym}`);
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  return year * 12 + (month - 1);
}

export function indexToYm(index: number): YearMonth {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function ymYear(ym: YearMonth): number {
  return Number(ym.slice(0, 4));
}

export function compareYm(a: YearMonth, b: YearMonth): number {
  return ymToIndex(a) - ymToIndex(b);
}

/** start~end(양끝 포함) 연월 목록. start > end 이면 빈 배열 */
export function monthRange(start: YearMonth, end: YearMonth): YearMonth[] {
  const from = ymToIndex(start);
  const to = ymToIndex(end);
  const result: YearMonth[] = [];
  for (let i = from; i <= to; i++) result.push(indexToYm(i));
  return result;
}

/** YYYY-MM-DD → YYYY-MM */
export function dateToYm(date: string): YearMonth {
  return date.slice(0, 7);
}
