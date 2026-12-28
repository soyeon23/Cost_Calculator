/**
 * 연봉만 일괄 수정 (D90): 붙여넣은 내용에 과제 열 없이 이름·연봉(선택: 적용 시작 월)만 있을 때.
 * - 연봉만 바꾸고 참여율·지급구분·직급 등은 건드리지 않는다. 앱에 없는 이름은 새로 만들지 않는다.
 * - 적용 시작 월이 없으면 지금 적용 중인 급여를 바꾸고, 있으면 그 달부터의 연봉 변경을 급여 이력에 더한다.
 * - 수당·상여 등을 항목별로 넣은 사람은 연봉 숫자 하나로 바꿀 수 없어 이유를 적고 넘어간다.
 */
import { MONTH_HINT, readDate } from '../../domain/dateInput';
import type { Dataset, Person, SalaryRecord, YearMonth } from '../../domain/types';
import { compareYm } from '../../domain/yearMonth';
import { annualTotal, salaryForMonth } from '../../engine/cost';
import { openSalaryRecord } from '../../engine/estimate';
import { addMonths, hireYmOf, sortedHistory } from '../calculator/model';
import { readWon } from '../people/model';
import type { PastePlan } from './paste';

export interface SalaryColumns {
  name: number;
  annual: number;
  from?: number;
}
export interface SalaryOnly {
  /** 붙여넣은 연봉이 지금과 같은 사람 수 */
  unchanged: number;
  /** 연봉 칸이 비어 기존 연봉을 둔 사람 수 */
  kept: number;
  /** 앱에 없는 이름 */
  notFound: string[];
}

/** 합계 줄의 이름 */
export const isTotalName = (name: string) => /^(합|소|총|누)?계$|^총\s*합계$/.test(name.replace(/\s/g, ''));

const itemized = (r: SalaryRecord) => {
  const c = r.components;
  return !!(c.allowances || c.bonus || c.insuranceEmployer || c.severanceReserve);
};
const withBase = (r: SalaryRecord, annual: number): SalaryRecord => ({ ...r, components: { ...r.components, baseSalary: annual } });

/** 바꿀 급여: 지금(또는 적용 시작 월에) 적용되는 이력. 지금 적용할 이력이 없으면 첫 이력 */
const targetRecord = (p: Person, ym: YearMonth, from: YearMonth | undefined) => salaryForMonth(p, from ?? ym) ?? (from ? undefined : sortedHistory(p.salaryHistory)[0]);

/** 연봉 바꾸기. from이 있으면 그 달부터의 변경으로 더함(같은 달 이력이 있으면 그 이력을 바꿈) */
export function changeAnnual(p: Person, annual: number, ym: YearMonth, from?: YearMonth): Person {
  const target = targetRecord(p, ym, from);
  if (!from) return { ...p, salaryHistory: target ? p.salaryHistory.map((r) => (r === target ? withBase(r, annual) : r)) : [openSalaryRecord(annual, hireYmOf(p))] };
  const { openStart: _open, estimated: _est, ...copy } = withBase(target ?? openSalaryRecord(annual), annual);
  const rest = p.salaryHistory.filter((r) => r.openStart || r.effectiveFrom !== from);
  // '처음부터 적용' 이력의 시작월이 from과 같거나 뒤면 새 연봉을 덮으므로 앞으로 옮김 (그 전 달에도 적용되는 이력이라 금액은 그대로)
  const first = [from, ...rest.filter((r) => !r.openStart).map((r) => r.effectiveFrom)].sort(compareYm)[0]!;
  const moved = rest.map((r) => (r.openStart && compareYm(r.effectiveFrom, from) >= 0 ? { ...r, effectiveFrom: addMonths(first, -1) } : r));
  return { ...p, salaryHistory: sortedHistory([...moved, { ...copy, effectiveFrom: from }]) };
}

/** 연봉 칸이 비었는지: 빈칸·'-' */
const blank = (t: string) => /^[-–—·]?$/.test(t);

export function planSalary(d: Dataset, body: readonly { line: string[]; no: number }[], at: SalaryColumns, ym: YearMonth): PastePlan & { salaryOnly: SalaryOnly } {
  const changes: PastePlan['changes'] = [];
  const problems: PastePlan['problems'] = [];
  const updated = new Map<string, Person>();
  const seen = new Map<string, number>();
  const info: SalaryOnly = { unchanged: 0, kept: 0, notFound: [] };

  for (const { line, no } of body) {
    const cell = (i: number | undefined) => (i === undefined ? '' : (line[i] ?? '').trim());
    const [name, won, month] = [cell(at.name), cell(at.annual), cell(at.from)];
    if (!name && !won && !month) continue;
    const fail = (column: string, text: string, reason: string, secret?: boolean) => void problems.push({ line: no, column, text, reason, ...(secret ? { secret } : {}) });
    if (!name) {
      fail('이름', '', '이름이 비어 있어 이 줄은 넣지 않음');
      continue;
    }
    const same = d.persons.filter((p) => p.name.trim() === name);
    if (same.length === 0) {
      if (isTotalName(name)) fail('이름', name, '합계 줄이라 넣지 않음');
      else if (!info.notFound.includes(name)) info.notFound.push(name);
      continue;
    }
    if (same.length > 1) {
      fail('이름', name, `같은 이름 ${same.length}명 · 인력 상세에서 직접 고치세요`);
      continue;
    }
    if (seen.has(name)) {
      fail('이름', name, `${seen.get(name)}번째 줄과 같은 이름 · 이 줄은 넣지 않음`);
      continue;
    }
    seen.set(name, no);
    if (blank(won)) {
      info.kept++;
      continue;
    }
    const annual = readWon(won);
    if (!annual) {
      fail('연봉', won, annual === 0 ? '0원은 넣을 수 없음 (모르면 빈칸)' : '숫자(원)로 넣으세요(예: 48,000,000)', true);
      continue;
    }
    let from: YearMonth | undefined;
    if (!blank(month)) {
      const r = readDate(month);
      if (!r.ok || (r.value.length > 7 && !r.value.endsWith('-01'))) {
        fail('적용 시작 월', month, r.ok ? '연봉은 달 단위로 적용 · YYYY-MM으로 쓰세요' : MONTH_HINT);
        continue;
      }
      from = r.value.slice(0, 7);
    }
    const p = same[0]!;
    const target = targetRecord(p, ym, from);
    if (target && itemized(target)) {
      fail('연봉', won, '수당·상여 등을 항목별로 넣은 사람 · 인력 상세에서 고치세요', true);
      continue;
    }
    const now = target && annualTotal(target.components);
    if (now === annual) {
      info.unchanged++;
      continue;
    }
    // 뒤에 다른 연봉 변경이 있으면 그 달부터는 그 값이 적용됨
    const start = from ?? target?.effectiveFrom ?? ym;
    const later = sortedHistory(p.salaryHistory).filter((r) => !r.openStart && r !== target && compareYm(r.effectiveFrom, start) > 0);
    changes.push({
      person: p.name,
      column: '연봉',
      from: now === undefined ? '' : now.toLocaleString('ko-KR'),
      to: annual.toLocaleString('ko-KR'),
      secret: true,
      ...(now !== undefined && annual < now ? { down: true } : {}),
      note: [from ? `${from}부터` : '현재 연봉', ...(later.length > 0 ? [`${later.map((r) => r.effectiveFrom).join('·')} 변경은 그대로`] : [])].join(' · '),
    });
    updated.set(p.id, changeAnnual(p, annual, ym, from));
  }

  return {
    salaryOnly: info,
    missing: [],
    changes,
    held: [],
    newPeople: [],
    problems,
    kept: 0,
    ratioChoice: false,
    apply: (x) => (updated.size === 0 ? x : { ...x, persons: x.persons.map((p) => updated.get(p.id) ?? p) }),
  };
}
