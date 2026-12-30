/**
 * 인원·참여율 표의 사람 칸 순수 함수 (D54·D61): 표 줄 ↔ 인력, 엑셀에서 복사한 글자 읽기, 칸별 점검.
 * 칸은 글자로 들고 있다가 저장할 때만 인력으로 바꾼다.
 */
import { DATE_HINT, readDate } from '../../domain/dateInput';
import type { Person } from '../../domain/types';
import { annualTotal, salaryForMonth } from '../../engine/cost';
import { createQuickPerson, normalizeDateInput, setLatestBaseSalary, sortedHistory } from '../calculator/model';

export const COLUMNS = ['name', 'position', 'hireDate', 'annual', 'resignDate', 'researcher'] as const;
export type Column = (typeof COLUMNS)[number];
/** 참여율 현황 표에 칸이 있는 열. '연구 인력'은 붙여넣기로만 읽음 (표에서는 '⋯' 메뉴와 여러 명 선택, D102) */
export type FieldColumn = Exclude<Column, 'researcher'>;
export const COLUMN_LABEL: Record<Column, string> = { name: '이름', position: '직급', hireDate: '입사일', annual: '연봉', resignDate: '퇴사일', researcher: '연구 인력' };

export interface PeopleRow {
  id: string;
  name: string;
  position: string;
  hireDate: string;
  annual: string;
  resignDate: string;
  /** 'O' · 'X'. 새 사람의 빈칸은 O */
  researcher: string;
  /** 연봉을 이 표에서 고칠 수 없는 이유 (급여 이력 여러 건·항목별 입력). 있으면 연봉 칸은 표시만 */
  locked?: string;
}

/** '연구 인력' 체크 (D102): 끈 사람만 아님. 직급이나 참여 이력으로 짐작하지 않는다 */
export const isResearcher = (p: Pick<Person, 'researcher'>): boolean => p.researcher !== false;
export function setResearcher(p: Person, on: boolean): Person {
  if (isResearcher(p) === on) return p;
  const { researcher: _old, ...rest } = p;
  return on ? rest : { ...rest, researcher: false };
}
/** O/X 글자 읽기. 읽을 수 없으면 undefined */
function readMark(text: string): 'O' | 'X' | undefined {
  const t = text.trim().toUpperCase();
  return /^([OYㅇ○◯]|예|TRUE|1)$/.test(t) ? 'O' : /^([XN×✕]|아니오|FALSE|0)$/.test(t) ? 'X' : undefined;
}

/** 표에서 연봉을 고칠 수 없는 이유. 급여 이력이 1건이고 기본급만 있으면 undefined */
export function annualLock(p: Person): string | undefined {
  if (p.salaryHistory.length > 1) return `급여 이력 ${p.salaryHistory.length}건`;
  const c = p.salaryHistory[0]?.components;
  return c && (c.allowances || c.bonus || c.insuranceEmployer || c.severanceReserve) ? '항목별 입력' : undefined;
}

/** 지금 적용되는 연봉(기본급 + 포함 항목). 이번 달 급여가 없으면 첫 이력, 이력이 없으면 undefined */
export function currentAnnual(p: Person, ym: string): number | undefined {
  const r = salaryForMonth(p, ym) ?? sortedHistory(p.salaryHistory)[0];
  return r && annualTotal(r.components);
}

export function toRow(p: Person, ym: string): PeopleRow {
  const annual = currentAnnual(p, ym);
  const locked = annualLock(p);
  return {
    id: p.id,
    name: p.name,
    position: p.position,
    hireDate: p.hireDate ?? '',
    annual: annual === undefined ? '' : annual.toLocaleString('ko-KR'),
    resignDate: p.resignDate ?? '',
    researcher: isResearcher(p) ? 'O' : 'X',
    ...(locked ? { locked } : {}),
  };
}

export const emptyRow = (id: string): PeopleRow => ({ id, name: '', position: '', hireDate: '', annual: '', resignDate: '', researcher: '' });
export const isBlank = (r: PeopleRow) => COLUMNS.every((c) => r[c].trim() === '');

/** 연봉 글자 → 원. 쉼표·공백·끝의 '원' 허용. 빈칸은 undefined, 읽을 수 없으면 null */
export function readWon(text: string): number | undefined | null {
  const t = text.replace(/[\s,₩]/g, '').replace(/원$/, '');
  if (t === '') return undefined;
  const n = Number(t);
  return /^\d+(\.0+)?$/.test(t) && Number.isSafeInteger(n) ? n : null;
}

/** 엑셀에서 복사한 글자(탭·줄바꿈, 따옴표로 감싼 칸)를 칸으로. 마지막 빈 줄은 버림 */
export function parseClipboard(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const src = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === '\t' || ch === '\n') {
      rows.at(-1)!.push(cell);
      cell = '';
      if (ch === '\n') rows.push([]);
    } else cell += ch;
  }
  rows.at(-1)!.push(cell);
  while (rows.length > 0 && rows.at(-1)!.every((c) => c.trim() === '')) rows.pop();
  return rows.map((r) => r.map((c) => c.replace(/\s+/g, ' ').trim()));
}

/** 칸을 벗어나거나 붙여넣을 때 읽을 수 있는 값은 표준 표기로. 못 읽는 값은 그대로 두어 칸에 오류를 보인다 */
export function tidy(col: Column, text: string): string {
  const t = text.trim();
  if (col === 'hireDate' || col === 'resignDate') {
    const r = readDate(t);
    return r.ok ? r.value : t;
  }
  if (col === 'annual') {
    const n = readWon(t);
    return typeof n === 'number' ? n.toLocaleString('ko-KR') : t;
  }
  if (col === 'researcher') return readMark(t) ?? t;
  return t;
}

/** 칸별 오류. 빈 줄은 점검하지 않음(저장할 때 버림) */
export function rowErrors(r: PeopleRow): Partial<Record<Column, string>> {
  if (isBlank(r)) return {};
  const e: Partial<Record<Column, string>> = {};
  if (r.name.trim() === '') e.name = '이름을 넣으세요';
  for (const c of ['hireDate', 'resignDate'] as const) if (r[c].trim() && !readDate(r[c]).ok) e[c] = DATE_HINT;
  if (!r.locked && readWon(r.annual) === null) e.annual = '숫자(원)로 넣으세요(예: 48,000,000)';
  if (r.researcher.trim() && !readMark(r.researcher)) e.researcher = 'O 또는 X로 쓰세요';
  if (!e.hireDate && !e.resignDate && r.hireDate.trim() && r.resignDate.trim() && normalizeDateInput(r.resignDate, 'end') < normalizeDateInput(r.hireDate, 'start'))
    e.resignDate = '입사일보다 뒤여야 함';
  return e;
}

/** 이름이 같은 줄의 이름 (오류는 아님: 동명이인 확인용) */
export function duplicateNames(rows: readonly { name: string }[]): Set<string> {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const n of rows.map((r) => r.name.trim()).filter(Boolean)) (seen.has(n) ? dup : seen).add(n);
  return dup;
}

/** 표 → 인력. 오류가 없을 때만 부른다. 고치지 않은 사람은 같은 객체를 그대로 돌려준다 */
export function toPersons(rows: readonly PeopleRow[], current: readonly Person[], ym: string): Person[] {
  const byId = new Map(current.map((p) => [p.id, p]));
  return rows
    .filter((r) => !isBlank(r))
    .map((r) => {
      const annual = readWon(r.annual) || undefined; // 0원은 미입력으로 봄
      const old = byId.get(r.id);
      if (!old) return setResearcher(createQuickPerson(r.id, { ...r, annual }), readMark(r.researcher) !== 'X');
      return applyRow(old, r, annual, ym);
    });
}

function applyRow(old: Person, r: PeopleRow, annual: number | undefined, ym: string): Person {
  const before = toRow(old, ym);
  if (COLUMNS.every((c) => before[c] === r[c])) return old;
  const { hireDate: _h, resignDate: _r, hireDateEstimated, ...rest } = old;
  const hireDate = r.hireDate.trim() ? normalizeDateInput(r.hireDate, 'start') : undefined;
  const resignDate = r.resignDate.trim() ? normalizeDateInput(r.resignDate, 'end') : undefined;
  const next = setResearcher(
    {
      ...rest,
      name: r.name.trim(),
      position: r.position.trim(),
      ...(hireDate ? { hireDate } : {}),
      ...(resignDate ? { resignDate } : {}),
      ...(hireDateEstimated && hireDate === old.hireDate ? { hireDateEstimated } : {}),
    },
    readMark(r.researcher) !== 'X',
  );
  return r.locked || before.annual === r.annual ? next : setAnnual(next, annual);
}

/** 연봉 바꾸기 (고칠 수 있는 사람만). 비우면 연봉 미입력 */
export function setAnnual(p: Person, annual: number | undefined): Person {
  if (annualLock(p)) return p;
  return annual ? setLatestBaseSalary(p, annual) : { ...p, salaryHistory: [] };
}
