/**
 * 인원·참여율 표 붙여넣기 (수정 묶음 3, D62). 순수 함수: 미리보기 계획을 만들고, 확인하면 그 계획을 한 번에 적용한다.
 *
 * 맞추는 순서
 * - 첫 줄이 머리글이면 열 이름으로('이름' · '연봉' · '제조안전 3차' …). 모르는 머리글의 열은 쓰지 않고 알린다.
 * - 머리글이 없으면 선택한 칸부터. 첫 열이 이름이면 이름으로 사람을 찾고, 나머지 열을 선택한 칸(이름 칸이면 그다음 칸)부터 맞춘다.
 * 값
 * - 빈칸은 기존 값 유지. 없는 이름은 새 사람. 같은 이름이 둘 이상이거나 고칠 수 없는 칸은 바꾸지 않고 이유를 적는다.
 * - 참여율 숫자가 모두 0~1이면 엑셀 % 서식(0.51 = 51%)일 수 있어 '비율로 읽기'를 기본으로, 사용자가 '그대로 읽기'로 바꿀 수 있다.
 *   1보다 큰 숫자가 하나라도 있으면 모두 그대로 읽고 1 이하 값은 '확인 필요'. '51%'처럼 %가 붙은 값은 늘 그대로.
 */
import type { Dataset, Person } from '../../domain/types';
import { refitAuto, setYearRate, yearCells } from '../../engine/yearRates';
import { annualLock, COLUMN_LABEL, COLUMNS, emptyRow, isBlank, readWon, rowErrors, tidy, toPersons, toRow, type Column, type PeopleRow } from '../people/model';
import { cellText, OPTIONAL_COLUMNS, RATE_HINT, rateLabel, type RateColumn, type SheetCol } from './model';

export type RatioMode = 'ratio' | 'asis';

export interface PasteChange {
  person: string;
  column: string;
  from: string;
  to: string;
  /** 연봉: 화면에서 가림 */
  secret?: boolean;
  /** 확인 필요 이유 */
  check?: string;
}
export interface PasteProblem {
  /** 붙여넣은 범위의 줄 번호 (1부터, 머리글 포함) */
  line: number;
  column: string;
  text: string;
  reason: string;
  secret?: boolean;
}
export interface PastePlan {
  changes: PasteChange[];
  newPeople: string[];
  problems: PasteProblem[];
  /** 빈칸이라 그대로 둔 칸 수 */
  kept: number;
  /** 숫자가 모두 0~1: 비율·그대로 중에서 고를 수 있음 */
  ratioChoice: boolean;
  apply: (d: Dataset) => Dataset;
}

/** 붙여넣은 글자의 참여율 숫자. %가 붙었는지도. 숫자가 아니면 undefined */
function readNumber(text: string): { value: number; percent: boolean } | undefined {
  const m = /^(\d+(?:\.\d+)?|\.\d+)\s*(%?)$/.exec(text.trim());
  return m ? { value: Number(m[1]), percent: m[2] === '%' } : undefined;
}

/** 비율(0.51 = 51%)로 볼 수 있는지: % 없는 숫자가 있고, 모든 숫자가 0~1이며, 0만 있는 것은 아님 */
export function looksLikeRatio(texts: readonly string[]): boolean {
  const nums = texts.flatMap((t) => readNumber(t) ?? []);
  return nums.some((n) => !n.percent && n.value > 0) && nums.every((n) => n.value <= 1);
}

const UNDECIDED = /^([?？]|미정)$/;

/** 참여율 글자 → 값. 읽을 수 없으면 undefined */
export function readPastedRate(text: string, ratio: boolean): number | null | undefined {
  if (UNDECIDED.test(text.trim())) return null;
  const n = readNumber(text);
  if (!n) return undefined;
  const v = ratio && !n.percent ? n.value * 100 : n.value;
  const r = Math.round(v * 100) / 100;
  return r <= 100 && Math.abs(r - v) < 1e-9 ? r : undefined; // 소수 셋째 자리부터는 줄이지 않고 거절
}

const norm = (t: string) => t.replace(/\s+/g, '').toLowerCase();
const FIELD_BY_LABEL = new Map(COLUMNS.map((c) => [COLUMN_LABEL[c], c]));

function headerTarget(text: string, d: Dataset, cols: readonly SheetCol[]): SheetCol | undefined {
  const field = FIELD_BY_LABEL.get(text.replace(/\(.*\)|\*/g, '').trim());
  if (field) return cols.find((c) => c.kind === field) ?? { kind: field, key: field, label: COLUMN_LABEL[field] }; // 꺼 둔 열도 이름으로 받음
  const t = norm(text);
  const rates = cols.filter((c): c is RateColumn => c.kind === 'rate');
  const exact = rates.filter((c) => norm(c.label) === t);
  if (exact.length === 1) return exact[0];
  const byProject = rates.filter((c) => {
    const p = d.projects.find((x) => x.id === c.projectId)!;
    return norm(p.name) === t || norm(p.code) === t;
  });
  return byProject.length === 1 ? byProject[0] : undefined; // 한 해에 연차가 둘이면 '3차'까지 써야 함
}

const looksLikeName = (t: string) => t !== '' && !UNDECIDED.test(t) && !readNumber(t.replace(/,/g, '')) && !/^\d[\d.\-/ ]*$/.test(t) && readWon(t) === null;

export interface PasteInput {
  cells: string[][];
  cols: readonly SheetCol[];
  /** 선택한 칸. 없으면 첫 사람의 이름 칸 */
  at?: { row: number; col: number };
  /** 비율로 볼 수 있을 때의 선택 (기본 비율) */
  mode?: RatioMode;
  ym: string;
  newId: () => string;
}

export function planPaste(d: Dataset, input: PasteInput): PastePlan {
  const { cells, cols, ym, newId } = input;
  const at = input.at ?? { row: 0, col: 0 };
  const problems: PasteProblem[] = [];
  const head = cells[0] ?? [];
  const targets = head.map((t) => headerTarget(t, d, cols));
  const hasHeader = targets.some(Boolean) && !head.some((t) => readNumber(t.replace(/,/g, '')));

  // 열 맞추기: map[붙여넣은 열] = 표의 열
  let map: (SheetCol | undefined)[];
  if (hasHeader) {
    map = targets;
    head.forEach((t, i) => {
      if (!targets[i] && t) problems.push({ line: 1, column: t, text: t, reason: '표에 없는 열이라 쓰지 않음 (과제명은 그 해에 진행 중인 것만)' });
    });
  } else {
    const start = cols[at.col]!;
    const names = start.kind === 'name' || (start.kind !== 'position' && cells.some((r) => r.length > 1) && cells.every((r) => !r[0] || looksLikeName(r[0])) && cells.some((r) => r[0]));
    const from = start.kind === 'name' ? at.col + 1 : at.col;
    const width = Math.max(0, ...cells.map((r) => r.length));
    map = Array.from({ length: width }, (_, i) => (names ? (i === 0 ? cols.find((c) => c.kind === 'name') : cols[from + i - 1]) : cols[at.col + i]));
  }
  const nameAt = map.findIndex((c) => c?.kind === 'name');
  const body = cells.slice(hasHeader ? 1 : 0).map((line, i) => ({ line, no: i + (hasHeader ? 2 : 1) }));

  const rateTexts = body.flatMap(({ line }) => line.filter((_, i) => map[i]?.kind === 'rate'));
  const ratioChoice = looksLikeRatio(rateTexts);
  const ratio = ratioChoice && input.mode !== 'asis';
  const mixed = rateTexts.some((t) => (readNumber(t)?.value ?? 0) > 1);

  const changes: PasteChange[] = [];
  const created: { id: string; row: PeopleRow }[] = [];
  const updated = new Map<string, Person>();
  const rates: { personId: string; col: RateColumn; rate: number | null }[] = [];
  const used = new Map<string, number>();
  let kept = 0;

  body.forEach(({ line, no }, i) => {
    if (line.every((t) => t === '')) return;
    const fail = (column: string, text: string, reason: string, secret?: boolean) => problems.push({ line: no, column, text, reason, ...(secret ? { secret } : {}) });

    // 사람 찾기
    let person: Person | undefined;
    let row: PeopleRow;
    if (nameAt >= 0) {
      const name = (line[nameAt] ?? '').trim();
      if (!name) return void fail('이름', '', '이름이 비어 있어 이 줄은 넣지 않음');
      const same = d.persons.filter((p) => p.name.trim() === name);
      if (same.length > 1) return void fail('이름', name, `같은 이름 ${same.length}명 · 표에서 직접 입력하세요`);
      if (used.has(name)) return void fail('이름', name, `${used.get(name)}번째 줄과 같은 이름 · 이 줄은 넣지 않음`);
      used.set(name, no);
      person = same[0];
      row = person ? toRow(person, ym) : { ...emptyRow(newId()), name };
    } else {
      person = d.persons[at.row + i];
      if (!person) return void fail('이름', line.join(' '), '맞는 사람 행이 없음 · 첫 열에 이름을 넣으면 새 사람으로 추가', true);
      row = toRow(person, ym);
    }
    const who = row.name || '(이름 없음)';
    const before = row;

    const pastedFields: { col: Column; text: string }[] = [];
    line.forEach((text, j) => {
      const c = map[j];
      if (!c || c.kind === 'name') {
        if (!c && text && !hasHeader) fail(`${j + 1}번째 열`, text, '표의 오른쪽 끝을 넘어 쓰지 않음', true);
        return;
      }
      if (text === '') return void kept++;
      if (c.kind !== 'rate') return void pastedFields.push({ col: c.kind, text });
      const v = readPastedRate(text, ratio);
      if (v === undefined) return void fail(c.label, text, RATE_HINT);
      const cell = person && yearCells(d, person.id, c.projectId).find((x) => x.year === c.projectYear);
      if (cell?.kind === 'mixed') return void fail(c.label, text, `${cellText(cell)}로 나뉜 칸이라 바꾸지 않음 · 배정 창에서 고치세요`);
      if (cell?.kind === 'single' && cell.rate === v) return;
      const n = readNumber(text);
      const check = mixed && n && !n.percent && n.value <= 1 ? `${rateLabel(v)}가 맞는지 확인` : undefined;
      changes.push({ person: who, column: c.label, from: (cell && cellText(cell)) || '·', to: rateLabel(v), ...(check ? { check } : {}) });
      rates.push({ personId: row.id, col: c, rate: v });
    });

    // 사람 정보: 칸마다 넣어 보고 읽을 수 없으면 그 칸만 뺌
    for (const { col, text } of pastedFields) {
      const secret = col === 'annual';
      const value = tidy(col, text);
      if (value === row[col]) continue;
      if (secret && person && annualLock(person)) {
        fail(COLUMN_LABEL[col], text, `${annualLock(person)} · 인력 상세에서 고치세요`, true);
        continue;
      }
      const next = { ...row, [col]: value };
      const reason = rowErrors(next)[col] ?? rowErrors(next).resignDate ?? (secret && readWon(value) === 0 ? '0원은 넣을 수 없음 (모르면 빈칸)' : undefined);
      if (reason) {
        fail(COLUMN_LABEL[col], text, reason, secret);
        continue;
      }
      changes.push({ person: who, column: COLUMN_LABEL[col], from: before[col], to: value, ...(secret ? { secret } : {}) });
      row = next;
    }
    if (!person) created.push({ id: row.id, row });
    else if (row !== before) updated.set(person.id, toPersons([row], [person], ym)[0]!);
  });

  return {
    changes,
    newPeople: created.map((x) => x.row.name),
    problems,
    kept,
    ratioChoice,
    apply(now) {
      const people = [...now.persons.map((p) => updated.get(p.id) ?? p), ...toPersons(created.map((x) => x.row).filter((r) => !isBlank(r)), [], ym)];
      let next: Dataset = { ...now, persons: people };
      next = { ...next, assignments: refitAuto(next) };
      for (const { personId, col, rate } of rates)
        next = { ...next, assignments: setYearRate(next, { personId, projectId: col.projectId, year: col.projectYear, rate, newId }) ?? next.assignments };
      return next;
    },
  };
}

/** 머리글에만 있던 꺼진 열(직급·입사일·퇴사일)을 켤지 알 수 있게: 바뀌는 열 이름 */
export const hiddenColumnsIn = (plan: PastePlan) => OPTIONAL_COLUMNS.filter((c) => plan.changes.some((x) => x.column === COLUMN_LABEL[c]));
