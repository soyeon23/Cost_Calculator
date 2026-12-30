/**
 * 참여율 현황 표 붙여넣기 (D62, 개편 4차 G2 · D67). 순수 함수: 미리보기 계획을 만들고, 확인하면 그 계획을 한 번에 적용한다.
 *
 * 맞추는 순서
 * - 첫 줄이 머리글이면 열 이름으로('이름' · '연봉' · 과제명 · '지급구분' …). 모르는 머리글의 열은 쓰지 않고 알린다.
 * - 두 줄 머리글(첫 줄 과제명, 둘째 줄 지급구분·참여율)도 읽는다. 병합된 과제명은 오른쪽 빈칸까지 이어진 것으로 본다.
 * - '지급구분' 열은 옆의 과제에 붙는다: 과제 열보다 먼저 나오면 바로 오른쪽 과제, 아니면 왼쪽 과제. 하나뿐이면 그 줄의 모든 과제.
 * - 머리글이 없으면 첫 열이 이름이어야 한다. 이름으로 사람을 찾고, 나머지 열을 선택한 칸(이름 칸이면 그다음 칸)부터 맞춘다.
 * - 이름 열이 없으면 넣지 않는다(needsName). 화면 줄 순서로 맞추면 정렬·필터에 따라 다른 사람에게 들어갈 수 있어서 (D82).
 *   값 하나를 한 칸에 붙여넣는 것만 그 칸의 사람에게 넣는다.
 * 값
 * - 빈칸과 '-'는 기존 값 유지. 없는 이름은 새 사람. '합계' 줄은 넣지 않는다. 고칠 수 없는 칸은 바꾸지 않고 이유를 적는다.
 * - 배정이 과제 전체 기간(∩ 재직 기간)과 다른 칸('연차별로 다르게' 넣었거나 일부 기간만 참여)은 덮어쓰지 않고 '바꾸지 않는 칸'으로 알린다.
 *   사용자가 고르면(overwrite) 그 칸의 배정을 지우고 전체 기간 값 하나로 바꾼다. 지급구분은 기간과 관계없으므로 그대로 반영한다 (D72).
 * - 지급구분 '현금'은 신규채용 요건에 맞으면 현금-신규채용, 아니면 현금-중앙행정기관 인정으로 저장한다. 세부 재원 확인은 급여 정산 기능을 켰을 때만 알린다.
 * - 참여율 숫자가 모두 0~1이면 엑셀 % 서식(0.51 = 51%)일 수 있어 '비율로 읽기'를 기본으로, 사용자가 '그대로 읽기'로 바꿀 수 있다.
 *   1보다 큰 숫자가 하나라도 있으면 모두 그대로 읽고 1 이하 값은 '확인 필요'. '51%'처럼 %가 붙은 값은 늘 그대로.
 */
import { readDate } from '../../domain/dateInput';
import type { Dataset, FundSource, Person, Project } from '../../domain/types';
import { mainFundSource, pairRate, setPairRate, type PairRate } from '../../engine/pairRate';
import { samePeriod } from '../../engine/periods';
import { cashSourceFor } from '../../engine/suggest';
import { autoSpan, refitAuto, setPairAttrs } from '../../engine/yearRates';
import { fullRange } from '../calculator/tags';
import { annualLock, COLUMN_LABEL, COLUMNS, emptyRow, isBlank, readWon, rowErrors, tidy, toPersons, toRow, type Column, type PeopleRow } from '../people/model';
import { fundKindText, OPTIONAL_COLUMNS, OPTIONAL_LABEL, pairText, projectName, RATE_HINT, rateLabel, type OptionalColumn, type SheetCol } from './model';
import { isTotalName, planSalary, type SalaryColumns, type SalaryOnly } from './salaryPaste';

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
  /** 연봉만 수정: 연봉이 내려감 */
  down?: true;
  /** 연봉만 수정: 언제부터 적용하는지 */
  note?: string;
}
export interface PasteProblem {
  /** 붙여넣은 범위의 줄 번호 (1부터, 머리글 포함) */
  line: number;
  column: string;
  text: string;
  reason: string;
  secret?: boolean;
}
/** 전체 기간 배정이 아니라 바꾸지 않은 참여율 칸 */
export interface PasteHeld {
  person: string;
  column: string;
  /** 지금 값: '연차별 2025-09~2025-12 10%' */
  now: string;
  to: string;
  reason: string;
}
/** 머리글의 과제명과 같은 과제가 없음 */
export interface PasteMissing {
  name: string;
  /** 넣지 못한 참여율 칸 수 */
  cells: number;
  similar: { id: string; name: string }[];
}
export interface PastePlan {
  /** 이름 열이 없어 아무것도 넣지 않음 */
  needsName?: true;
  /** 이름·연봉만 있어 연봉만 바꿈 (D90) */
  salaryOnly?: SalaryOnly;
  missing: PasteMissing[];
  changes: PasteChange[];
  held: PasteHeld[];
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
/** 엑셀에서 '없음'으로 쓰는 표시 */
const isEmpty = (t: string) => /^[-–—·]?$/.test(t.trim());

/** 참여율 글자 → 값. 읽을 수 없으면 undefined */
export function readPastedRate(text: string, ratio: boolean): number | null | undefined {
  if (UNDECIDED.test(text.trim())) return null;
  const n = readNumber(text);
  if (!n) return undefined;
  const v = ratio && !n.percent ? n.value * 100 : n.value;
  const r = Math.round(v * 100) / 100;
  return r <= 100 && Math.abs(r - v) < 1e-9 ? r : undefined; // 소수 셋째 자리부터는 줄이지 않고 거절
}

/** 지급구분 글자 → 현금/현물. 읽을 수 없으면 undefined */
function readFund(text: string): 'cash' | 'inKind' | undefined {
  const cash = text.includes('현금');
  const inKind = text.includes('현물');
  return cash === inKind ? undefined : cash ? 'cash' : 'inKind';
}

const norm = (t: string) => t.replace(/\s+/g, '').toLowerCase();
const plain = (t: string) => t.replace(/\(.*?\)|\*/g, '').trim();
const FIELD_BY_LABEL = new Map<string, Column>([...COLUMNS.map((c) => [COLUMN_LABEL[c], c] as const), ['연구인력', 'researcher']]);

/** 연봉의 적용 시작 월 (연봉만 수정할 때만 씀, D90) */
const FROM_HEAD = /^(연봉)?적용(시작)?(연?월|일)$|^(연봉)?적용시작$/;
const FROM_LABEL = '적용 시작 월';

/** 붙여넣은 열이 뜻하는 것. fund의 projectIds = 지급구분이 붙는 과제 */
type Target = { kind: Column } | { kind: 'from' } | { kind: 'rate'; projectId: string; label: string } | { kind: 'fund'; projectIds: string[]; label: string } | { kind: 'missing'; name: string } | { kind: 'skip' };

const FUND_HEAD = /^(지급|재원|현금\/?현물)구분$|^지급방식$/;
const RATE_HEAD = /^참여율(\(%\))?$/;
/** 이 앱의 표·엑셀에 있는 계산된 열: 알리지 않고 넘어감 */
const COMPUTED = /^(합계|소계|총계|참여율합계|총참여율|외부과제|잔여|잔여참여율|앞으로줄어드는잔여|3책5공|상태|(연간)?추가가능인건비|no\.?|번호|순번)$/;

/** 이름 비교: 띄어쓰기·대소문자 무시. aliases = 사용자가 '이 과제'라고 고른 머리글 (norm한 이름 → 과제 id) */
function projectOf(d: Dataset, text: string, aliases: PasteInput['aliases']): Project | 'many' | undefined {
  const t = norm(text);
  if (t === '') return undefined;
  const picked = d.projects.find((p) => p.id === aliases?.[t]);
  if (picked) return picked;
  const found = d.projects.filter((p) => norm(p.name) === t || norm(p.code) === t);
  return found.length > 1 ? 'many' : found[0];
}

interface Head {
  targets: (Target | undefined)[];
  /** 머리글 줄 수 (0 = 머리글 없음) */
  lines: number;
  unknown: { text: string; reason: string }[];
}

/** aliases에 쓰는 열쇠 */
export const aliasKey = norm;

/** 글자를 두 자씩 끊어 겹치는 정도 (0~1) */
function likeness(a: string, b: string): number {
  const pairs = (t: string) => Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2));
  const [x, y] = [pairs(a), pairs(b)];
  const rest = [...y];
  let same = 0;
  for (const p of x) {
    const i = rest.indexOf(p);
    if (i >= 0) {
      rest.splice(i, 1);
      same++;
    }
  }
  return x.length + y.length === 0 ? 0 : (2 * same) / (x.length + y.length);
}

/** 이름이 비슷한 과제 (한쪽이 다른 쪽을 품거나 글자가 많이 겹침). 이미 다른 열에 맞춘 과제는 뺌 */
function similarProjects(d: Dataset, name: string, used: ReadonlySet<string>): { id: string; name: string }[] {
  const letters = (t: string) => norm(t).replace(/[^\p{L}\p{N}]/gu, '');
  const t = letters(name);
  return d.projects
    .filter((p) => !used.has(p.id))
    .map((p) => {
      const n = letters(p.name);
      const inside = Math.min(n.length, t.length) >= 2 && (n.includes(t) || t.includes(n));
      return { id: p.id, name: projectName(p), score: inside ? 1 : likeness(n, t) };
    })
    .filter((x) => x.score >= 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ id, name: label }) => ({ id, name: label }));
}

function readHead(d: Dataset, cells: string[][], aliases: PasteInput['aliases']): Head {
  const [first = [], second = []] = cells;
  const none: Head = { targets: [], lines: 0, unknown: [] };
  if (first.some((t) => readNumber(t.replace(/,/g, '')))) return none;
  const isSub = (t: string) => FUND_HEAD.test(norm(plain(t))) || RATE_HEAD.test(norm(t));
  const double = second.some(isSub) && second.every((t) => t === '' || isSub(t) || FIELD_BY_LABEL.has(plain(t)));
  const unknown: Head['unknown'] = [];
  type Raw = Target | { kind: 'fund'; projectIds?: undefined } | undefined;
  let group: Project | undefined; // 병합된 과제명
  let lost: string | undefined; // 병합된 과제명인데 그런 과제가 없음
  /** 그 열이 참여율로 보이는지: 채워진 칸의 절반 이상이 참여율로 읽힘 */
  const hasRates = (i: number) => {
    const filled = cells.slice(double ? 2 : 1).flatMap((r) => (isEmpty(r[i] ?? '') ? [] : [r[i]!]));
    return filled.length > 0 && filled.filter((t) => readPastedRate(t, false) !== undefined).length * 2 >= filled.length;
  };
  const raw = Array.from({ length: Math.max(first.length, double ? second.length : 0) }, (_, i): Raw => {
    const top = first[i] ?? '';
    const sub = double ? (second[i] ?? '') : '';
    const field = FIELD_BY_LABEL.get(plain(top)) ?? FIELD_BY_LABEL.get(plain(sub));
    if (field) {
      group = undefined;
      lost = undefined;
      return { kind: field };
    }
    if (FROM_HEAD.test(norm(plain(top)))) {
      group = undefined;
      lost = undefined;
      return { kind: 'from' };
    }
    if (top === '' && sub === '') return undefined;
    if (top !== '') lost = undefined;
    else if (lost !== undefined) return FUND_HEAD.test(norm(plain(sub))) ? { kind: 'skip' } : { kind: 'missing', name: lost };
    // '과제X 참여율' · '과제X 지급구분'처럼 한 칸에 함께 쓴 머리글
    const suffix = /^(.+?)\s*(참여율(?:\(%\))?|지급\s*구분)$/.exec(top);
    const pj = projectOf(d, top, aliases) ?? (suffix ? projectOf(d, suffix[1]!, aliases) : undefined);
    if (pj === 'many') {
      group = undefined;
      unknown.push({ text: top, reason: '같은 이름의 과제가 둘 이상 · 과제번호로 쓰세요' });
      return undefined;
    }
    if (pj) group = pj;
    else if (top !== '' && !isSub(top)) {
      group = undefined;
      if (COMPUTED.test(norm(plain(top)))) return { kind: 'skip' };
      const part = sub || (suffix?.[2] ?? '');
      const name = (sub === '' && suffix ? suffix[1]! : top).trim();
      if (part !== '' && FUND_HEAD.test(norm(plain(part)))) {
        if (sub !== '') lost = name;
        return { kind: 'skip' }; // 없는 과제의 지급구분. 과제가 없다는 안내는 참여율 열에서
      }
      if (hasRates(i)) {
        if (sub !== '') lost = name;
        return { kind: 'missing', name };
      }
      unknown.push({ text: top, reason: '표에 없는 열이라 쓰지 않음 (과제명 또는 과제번호로 쓰세요)' });
      return { kind: 'skip' };
    }
    const what = sub || (pj ? (suffix && projectOf(d, top, aliases) === undefined ? suffix[2]! : '') : top);
    const fund = FUND_HEAD.test(norm(plain(what)));
    const bound = pj || (double && top === '' ? group : undefined);
    if (bound) return fund ? { kind: 'fund', projectIds: [bound.id], label: `${projectName(bound)} 지급구분` } : { kind: 'rate', projectId: bound.id, label: projectName(bound) };
    if (fund) return { kind: 'fund' };
    unknown.push({ text: top || sub, reason: '어느 과제의 참여율인지 알 수 없음 · 머리글에 과제명을 넣으세요' });
    return undefined;
  });
  if (!raw.some((t) => t && t.kind !== 'skip' && t.kind !== 'missing')) return none;

  // 없는 과제의 열도 자리를 차지해야 그 옆의 지급구분이 다른 과제에 붙지 않는다
  const rates = raw.flatMap((t, i): { i: number; id: string | undefined; label: string }[] => (t?.kind === 'rate' ? [{ i, id: t.projectId, label: t.label }] : t?.kind === 'missing' ? [{ i, id: undefined, label: t.name }] : []));
  const loose = raw.flatMap((t, i) => (t?.kind === 'fund' && !t.projectIds ? [i] : []));
  const before = loose.length > 0 && rates.length > 0 && loose[0]! < rates[0]!.i;
  const targets = raw.map((t, i): Target | undefined => {
    if (t?.kind !== 'fund' || t.projectIds) return t as Target | undefined;
    const to = loose.length === 1 && rates.length > 1 ? rates : [before ? rates.find((r) => r.i > i) : rates.filter((r) => r.i < i).at(-1)].filter((r) => r !== undefined);
    return { kind: 'fund', projectIds: to.flatMap((r) => r.id ?? []), label: to.length === 1 ? `${to[0]!.label} 지급구분` : OPTIONAL_LABEL.fund };
  });
  return { targets, lines: double ? 2 : 1, unknown };
}

/** 배정마다 기간과 참여율: '연차별 2025-09~2025-12 10%, 2026-01~2026-12 20%' (세 구간까지) */
function spansText(p: PairRate): string {
  const list = p.assignments.map((a) => `${fullRange(a)} ${rateLabel(a.rate)}`);
  return `연차별 ${list.slice(0, 3).join(', ')}${list.length > 3 ? ` 외 ${list.length - 3}구간` : ''}`;
}

const looksLikeName = (t: string) => t !== '' && !UNDECIDED.test(t) && !readNumber(t.replace(/,/g, '')) && !/^\d[\d.\-/ ]*$/.test(t) && readWon(t) === null;

/** 그 열의 값이 모두 참여율일 수 없는 금액(100 초과)인지. 빈칸은 넘어감 */
function hasAnnualAt(cells: string[][], col: number): boolean {
  const won = cells.map((r) => (r[col] ?? '').trim()).filter((t) => t !== '');
  return col > 0 && won.length > 0 && won.every((t) => (readWon(t) ?? 0) > 100);
}

/** 과제 열 없이 이름·연봉(+ 적용 시작 월)만 있는지. 있으면 그 열의 자리 (D90) */
function salaryColumns(cells: string[][], head: Head, start: SheetCol | undefined): SalaryColumns | undefined {
  const body = cells.slice(head.lines);
  const empty = (i: number) => body.every((r) => isEmpty(r[i] ?? ''));
  if (head.lines > 0) {
    const kinds = head.targets.map((t) => t?.kind);
    const at = { name: kinds.indexOf('name'), annual: kinds.indexOf('annual'), from: kinds.indexOf('from') };
    const only = kinds.every((k, i) => (k === undefined ? empty(i) : ['name', 'annual', 'from', 'skip'].includes(k)));
    return only && at.name >= 0 && at.annual >= 0 ? { name: at.name, annual: at.annual, ...(at.from >= 0 ? { from: at.from } : {}) } : undefined;
  }
  if (start && start.kind !== 'name' && start.kind !== 'annual') return undefined;
  const isDay = (t: string) => /^\d{8}$/.test(t) && readDate(t).ok; // 입사일(20250401)을 연봉으로 읽지 않게
  const month = body.some((r) => !isEmpty(r[2] ?? ''));
  const ok =
    body.every((r) => r.slice(3).every((t) => t === '') && (!r[0] || looksLikeName(r[0]))) &&
    body.some((r) => r[0]) &&
    hasAnnualAt(body.map((r) => r.map((t) => (isEmpty(t) ? '' : t))), 1) &&
    !body.every((r) => isEmpty(r[1] ?? '') || isDay(r[1]!)) &&
    body.every((r) => isEmpty(r[2] ?? '') || (readWon(r[2]!) ?? 0) <= 0 || readDate(r[2]!).ok) &&
    (!month || body.some((r) => readDate(r[2] ?? '').ok));
  return ok ? { name: 0, annual: 1, ...(month ? { from: 2 } : {}) } : undefined;
}

export interface PasteInput {
  cells: string[][];
  cols: readonly SheetCol[];
  /** 선택한 칸. 없으면 이름 칸. personId = 그 줄의 사람 (값 하나만 붙여넣을 때 씀) */
  at?: { col: number; personId?: string };
  /** 연봉 열을 숨긴 동안의 모든 열: 이름부터 붙여넣은 내용에 연봉 금액이 있으면 이 순서로 읽음 */
  colsWithAnnual?: readonly SheetCol[];
  /** 비율로 볼 수 있을 때의 선택 (기본 비율) */
  mode?: RatioMode;
  /** '바꾸지 않는 칸'도 전체 기간 값 하나로 바꿈 */
  overwrite?: boolean;
  /** '혹시 이 과제인가요?'에서 고른 과제: aliasKey(머리글) → 과제 id */
  aliases?: Readonly<Record<string, string>>;
  /** 급여 정산 기능을 켰는지: '현금'의 세부 재원 확인을 알림 */
  settlement?: boolean;
  ym: string;
  newId: () => string;
}

export function planPaste(d: Dataset, input: PasteInput): PastePlan {
  const { cells, ym, newId } = input;
  const at = input.at ?? { col: 0 };
  const problems: PasteProblem[] = [];
  const head = readHead(d, cells, input.aliases);
  // 이름·연봉만: 연봉만 수정. '+ 사람 추가' 줄에 붙여넣거나 등록된 사람이 없으면 사람을 새로 넣으려는 것이라 아래로
  const salary = d.persons.length > 0 && (!input.at || input.at.personId !== undefined) ? salaryColumns(cells, head, input.at && input.cols[input.at.col]) : undefined;
  if (salary) {
    const plan = planSalary(d, cells.slice(head.lines).map((line, i) => ({ line, no: i + head.lines + 1 })), salary, ym);
    return { ...plan, problems: [...head.unknown.map((u) => ({ line: 1, column: u.text, text: u.text, reason: '연봉만 수정이라 쓰지 않음' })), ...plan.problems] };
  }
  const full = input.colsWithAnnual;
  const cols = full && head.lines === 0 && at.col === 0 && hasAnnualAt(cells, full.findIndex((c) => c.kind === 'annual')) ? full : input.cols;

  // 열 맞추기: map[붙여넣은 열] = 뜻
  let map: (Target | undefined)[];
  if (head.lines > 0) {
    map = head.targets;
    for (const u of head.unknown) problems.push({ line: 1, column: u.text, text: u.text, reason: u.reason });
  } else {
    const start = cols[at.col]!;
    // 직급 칸은 직급과 이름을 구별할 수 없어 이름으로 보지 않음
    const names = (start.kind === 'name' || (start.kind !== 'position' && cells.some((r) => r.length > 1))) && cells.every((r) => !r[0] || looksLikeName(r[0])) && cells.some((r) => r[0]);
    const from = start.kind === 'name' ? at.col + 1 : at.col;
    const width = Math.max(0, ...cells.map((r) => r.length));
    const pick = Array.from({ length: width }, (_, i) => (names ? (i === 0 ? cols.find((c) => c.kind === 'name') : cols[from + i - 1]) : cols[at.col + i]));
    const all = pick.flatMap((c) => (c?.kind === 'rate' ? [c.projectId] : []));
    // 이름처럼 보이지 않는 값(숫자 등)은 이름 칸에 붙여넣어도 이름으로 읽지 않음
    map = pick.map((c) => (!c || (c.kind === 'name' && !names) ? undefined : c.kind === 'fund' ? { kind: 'fund', projectIds: all, label: c.label } : c.kind === 'rate' ? { kind: 'rate', projectId: c.projectId, label: c.label } : { kind: c.kind }));
  }
  const nameAt = map.findIndex((c) => c?.kind === 'name');
  const onlyPerson = nameAt < 0 && head.lines === 0 && cells.length === 1 && cells[0]!.length === 1 ? d.persons.find((p) => p.id === at.personId) : undefined;
  if (nameAt < 0 && !onlyPerson) return { needsName: true, missing: [], changes: [], held: [], newPeople: [], problems: [], kept: 0, ratioChoice: false, apply: (now) => now };
  const body = cells.slice(head.lines).map((line, i) => ({ line, no: i + head.lines + 1 }));

  const rateTexts = body.flatMap(({ line }) => line.filter((_, i) => map[i]?.kind === 'rate' || map[i]?.kind === 'missing'));
  const ratioChoice = looksLikeRatio(rateTexts);
  const ratio = ratioChoice && input.mode !== 'asis';
  const mixed = rateTexts.some((t) => (readNumber(t)?.value ?? 0) > 1);

  const changes: PasteChange[] = [];
  const created: { id: string; row: PeopleRow }[] = [];
  const updated = new Map<string, Person>();
  const held: PasteHeld[] = [];
  const lostCells = new Map<string, number>(map.flatMap((t) => (t?.kind === 'missing' ? [[t.name, 0]] : [])));
  const edits: { personId: string; projectId: string; rate?: number | null; fund?: 'cash' | 'inKind'; whole?: boolean }[] = [];
  const used = new Map<string, number>();
  let kept = 0;

  body.forEach(({ line, no }) => {
    if (line.every((t) => t === '')) return;
    const fail = (column: string, text: string, reason: string, secret?: boolean) => problems.push({ line: no, column, text, reason, ...(secret ? { secret } : {}) });

    // 사람 찾기
    let person: Person | undefined;
    let row: PeopleRow;
    if (nameAt >= 0) {
      const name = (line[nameAt] ?? '').trim();
      if (!name) return void fail('이름', '', '이름이 비어 있어 이 줄은 넣지 않음');
      const same = d.persons.filter((p) => p.name.trim() === name);
      if (same.length === 0 && isTotalName(name)) return void fail('이름', name, '합계 줄이라 넣지 않음');
      if (same.length > 1) return void fail('이름', name, `같은 이름 ${same.length}명 · 표에서 직접 입력하세요`);
      if (used.has(name)) return void fail('이름', name, `${used.get(name)}번째 줄과 같은 이름 · 이 줄은 넣지 않음`);
      used.set(name, no);
      person = same[0];
      row = person ? toRow(person, ym) : { ...emptyRow(newId()), name };
    } else {
      person = onlyPerson!;
      row = toRow(person, ym);
    }
    const who = row.name || '(이름 없음)';
    const before = row;

    // 지급구분: 과제 → 현금/현물
    const funds = new Map<string, 'cash' | 'inKind'>();
    const clash = new Set<string>(); // 한 과제에 현금과 현물이 함께 들어옴 (D78)
    line.forEach((text, j) => {
      const c = map[j];
      if (c?.kind !== 'fund' || isEmpty(text)) return;
      const v = readFund(text);
      if (!v) return void fail(c.label, text, "'현금' 또는 '현물'로 쓰세요");
      for (const id of c.projectIds) {
        if (funds.has(id) && funds.get(id) !== v) clash.add(id);
        else funds.set(id, v);
      }
    });
    for (const id of clash) {
      funds.delete(id);
      fail(`${projectName(d.projects.find((p) => p.id === id)!)} 지급구분`, '현금 · 현물', '같은 사람·같은 과제에 현금과 현물이 섞여 있어 이 칸은 넣지 않음 · 하나로 맞춰 쓰세요');
    }

    const pastedFields: { col: Column; text: string }[] = [];
    const touched = new Set<string>();
    line.forEach((text, j) => {
      const c = map[j];
      if (!c || c.kind === 'name') {
        if (!c && text && head.lines === 0) fail(`${j + 1}번째 열`, text, '표의 오른쪽 끝을 넘어 쓰지 않음', true);
        return;
      }
      if (c.kind === 'fund' || c.kind === 'skip') return;
      if (c.kind === 'missing') {
        if (!isEmpty(text) && readPastedRate(text, ratio) !== undefined) lostCells.set(c.name, lostCells.get(c.name)! + 1);
        return;
      }
      if (c.kind === 'from') return;
      if (text === '' || (c.kind === 'rate' && isEmpty(text))) return void kept++;
      // 적용 시작 월을 무시하고 현재 연봉을 바꾸지 않게
      const month = c.kind === 'annual' ? (line[map.findIndex((t) => t?.kind === 'from')] ?? '') : '';
      if (!isEmpty(month)) return void fail(FROM_LABEL, month,'연봉 변경은 이름·연봉·적용 시작 월만 따로 붙여넣으세요 · 이 줄의 연봉은 넣지 않음');
      if (c.kind !== 'rate') return void pastedFields.push({ col: c.kind, text });
      const { projectId } = c;
      if (clash.has(projectId)) return; // 위에서 알림
      touched.add(projectId);
      const v = readPastedRate(text, ratio);
      if (v === undefined) return void fail(c.label, text, RATE_HINT);
      const now = person && pairRate(d, { personId: person.id, projectId });
      const project = d.projects.find((p) => p.id === projectId)!;
      const span = autoSpan(project, person ?? {}) ?? autoSpan(project, {});
      if (!span && now?.kind !== 'single') return void fail(c.label, text, '사업기간이 없는 과제라 넣을 수 없음 · 과제 정보에서 사업기간을 먼저 넣으세요');
      const partial = now?.kind === 'byYear' || (now?.kind === 'single' && span !== null && !samePeriod(span, now.span));
      if (now && partial && !input.overwrite) {
        touched.delete(projectId); // 지급구분은 아래에서 따로 반영
        held.push({
          person: who,
          column: c.label,
          now: spansText(now),
          to: rateLabel(v),
          reason: now.kind === 'byYear' ? '연차별로 다르게 넣은 칸' : `전체 기간(${fullRange(span!)})이 아니라 일부 기간만 넣은 칸`,
        });
        return;
      }
      const nowFund = now ? fundKindText(now.assignments) : '';
      const wanted = funds.get(projectId);
      const fundText = wanted && (wanted === 'cash' ? '현금' : '현물');
      const fundChanges = fundText !== undefined && fundText !== (nowFund || '현물');
      if (now?.kind === 'single' && now.rate === v && !fundChanges && !partial) return;
      // 재원이 섞인 배정을 하나로 합치면 가장 긴 기간의 재원이 남음 (setPairRate)
      const merged = partial && !fundText && nowFund.includes('·') ? fundKindText([{ fundSource: mainFundSource(now!.assignments) }]) : undefined;
      const n = readNumber(text);
      const checks = [
        ...(mixed && n && !n.percent && n.value <= 1 ? [`${rateLabel(v)}가 맞는지 확인`] : []),
        ...(input.settlement && fundChanges && wanted === 'cash' ? ['재원 확인 필요'] : []),
      ];
      const from = (now && (partial ? spansText(now) : pairText(now))) || '·';
      const newFund = fundChanges ? fundText : merged;
      changes.push({
        person: who,
        column: c.label,
        from: newFund && nowFund ? `${from} · ${nowFund}` : from,
        to: `${rateLabel(v)}${partial ? ` (전체 기간 ${fullRange(span!)})` : ''}${newFund ? ` · ${newFund}` : ''}`,
        ...(checks.length > 0 ? { check: checks.join(' · ') } : {}),
      });
      edits.push({ personId: row.id, projectId, rate: v, ...(wanted ? { fund: wanted } : {}), ...(partial ? { whole: true } : {}) });
    });
    // 참여율 칸이 비었어도 이미 배정된 과제의 지급구분은 바꿈
    for (const [projectId, fund] of funds) {
      if (touched.has(projectId) || !person) continue;
      const now = fundKindText(pairRate(d, { personId: person.id, projectId }).assignments);
      const to = fund === 'cash' ? '현금' : '현물';
      if (now === '' || now === to) continue;
      changes.push({ person: who, column: `${projectName(d.projects.find((p) => p.id === projectId)!)} 지급구분`, from: now, to, ...(input.settlement && fund === 'cash' ? { check: '재원 확인 필요' } : {}) });
      edits.push({ personId: row.id, projectId, fund });
    }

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

  const matched = new Set(map.flatMap((t) => (t?.kind === 'rate' ? [t.projectId] : [])));
  return {
    missing: [...lostCells].map(([name, count]) => ({ name, cells: count, similar: similarProjects(d, name, matched) })),
    changes,
    held,
    newPeople: created.map((x) => x.row.name),
    problems,
    kept,
    ratioChoice,
    apply(now) {
      const people = [...now.persons.map((p) => updated.get(p.id) ?? p), ...toPersons(created.map((x) => x.row).filter((r) => !isBlank(r)), [], ym)];
      let next: Dataset = { ...now, persons: people };
      next = { ...next, assignments: refitAuto(next) };
      for (const { personId, projectId, rate, fund, whole } of edits) {
        const attrs = fund && fundAttrs(next, personId, projectId, fund);
        const assignments =
          rate === undefined
            ? attrs && setPairAttrs(next, personId, projectId, attrs)
            : setPairRate(next, { personId, projectId, rate, newId, ...(whole ? { span: null } : {}), ...(attrs ? { attrs } : {}) }, whole);
        if (assignments) next = { ...next, assignments };
      }
      return next;
    },
  };
}

/** 현금/현물 → 저장할 재원. 이미 현금 재원이면 그 세부 재원을 유지 */
export function fundAttrs(d: Dataset, personId: string, projectId: string, fund: 'cash' | 'inKind'): { fundSource: FundSource } {
  if (fund === 'inKind') return { fundSource: 'inKind' };
  const now = d.assignments.find((a) => a.personId === personId && a.projectId === projectId && a.fundSource !== 'inKind');
  const person = d.persons.find((p) => p.id === personId);
  const project = d.projects.find((p) => p.id === projectId);
  return { fundSource: now?.fundSource ?? (person && project ? cashSourceFor(person, project, d.company) : 'cashMinistry') };
}

/** 머리글에만 있던 꺼진 열을 켤지 알 수 있게: 바뀌는 열. 지급구분은 과제 칸 안에 보이므로 켜지 않는다 (D74) */
export const hiddenColumnsIn = (plan: PastePlan): OptionalColumn[] => OPTIONAL_COLUMNS.filter((c) => c !== 'fund' && plan.changes.some((x) => x.column === OPTIONAL_LABEL[c]));
