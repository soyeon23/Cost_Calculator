/**
 * 엑셀 가져오기 (순수 함수). 가져오기 양식(importTemplate.json)으로 채운 통합문서를 앱 데이터(Dataset)로 바꾼다.
 * - 파일은 브라우저 안에서만 읽는다 (호출하는 쪽이 SheetJS로 읽은 WorkBook을 넘김, 전송 없음).
 * - 시트 사이는 '이름'(인력)과 '과제번호'(과제)로 연결한다.
 * - 오류는 모두 모아 '시트 · 행 · 열 · 사유'로 돌려준다. 하나라도 있으면 데이터를 만들지 않는다.
 */
import type { WorkBook, WorkSheet } from 'xlsx';
import type {
  Assignment,
  CompanySettings,
  Dataset,
  ExternalParticipation,
  Leave,
  Person,
  Project,
  SalaryRecord,
} from '../domain/types';
import { readDate, readMonth, type ReadDate } from '../domain/dateInput';
import { endDateOf, startDateOf } from '../domain/yearMonth';
import { openSalaryRecord } from '../engine/estimate';
import { cashSourceFor } from '../engine/suggest';
import { setYearRate } from '../engine/yearRates';
import { DEFAULT_PRESET } from '../rules';
import { parseBackupValue } from './backup';
import spec from './importTemplate.json';

type XLSXModule = typeof import('xlsx');

export interface ImportError {
  sheet: string;
  /** 엑셀 행 번호 (1행 = 머리글) */
  row?: number;
  /** 열 머리글 */
  col?: string;
  reason: string;
}
export interface ImportPreview {
  persons: number;
  projects: number;
  assignments: number;
  leaves: number;
  externals: number;
  salaryRecords: number;
  /** 급여 이력이 하나도 없는 인원 (연봉 미입력: 금액 없이 참여율만 점검) */
  noSalaryPersons: number;
  /** 급여 행에서 4대보험 또는 퇴직충당금을 비운 인원 (추정하지 않고 빼고 계산, D51) */
  noInsurancePersons: number;
}
/** companyProvided: 파일의 '회사' 시트에 행이 있었는지 (없으면 화면은 지금 회사 설정을 유지) */
export type ImportResult = { ok: true; dataset: Dataset; companyProvided: boolean; preview: ImportPreview } | { ok: false; errors: ImportError[] };

export interface ColumnSpec {
  key: string;
  header: string;
  type: 'text' | 'ym' | 'period' | 'hireDate' | 'resignDate' | 'won' | 'percent' | 'rate' | 'int' | 'yn' | 'enum';
  required?: boolean;
  /** 과제 시트: 같은 과제번호의 첫 행에서만 필수 (다음 행은 비우면 첫 행 값) */
  requiredOnFirst?: boolean;
  /** 칸은 비워도 되지만 머리글은 있어야 함 (머리글이 바뀐 것을 빈칸으로 잘못 읽지 않도록) */
  headerRequired?: boolean;
  note: string;
  default?: string;
  values?: Record<string, string>;
  /** 이전 양식의 머리글 이름 (같은 열로 읽음) */
  aliases?: string[];
  /** 이전 양식 2행의 예시 값 (예시 행으로 알아보고 건너뜀) */
  oldExamples?: string[];
}
export interface SheetSpec {
  name: string;
  required: boolean;
  columns: ColumnSpec[];
  example: string[];
  /** 지금 양식에는 없지만 이전 양식 파일에서 계속 읽는 열 (example = 이전 양식의 예시 값) */
  legacyColumns?: (ColumnSpec & { example: string })[];
}
export const IMPORT_TEMPLATE = spec as { version: number; guide: string; sheets: SheetSpec[] };

const MAX_ROWS = 5000;
const MAX_ERRORS = 200;

// ───────── 칸 값 읽기 ─────────

type Cell = { t?: string; v?: unknown; w?: string; z?: unknown } | undefined;
type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string } | { ok: true; value: undefined; empty: true };

const pad2 = (n: number) => String(n).padStart(2, '0');
const isEmptyCell = (c: Cell) => c === undefined || c.v === undefined || c.v === null || (typeof c.v === 'string' && c.v.trim() === '');
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** 엑셀 날짜 칸이면 {y, m, d} */
function excelDate(X: XLSXModule, c: Cell): { y: number; m: number; d: number } | undefined {
  if (!c) return undefined;
  if (c.t === 'd' && c.v instanceof Date) return { y: c.v.getFullYear(), m: c.v.getMonth() + 1, d: c.v.getDate() };
  if (c.t === 'n' && typeof c.v === 'number' && typeof c.z === 'string' && X.SSF.is_date(c.z)) {
    const p = X.SSF.parse_date_code(c.v);
    if (p) return { y: p.y, m: p.m, d: p.d };
  }
  return undefined;
}
const text = (c: Cell) => (c === undefined || c.v === undefined || c.v === null ? '' : String(c.v).trim());

function parseYm(X: XLSXModule, c: Cell): Parsed<string> {
  const dt = excelDate(X, c);
  if (dt) return { ok: true, value: `${dt.y}-${pad2(dt.m)}` };
  return fromText(readMonth, c, '연월 형식이 아님', 'YYYY-MM으로 입력');
}

/** 글자·숫자 칸은 화면 입력칸과 같은 규칙으로 읽는다 (domain/dateInput.ts) */
function fromText(read: (t: string) => ReadDate, c: Cell, badFormat: string, howTo: string): Parsed<string> {
  const s = text(c);
  const r = read(s);
  if (r.ok) return r;
  const reason = { month: `없는 달 ('${s}')`, day: `없는 날짜 ('${s}')`, format: `${badFormat} ('${s}', ${howTo})` }[r.reason];
  return { ok: false, reason };
}

/**
 * 과제·배정 기간 (D37): YYYY-MM 또는 YYYY-MM-DD.
 * 엑셀 날짜 칸은 1일이면 월(YYYY-MM)로 본다 — '2026-12'를 쓰면 엑셀이 12월 1일 날짜로 바꾸기 때문. 1일이 아니면 그 날짜.
 */
function parsePeriod(X: XLSXModule, c: Cell): Parsed<string> {
  const dt = excelDate(X, c);
  if (dt) return { ok: true, value: dt.d === 1 ? `${dt.y}-${pad2(dt.m)}` : `${dt.y}-${pad2(dt.m)}-${pad2(dt.d)}` };
  return fromText(readDate, c, '기간 형식이 아님', 'YYYY-MM 또는 YYYY-MM-DD로 입력');
}

/** 입사일(월만 → 1일) · 퇴사일(월만 → 말일) */
function parseDay(X: XLSXModule, c: Cell, monthOnly: 'first' | 'last'): Parsed<string> {
  const dt = excelDate(X, c);
  if (dt) return { ok: true, value: `${dt.y}-${pad2(dt.m)}-${pad2(dt.d)}` };
  const r = fromText(readDate, c, '날짜 형식이 아님', 'YYYY-MM-DD 또는 YYYY-MM으로 입력');
  if (!r.ok || r.value === undefined || r.value.length > 7) return r;
  const [y, m] = r.value.split('-').map(Number) as [number, number];
  return { ok: true, value: `${r.value}-${monthOnly === 'first' ? '01' : pad2(daysIn(y, m))}` };
}

function parseNumber(c: Cell): number | undefined {
  if (c?.t === 'n' && typeof c.v === 'number') return c.v;
  const s = text(c).replace(/[,\s원]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return undefined;
  return Number(s);
}

function parseWon(c: Cell): Parsed<number> {
  const n = parseNumber(c);
  if (n === undefined) return { ok: false, reason: `금액이 숫자가 아님 ('${text(c)}')` };
  if (!Number.isInteger(n)) return { ok: false, reason: `금액은 원 단위 정수 ('${text(c)}')` };
  if (n < 0) return { ok: false, reason: '금액은 0 이상' };
  if (!Number.isSafeInteger(n)) return { ok: false, reason: '금액이 너무 큼' };
  return { ok: true, value: n };
}

/** 퍼센트: 0~100, 소수 둘째 자리까지. 30% 백분율 서식(0.3)과 '30%' 글자도 받음 */
function parsePercent(c: Cell): Parsed<number> {
  const s = text(c);
  let n: number | undefined;
  if (c?.t === 'n' && typeof c.v === 'number') n = typeof c.z === 'string' && c.z.includes('%') ? c.v * 100 : c.v;
  else if (/%$/.test(s)) n = parseNumber({ v: s.slice(0, -1) });
  else n = parseNumber(c);
  if (n === undefined) return { ok: false, reason: `숫자가 아님 ('${s}')` };
  const rounded = Math.round(n * 100) / 100;
  if (Math.abs(rounded - n) > 1e-9) return { ok: false, reason: `소수 둘째 자리까지만 입력 ('${s}')` };
  if (rounded < 0 || rounded > 100) return { ok: false, reason: `0~100 범위 밖 (${rounded})` };
  return { ok: true, value: rounded };
}

const YN: Record<string, boolean> = { Y: true, N: false, 예: true, 아니오: false, O: true, X: false, TRUE: true, FALSE: false, '1': true, '0': false };
function parseYn(c: Cell): Parsed<boolean> {
  if (c?.t === 'b') return { ok: true, value: Boolean(c.v) };
  const v = YN[text(c).toUpperCase()];
  return v === undefined ? { ok: false, reason: `Y 또는 N으로 입력 ('${text(c)}')` } : { ok: true, value: v };
}

function parseCell(X: XLSXModule, col: ColumnSpec, c: Cell): Parsed<unknown> {
  const empty = isEmptyCell(c);
  if (empty && col.default === undefined) return col.required ? { ok: false, reason: '필수 칸이 비어 있음' } : { ok: true, value: undefined, empty: true };
  const cell: Cell = empty ? { t: 's', v: col.default } : c;
  switch (col.type) {
    case 'text':
      return { ok: true, value: text(cell) };
    case 'ym':
      return parseYm(X, cell);
    case 'period':
      return parsePeriod(X, cell);
    case 'hireDate':
      return parseDay(X, cell, 'first');
    case 'resignDate':
      return parseDay(X, cell, 'last');
    case 'won':
      return parseWon(cell);
    case 'percent':
      return parsePercent(cell);
    case 'rate': // 배정의 참여율: 숫자 또는 '미정'·'?' (인원·참여율 표와 같음, D61)
      return ['미정', '?'].includes(text(cell)) ? { ok: true, value: null } : parsePercent(cell);
    case 'int': {
      const n = parseNumber(cell);
      return n !== undefined && Number.isInteger(n) && n >= 1 ? { ok: true, value: n } : { ok: false, reason: `1 이상의 정수 ('${text(cell)}')` };
    }
    case 'yn':
      return parseYn(cell);
    case 'enum': {
      const s = text(cell);
      const values = col.values ?? {};
      const found = Object.entries(values).find(([label, code]) => label === s || (code !== '' && code === s));
      // 배정의 재원 '현금': 사람·과제·회사 설정을 알아야 정할 수 있어 배정을 만들 때 정함 (D79)
      if (!found && col.key === 'fundSource' && s === '현금') return { ok: true, value: CASH_ONLY };
      return found ? { ok: true, value: found[1] } : { ok: false, reason: `${Object.keys(values).join(' / ')} 중 하나 ('${s}')` };
    }
  }
}

/** 재원 칸에 '현금'이라고만 적음 */
const CASH_ONLY = 'cash';

// ───────── 시트 읽기 ─────────

interface RowData {
  row: number;
  values: Record<string, unknown>;
  /** 비어 있던 칸 (기본값이 들어갔어도 표시) */
  blank: Set<string>;
}

const normHeader = (s: string) => s.replace(/\*/g, '').replace(/\s+/g, '').trim();

const YEAR_RATE_RE = /^(\d+)차참여율$/;

/** 배정 시트: 양식보다 많은 '6차 참여율' 같은 열. 참여율인데 읽을 수 없는 머리글은 오류(빈칸 = 미참여로 잘못 읽지 않도록) */
function moreYearColumns(spec: SheetSpec, headers: string[], errors: ImportError[]): (ColumnSpec & { example: string })[] {
  const known = new Set(spec.columns.map((c) => normHeader(c.header)));
  return headers
    .filter((h) => !known.has(h) && h.includes('참여율'))
    .flatMap((h) => {
      const year = Number(YEAR_RATE_RE.exec(h)?.[1] ?? 0);
      if (year >= 1) return [{ key: `rate${year}`, header: h, type: 'rate' as const, note: '', example: '' }];
      errors.push({ sheet: spec.name, row: 1, col: h, reason: "읽을 수 없는 참여율 열 ('1차 참여율'처럼 쓰세요)" });
      return [];
    });
}

function readSheet(X: XLSXModule, ws: WorkSheet, spec: SheetSpec, errors: ImportError[]): RowData[] {
  const ref = ws['!ref'];
  if (!ref) return [];
  const range = X.utils.decode_range(ref);
  const at = (r: number, c: number): Cell => ws[X.utils.encode_cell({ r, c })] as Cell;

  // 머리글(1행) → 열 번호
  const colIndex = new Map<string, number>();
  for (let c = range.s.c; c <= range.e.c; c++) {
    const h = normHeader(text(at(0, c)));
    if (h) colIndex.set(h, c);
  }
  const extra = [...(spec.legacyColumns ?? []), ...(spec.name === '배정' ? moreYearColumns(spec, [...colIndex.keys()], errors) : [])];
  const sheet = { ...spec, columns: [...spec.columns, ...extra], example: [...spec.example, ...extra.map((c) => c.example)] };
  const indexOf = (col: ColumnSpec) => [col.header, ...(col.aliases ?? [])].map((h) => colIndex.get(normHeader(h))).find((c) => c !== undefined);
  const missing = sheet.columns.filter((col) => indexOf(col) === undefined);
  const needed = missing.filter((x) => x.required || x.headerRequired);
  for (const col of needed) errors.push({ sheet: sheet.name, row: 1, col: col.header, reason: '머리글에 이 열이 없음 (양식의 머리글을 바꾸지 마세요)' });
  if (needed.length > 0) return [];
  const cellOf = (r: number, col: ColumnSpec): Cell => {
    const c = indexOf(col);
    return c === undefined ? undefined : at(r, c);
  };

  if (range.e.r > MAX_ROWS) {
    errors.push({ sheet: sheet.name, reason: `행이 너무 많음 (최대 ${MAX_ROWS}행)` });
    return [];
  }
  const out: RowData[] = [];
  for (let r = 1; r <= range.e.r; r++) {
    const cells = sheet.columns.map((col) => cellOf(r, col));
    if (cells.every(isEmptyCell)) continue;
    // 2행이 양식의 입력 예시와 같으면 건너뜀 (이전 양식에 없던 열은 비교하지 않음)
    const isExample = (col: ColumnSpec, i: number) => {
      const given = text(cells[i]).replace(/,/g, '');
      return [sheet.example[i] ?? '', ...(col.oldExamples ?? [])].some((e) => e.replace(/,/g, '') === given);
    };
    if (r === 1 && sheet.columns.every((col, i) => missing.includes(col) || isExample(col, i))) continue;
    const values: Record<string, unknown> = {};
    const blank = new Set(sheet.columns.filter((_, i) => isEmptyCell(cells[i])).map((c) => c.key));
    sheet.columns.forEach((col, i) => {
      const p = parseCell(X, col, cells[i]);
      if (!p.ok) errors.push({ sheet: sheet.name, row: r + 1, col: col.header, reason: p.reason });
      else values[col.key] = p.value;
    });
    out.push({ row: r + 1, values, blank });
  }
  return out;
}

// ───────── 데이터 만들기 ─────────

/** 파일 바이트 → 통합문서. 숫자 서식(날짜·백분율 판별)이 필요해 cellNF를 켠다. 수식은 계산하지 않고 저장된 값만 읽음 */
export function readImportFile(X: XLSXModule, data: ArrayBuffer | Uint8Array): WorkBook {
  return X.read(data instanceof Uint8Array ? data : new Uint8Array(data), { type: 'array', cellNF: true, cellFormula: false, cellHTML: false });
}

/**
 * 바이트 → 가져오기 결과. 읽을 수 없는 파일도 예외 없이 오류로 돌려준다.
 * current: 지금 회사 설정. 파일의 '회사' 시트가 비어 있으면 이 설정이 유지되므로, 재원 '현금'을 정할 때도 이 설정을 본다 (D79)
 */
export function importExcel(X: XLSXModule, data: ArrayBuffer | Uint8Array, current?: CompanySettings): ImportResult {
  let wb: WorkBook;
  try {
    wb = readImportFile(X, data);
  } catch {
    return { ok: false, errors: [{ sheet: '(파일)', reason: '엑셀 파일(.xlsx)로 읽을 수 없음. 파일이 손상되었거나 다른 형식' }] };
  }
  return parseImportWorkbook(X, wb, current);
}

export function parseImportWorkbook(X: XLSXModule, wb: WorkBook, current?: CompanySettings): ImportResult {
  const errors: ImportError[] = [];
  if (!IMPORT_TEMPLATE.sheets.some((s) => wb.Sheets[s.name])) {
    return { ok: false, errors: [{ sheet: '(파일)', reason: `가져오기 양식의 시트(${IMPORT_TEMPLATE.sheets.map((s) => s.name).join(', ')})가 없음. 설정의 '양식 내려받기'로 받은 파일에 입력해 주세요` }] };
  }
  const rows = new Map<string, RowData[]>();
  for (const sheet of IMPORT_TEMPLATE.sheets) {
    const ws = wb.Sheets[sheet.name];
    if (!ws) {
      if (sheet.required) errors.push({ sheet: sheet.name, reason: '시트가 없음 (양식의 시트 이름을 바꾸지 마세요)' });
      rows.set(sheet.name, []);
      continue;
    }
    rows.set(sheet.name, readSheet(X, ws, sheet, errors));
  }
  const get = (name: string) => rows.get(name) ?? [];
  const str = (v: unknown) => (v === undefined ? '' : String(v));

  // 회사 (선택 시트, 한 행만)
  const companyRows = get('회사');
  for (const { row } of companyRows.slice(1)) errors.push({ sheet: '회사', row, reason: '회사 정보는 한 행만 (3행)' });
  const cv = companyRows[0]?.values;
  const company: CompanySettings = {
    size: (cv?.size as CompanySettings['size'] | undefined) ?? 'sme',
    specialistRegistered: (cv?.specialistRegistered as boolean | undefined) ?? false,
    ...(cv && str(cv.name) ? { name: str(cv.name) } : {}),
  };

  // 인력
  if (errors.length === 0 && get('인력').length === 0) errors.push({ sheet: '인력', reason: '입력된 인력이 없음 (3행부터 입력)' });
  if (errors.length === 0 && get('과제').length === 0) errors.push({ sheet: '과제', reason: '입력된 과제가 없음 (3행부터 입력)' });

  const personRows = new Map<string, number>();
  const persons: Person[] = [];
  for (const { row, values: v } of get('인력')) {
    const name = str(v.name);
    if (!name) continue;
    const first = personRows.get(name);
    if (first !== undefined) {
      errors.push({ sheet: '인력', row, col: '이름', reason: `같은 이름이 둘 이상 (${first}행과 ${row}행) · 이름으로 다른 시트와 연결하므로 구분해 주세요` });
      continue;
    }
    personRows.set(name, row);
    const hireDate = str(v.hireDate);
    const resignDate = v.resignDate === undefined ? undefined : str(v.resignDate);
    if (hireDate && resignDate && resignDate < hireDate) errors.push({ sheet: '인력', row, col: '퇴사일', reason: `퇴사일이 입사일(${hireDate})보다 앞섬` });
    persons.push({
      id: `p${persons.length + 1}`,
      name,
      position: str(v.position),
      ...(hireDate ? { hireDate } : {}),
      ...(resignDate ? { resignDate } : {}),
      ...(v.researcher === false ? { researcher: false as const } : {}),
      // 연봉만 아는 사람: 적용 시작을 정하지 않은 이력 1건 (인원·참여율 표와 같음, D50)
      salaryHistory: v.annual === undefined ? [] : [openSalaryRecord(v.annual as number, hireDate ? hireDate.slice(0, 7) : undefined)],
      leaves: [],
    });
  }
  const personByName = new Map(persons.map((p) => [p.name, p]));
  const findPerson = (sheet: string, row: number, name: unknown) => {
    const p = personByName.get(str(name));
    if (!p && str(name)) errors.push({ sheet, row, col: '이름', reason: `인력 시트에 없는 이름 ('${str(name)}')` });
    return p;
  };

  // 급여
  const noInsurance = new Set<string>();
  const salaryRowsOf = new Map<string, Map<string, number>>();
  for (const { row, values: v } of get('급여')) {
    const p = findPerson('급여', row, v.name);
    if (!p || v.effectiveFrom === undefined || v.baseSalary === undefined) continue;
    if (p.salaryHistory.some((r) => r.openStart)) {
      errors.push({ sheet: '급여', row, col: '이름', reason: `인력 시트(${personRows.get(p.name)}행)에도 연봉이 있음 · 한쪽에만 입력 (인상·수당·상여가 있으면 급여 시트)` });
      continue;
    }
    const from = str(v.effectiveFrom);
    const seen = salaryRowsOf.get(p.id) ?? new Map<string, number>();
    if (seen.has(from)) {
      errors.push({ sheet: '급여', row, col: '적용 시작월', reason: `같은 사람의 같은 적용 시작월이 둘 이상 (${seen.get(from)}행과 ${row}행)` });
      continue;
    }
    seen.set(from, row);
    salaryRowsOf.set(p.id, seen);
    // 비운 4대보험·퇴직충당금은 추정하지 않고 0으로 둔다 (D51). 미리보기에 인원 수만 알림
    if (v.insuranceEmployer === undefined || v.severanceReserve === undefined) noInsurance.add(p.id);
    const record: SalaryRecord = {
      effectiveFrom: from,
      components: {
        baseSalary: v.baseSalary as number,
        allowances: (v.allowances as number | undefined) ?? 0,
        bonus: (v.bonus as number | undefined) ?? 0,
        insuranceEmployer: (v.insuranceEmployer as number | undefined) ?? 0,
        severanceReserve: (v.severanceReserve as number | undefined) ?? 0,
        include: {
          allowances: v.incAllowances as boolean,
          bonus: v.incBonus as boolean,
          insuranceEmployer: v.incInsurance as boolean,
          severanceReserve: v.incSeverance as boolean,
        },
      },
    };
    p.salaryHistory.push(record);
  }
  for (const p of persons) p.salaryHistory.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

  // 과제 (과제번호별로 연차 행을 묶음)
  const projects: Project[] = [];
  const projectByCode = new Map<string, Project>();
  const yearRow = new Map<string, number>();
  const firstRow = new Map<string, number>();
  for (const { row, values: v, blank } of get('과제')) {
    const code = str(v.code);
    if (!code) continue;
    let p = projectByCode.get(code);
    if (!p) {
      if (blank.has('name')) errors.push({ sheet: '과제', row, col: '과제명', reason: '과제의 첫 행에는 과제명이 필요함' });
      p = {
        id: `pj${projects.length + 1}`,
        code,
        name: str(v.name),
        agency: str(v.agency),
        ...(str(v.ministry) ? { ministry: str(v.ministry) } : {}),
        periods: [],
        rulePresetId: DEFAULT_PRESET.id,
        projectType: v.projectType as Project['projectType'],
        countsTowardLimit: v.countsTowardLimit as boolean,
        ...(v.cashRatioMin !== undefined ? { cashRatioMin: v.cashRatioMin as number } : {}),
        ...(v.capTotal !== undefined ? { laborCostCap: v.capTotal as number } : {}),
        ...(v.partialMonth !== undefined ? { partialMonth: v.partialMonth as Project['partialMonth'] } : {}),
        ...(str(v.businessName) ? { businessName: str(v.businessName) } : {}),
      };
      projects.push(p);
      projectByCode.set(code, p);
      firstRow.set(code, row);
    } else {
      // 과제 단위 값은 같은 과제번호의 모든 행에서 같아야 함 (비운 칸은 첫 행 값을 따름)
      const same: [string, string, unknown, unknown][] = [
        ['name', '과제명', v.name, p.name],
        ['projectType', '유형', v.projectType, p.projectType],
        ['countsTowardLimit', '3책5공 산입', v.countsTowardLimit, p.countsTowardLimit],
        ['agency', '전문기관', v.agency, p.agency],
        ['ministry', '중앙행정기관', str(v.ministry), p.ministry ?? ''],
        ['cashRatioMin', '현금 비율 최소(%)', v.cashRatioMin, p.cashRatioMin],
        ['capTotal', '전체 기간 협약 인건비', v.capTotal, p.laborCostCap],
        ['partialMonth', '월중계산', v.partialMonth, p.partialMonth],
        ['businessName', '사업명', str(v.businessName), p.businessName ?? ''],
      ];
      for (const [key, col, a, b] of same) {
        if (!blank.has(key) && a !== b) errors.push({ sheet: '과제', row, col, reason: `같은 과제번호의 첫 행(${firstRow.get(code)}행)과 값이 다름` });
      }
    }
    if (v.year === undefined || v.start === undefined || v.end === undefined) continue;
    const year = v.year as number;
    const key = `${code}|${year}`;
    if (yearRow.has(key)) {
      errors.push({ sheet: '과제', row, col: '연차', reason: `같은 과제의 ${year}차년도가 둘 이상 (${yearRow.get(key)}행과 ${row}행)` });
      continue;
    }
    yearRow.set(key, row);
    if (endDateOf(str(v.end)) < startDateOf(str(v.start))) errors.push({ sheet: '과제', row, col: '종료월', reason: '종료월이 시작월보다 앞섬' });
    p.periods.push({ year, start: str(v.start), end: str(v.end) });
    if (v.agreedCash !== undefined || v.agreedInKind !== undefined) {
      const agreed = {
        ...(v.agreedCash !== undefined ? { cash: v.agreedCash as number } : {}),
        ...(v.agreedInKind !== undefined ? { inKind: v.agreedInKind as number } : {}),
      };
      p.laborCostAgreedByYear = { ...p.laborCostAgreedByYear, [year]: agreed };
    }
    // 이전 양식의 '연차별 한도': 현금·현물로 나누지 않고 기존 합계로 (D46)
    if (v.capByYear !== undefined) p.laborCostCapByYear = { ...p.laborCostCapByYear, [year]: v.capByYear as number };
  }
  for (const p of projects) {
    p.periods.sort((a, b) => a.year - b.year);
    for (let i = 1; i < p.periods.length; i++) {
      const prev = p.periods[i - 1]!;
      const cur = p.periods[i]!;
      if (startDateOf(cur.start) <= endDateOf(prev.end)) errors.push({ sheet: '과제', row: yearRow.get(`${p.code}|${cur.year}`), col: '시작월', reason: `${prev.year}차년도 기간(~${prev.end})과 겹침` });
    }
  }

  // 배정
  // - 연차별 참여율: 넣은 연차마다 한 줄, 빈칸 = 미참여, '미정'·'?' = 참여율 미정 (인원·참여율 표의 칸과 같은 함수, D61)
  // - 참여율 + 시작월 + 종료월: 기간을 직접 정한 배정 한 줄 (이전 양식과 같음, 참여율 빈칸 = 미정)
  const assignments: Assignment[] = [];
  const newId = () => `a${++assignmentSeq}`;
  let assignmentSeq = 0;
  /** 사람 × 과제 → 첫 행과 입력 방식, 재원 */
  const pairs = new Map<string, { row: number; byYear: boolean; fund: unknown }>();
  /** 저장될 회사 설정 */
  const kept = companyRows.length > 0 ? company : (current ?? company);
  const fundLabels = Object.keys(IMPORT_TEMPLATE.sheets.find((s) => s.name === '배정')!.columns.find((c) => c.key === 'fundSource')!.values!);
  for (const { row, values: v, blank } of get('배정')) {
    const person = findPerson('배정', row, v.name);
    const project = projectByCode.get(str(v.code));
    if (v.fundSource === CASH_ONLY) {
      // 신고한 회사만 '현금'을 요건에 맞는 재원으로. 신고하지 않았으면 전처럼 세부 재원을 적어야 함
      if (!kept.specialistRegistered) errors.push({ sheet: '배정', row, col: '재원', reason: `${fundLabels.join(' / ')} 중 하나 ('현금')` });
      v.fundSource = kept.specialistRegistered && person && project ? cashSourceFor(person, project, kept) : undefined;
    }
    if (str(v.code) && !project) errors.push({ sheet: '배정', row, col: '과제번호', reason: `과제 시트에 없는 과제번호 ('${str(v.code)}')` });
    if (!person || !project) continue;
    const typedYears = Object.keys(v).flatMap((k) => {
      const m = /^rate(\d+)$/.exec(k);
      return m && !blank.has(k) ? [Number(m[1])] : [];
    });
    const direct = ['rate', 'start', 'end'].some((k) => !blank.has(k));
    if (typedYears.length > 0 && direct) {
      errors.push({ sheet: '배정', row, col: '참여율', reason: '연차별 참여율과 참여율·시작월·종료월은 한 행에 함께 쓸 수 없음 (한쪽만 입력)' });
      continue;
    }
    const pair = `${person.id}|${project.id}`;
    const first = pairs.get(pair);
    if (first && (first.byYear || !direct)) {
      errors.push({ sheet: '배정', row, col: '이름', reason: `같은 사람·과제의 행이 이미 있음 (${first.row}행) · 연차별 참여율은 사람·과제마다 한 행` });
      continue;
    }
    if (first && first.fund !== undefined && v.fundSource !== undefined && first.fund !== v.fundSource)
      errors.push({ sheet: '배정', row, col: '재원', reason: `같은 사람·과제의 ${first.row}행과 재원이 다름 · 같은 과제는 모든 기간에서 재원이 하나여야 함` });
    if (!first) pairs.set(pair, { row, byYear: !direct, fund: v.fundSource });
    if (!direct) {
      const unknown = typedYears.filter((y) => !project.periods.some((x) => x.year === y));
      for (const y of unknown) errors.push({ sheet: '배정', row, col: `${y}차 참여율`, reason: `과제에 없는 연차 (${project.code}: ${project.periods.map((x) => `${x.year}차`).join('·') || '연차 없음'})` });
      if (typedYears.length === 0) errors.push({ sheet: '배정', row, col: '1차 참여율', reason: "참여율이 모두 비어 있음 · 참여하는 연차에 숫자를, 모르면 '미정'을 입력 (빈칸 = 그 연차 미참여)" });
      const readable = typedYears.filter((y) => v[`rate${y}`] !== undefined); // 읽지 못한 칸은 이미 보고됨
      if (unknown.length > 0 || v.fundSource === undefined) continue; // 재원 빈칸은 이미 보고됨
      let own: Assignment[] = [];
      for (const year of readable.sort((a, b) => a - b))
        own = setYearRate({ persons, projects, company, assignments: own }, { personId: person.id, projectId: project.id, year, rate: v[`rate${year}`] as number | null, newId }) ?? own;
      assignments.push(...own.map((a) => ({ ...a, role: v.role as Assignment['role'], fundSource: v.fundSource as Assignment['fundSource'] })));
      continue;
    }
    for (const [key, col] of [['start', '시작월'], ['end', '종료월']] as const)
      if (blank.has(key)) errors.push({ sheet: '배정', row, col, reason: '참여율·기간을 직접 정하는 행에는 시작월과 종료월이 모두 필요함' });
    if (v.start === undefined || v.end === undefined || v.fundSource === undefined) continue; // 읽지 못한 칸은 이미 보고됨
    const start = str(v.start);
    const end = str(v.end);
    if (endDateOf(end) < startDateOf(start)) {
      errors.push({ sheet: '배정', row, col: '종료월', reason: `종료월(${end})이 시작월(${start})보다 앞섬` });
      continue;
    }
    assignments.push({
      id: newId(),
      personId: person.id,
      projectId: project.id,
      role: v.role as Assignment['role'],
      start,
      end,
      rate: (v.rate as number | undefined) ?? null, // 빈칸 = 미정
      fundSource: v.fundSource as Assignment['fundSource'],
    });
  }

  // 휴직
  let leaveCount = 0;
  for (const { row, values: v } of get('휴직')) {
    const person = findPerson('휴직', row, v.name);
    if (!person || v.start === undefined || v.end === undefined) continue;
    if (str(v.end) < str(v.start)) {
      errors.push({ sheet: '휴직', row, col: '종료월', reason: '종료월이 시작월보다 앞섬' });
      continue;
    }
    const type = v.type as Leave['type'];
    if (v.monthlyPay !== undefined && type !== '출산전후휴가') {
      errors.push({ sheet: '휴직', row, col: '월지급액', reason: `월지급액은 출산전후휴가에만 입력 (유형: ${type})` });
      continue;
    }
    const leave: Leave = { start: str(v.start), end: str(v.end), type, ...(v.monthlyPay !== undefined ? { monthlyPay: v.monthlyPay as number } : {}) };
    person.leaves.push(leave);
    leaveCount++;
  }

  // 외부 참여 과제
  const externals: ExternalParticipation[] = [];
  for (const { row, values: v } of get('외부참여')) {
    const person = findPerson('외부참여', row, v.name);
    if (!person || v.start === undefined || v.end === undefined || v.rate === undefined) continue;
    if (str(v.end) < str(v.start)) {
      errors.push({ sheet: '외부참여', row, col: '종료월', reason: '종료월이 시작월보다 앞섬' });
      continue;
    }
    externals.push({
      id: `x${externals.length + 1}`,
      personId: person.id,
      title: str(v.title),
      organization: str(v.organization),
      role: v.role as ExternalParticipation['role'],
      start: str(v.start),
      end: str(v.end),
      rate: v.rate as number,
    });
  }

  if (errors.length) return { ok: false, errors: cap(errors) };

  const dataset: Dataset = { version: 10, company, persons, projects, assignments, externalParticipations: externals, presets: [DEFAULT_PRESET] };
  // 마지막으로 백업 불러오기와 같은 검증(Zod + 참조)을 한 번 더
  const checked = parseBackupValue(dataset);
  if (!checked.ok) return { ok: false, errors: checked.errors.map((reason) => ({ sheet: '(전체)', reason })) };

  return {
    ok: true,
    dataset: checked.data,
    companyProvided: companyRows.length > 0,
    preview: {
      persons: persons.length,
      projects: projects.length,
      assignments: assignments.length,
      leaves: leaveCount,
      externals: externals.length,
      salaryRecords: persons.reduce((s, p) => s + p.salaryHistory.length, 0),
      noSalaryPersons: persons.filter((p) => p.salaryHistory.length === 0).length,
      noInsurancePersons: noInsurance.size,
    },
  };
}

/** 시트(양식 순서) → 행 → 열(양식 순서) 순으로 정렬해 상한까지 */
function cap(list: ImportError[]): ImportError[] {
  const sheetIdx = (s: string) => IMPORT_TEMPLATE.sheets.findIndex((x) => x.name === s);
  const colIdx = (e: ImportError) => IMPORT_TEMPLATE.sheets.find((x) => x.name === e.sheet)?.columns.findIndex((c) => c.header === e.col) ?? -1;
  const errors = [...list].sort((a, b) => sheetIdx(a.sheet) - sheetIdx(b.sheet) || (a.row ?? 0) - (b.row ?? 0) || colIdx(a) - colIdx(b));
  if (errors.length <= MAX_ERRORS) return errors;
  return [...errors.slice(0, MAX_ERRORS), { sheet: '(전체)', reason: `외 ${errors.length - MAX_ERRORS}건의 오류` }];
}
