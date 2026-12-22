import type { YearMonth } from './types';

export const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isYearMonth(value: string): boolean {
  return YEAR_MONTH_RE.test(value);
}

/** 과제·배정 기간 값: YYYY-MM(월 단위) 또는 YYYY-MM-DD(일 단위, D37) */
export function isYmOrDate(value: string): boolean {
  return YEAR_MONTH_RE.test(value) || DATE_RE.test(value);
}

/** YYYY-MM 또는 YYYY-MM-DD → YYYY-MM */
export const ymOf = (value: string): YearMonth => value.slice(0, 7);

/** 그 달의 일수 (윤년 포함) */
export function daysInMonth(ym: YearMonth): number {
  return new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
}

/** 기간 시작 값의 일: YYYY-MM이면 1일 */
export const startDayOf = (value: string): number => (DATE_RE.test(value) ? Number(value.slice(8, 10)) : 1);

/** 기간 끝 값의 일: YYYY-MM이면 말일 */
export const endDayOf = (value: string): number => (DATE_RE.test(value) ? Number(value.slice(8, 10)) : daysInMonth(ymOf(value)));

/** 기간 시작·끝 값을 일 단위로 비교 (YYYY-MM 시작 = 1일, 끝 = 말일) */
export const startDateOf = (value: string) => `${ymOf(value)}-${String(startDayOf(value)).padStart(2, '0')}`;
export const endDateOf = (value: string) => `${ymOf(value)}-${String(endDayOf(value)).padStart(2, '0')}`;

/**
 * 연월을 비교 가능한 정수 인덱스로 변환 (year * 12 + month - 1).
 * YYYY-MM-DD도 받아 그 달로 본다 — 월 단위 판정(과제 기간·입사·퇴사·휴직)은 일 단위 기간에서도 그대로 동작한다.
 */
export function ymToIndex(value: YearMonth): number {
  const ym = DATE_RE.test(value) ? value.slice(0, 7) : value;
  if (!isYearMonth(ym)) throw new Error(`잘못된 연월 형식: ${value}`);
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
