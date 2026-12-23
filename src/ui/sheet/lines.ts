/**
 * 배정 창의 '기간 – 참여율' 줄 (수정 묶음 3, D63). 순수 함수.
 * 나눈 새 줄은 원래 줄과 같은 id를 가진다: 재원·역할을 이어받고, 참여율이 아직 같으면 저장할 때 다시 한 줄로 합친다(눌러 보기만 하면 배정이 나뉘지 않음).
 */
import { readDate } from '../../domain/dateInput';
import type { YearMonth } from '../../domain/types';
import { endDateOf, indexToYm, startDateOf, ymOf, ymToIndex } from '../../domain/yearMonth';
import { asEnd, asStart } from '../../engine/periods';
import { dayAfter, dayBefore } from '../../engine/split';
import type { YearLine } from '../../engine/yearRates';
import { canSplitAt, cutsForRanges, splitAt, splitByCuts } from '../calculator/split';
import { fullRange } from '../calculator/tags';

type Span = { start: string; end: string };
const withId = (l: YearLine) => ({ ...l, id: l.id ?? '' });

/** 한 줄을 가운데 달(한 달 안이면 16일)에서 둘로. 더 나눌 수 없으면 null */
export function halve(l: YearLine): [YearLine, YearLine] | null {
  const from = ymOf(l.start);
  const mid = indexToYm(Math.ceil((ymToIndex(from) + ymToIndex(ymOf(l.end))) / 2));
  const at = [mid, `${from}-16`].find((x) => canSplitAt(l, x));
  return at ? splitAt(withId(l), at, l.id ?? '') : null;
}

/** 상한을 넘은 구간의 앞뒤에서 나눔 (초과 기간만 나누기) */
export const cutLines = (lines: readonly YearLine[], ranges: readonly { start: YearMonth; end: YearMonth }[]): YearLine[] =>
  lines.flatMap((l) => splitByCuts(withId(l), cutsForRanges(l, ranges), () => l.id ?? ''));

const touching = (a: Span, b: Span) => readable(a) && readable(b) && dayAfter(endDateOf(a.end)) === startDateOf(b.start);
const readable = (x: Span) => readDate(x.start).ok && readDate(x.end).ok;

/** 줄의 시작·종료를 바꿈. 바로 이어져 있던 옆 줄의 경계도 함께 옮김 */
export function moveEdge(lines: readonly YearLine[], i: number, patch: Partial<Span>): YearLine[] {
  const out = lines.map((l) => ({ ...l }));
  const prev = lines[i - 1];
  const next = lines[i + 1];
  if (patch.start && prev && touching(prev, lines[i]!)) out[i - 1]!.end = asEnd(dayBefore(startDateOf(patch.start)));
  if (patch.end && next && touching(lines[i]!, next)) out[i + 1]!.start = asStart(dayAfter(endDateOf(patch.end)));
  out[i] = { ...out[i]!, ...patch };
  return out;
}

/** 줄의 오류. 없으면 undefined */
export function lineError(l: YearLine, period: Span): string | undefined {
  if (startDateOf(l.start) > endDateOf(l.end)) return '종료가 시작보다 뒤여야 함';
  if (startDateOf(l.start) < startDateOf(period.start) || endDateOf(l.end) > endDateOf(period.end)) return `연차 기간(${fullRange(period)}) 안에서 정하세요`;
  return undefined;
}

export const linesOverlap = (lines: readonly YearLine[]) =>
  lines.some((a, i) => lines.slice(i + 1).some((b) => startDateOf(a.start) <= endDateOf(b.end) && startDateOf(b.start) <= endDateOf(a.end)));

/** 저장할 줄: 나눴지만 참여율이 같은 채로 이어진 새 줄은 다시 합침. groups[i] = i번째 줄이 들어간 저장 줄 */
export function mergeLines(lines: readonly YearLine[]): { lines: YearLine[]; groups: number[] } {
  const out: YearLine[] = [];
  const groups = lines.map((l) => {
    const last = out.at(-1);
    if (last && last.id === l.id && last.rate === l.rate && touching(last, l)) out[out.length - 1] = { ...last, end: l.end };
    else out.push(l);
    return out.length - 1;
  });
  return { lines: out, groups };
}

export const byStart = (a: YearLine, b: YearLine) => (startDateOf(a.start) < startDateOf(b.start) ? -1 : startDateOf(a.start) > startDateOf(b.start) ? 1 : 0);
