/**
 * M6 최종 검증: 가상컴퍼니 34명 데이터(company.json)를 엔진에 넣고,
 * 따로 만든 예상값 엑셀(가상컴퍼니_인건비_검증데이터_v2.xlsx)과 비교한다. 자세한 기준은 README.md.
 *
 * 다른 점이 있으면 실패하며, 실패 메시지에 다른 항목 목록이 그대로 나온다.
 * 기대값을 엔진에 맞춰 고치지 않는다 (차이는 원인을 확인한 뒤 엔진 또는 예상값 쪽에서 해결).
 */
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { FINE_SCALE, rawToWonExact } from '../../src/engine/cost';
import { computeReport } from '../../src/engine/report';
import { parseBackupValue } from '../../src/io/backup';
import { buildExcelSheets, writeXlsx } from '../../src/io/excel';
import companyJson from './company.json';
import expectedXlsx from './가상컴퍼니_인건비_검증데이터_v2.xlsx?inline';
import { isLegacy, legacyCounts, newCodeKeys } from './legacyCodes';

// ── 입력 ──
const parsed = parseBackupValue(companyJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const d: Dataset = parsed.data;
const r = computeReport(d);

const wb = XLSX.read(expectedXlsx.slice(expectedXlsx.indexOf(',') + 1), { type: 'base64' });
type Row = (string | number | null)[];
const sheet = (name: string): Row[] => XLSX.utils.sheet_to_json<Row>(wb.Sheets[name]!, { header: 1, defval: null, raw: true });

const FUND = { 현금: 'cash', 현물: 'inKind' } as const;
const toFund = (s: unknown) => FUND[String(s) as keyof typeof FUND];
const personName = new Map(d.persons.map((p) => [p.id, p.name]));

/** 두 Map을 비교해 다른 점 목록 (키 정렬) */
function diffMaps<V>(expected: Map<string, V>, actual: Map<string, V>, show = (v: V | undefined) => String(v)): string[] {
  const out: string[] = [];
  for (const k of [...new Set([...expected.keys(), ...actual.keys()])].sort()) {
    const e = expected.get(k);
    const a = actual.get(k);
    if (!actual.has(k)) out.push(`앱에 없음  ${k}  (예상 ${show(e)})`);
    else if (!expected.has(k)) out.push(`예상에 없음 ${k}  (앱 ${show(a)})`);
    else if (JSON.stringify(e) !== JSON.stringify(a)) out.push(`값 다름    ${k}  예상 ${show(e)} / 앱 ${show(a)}`);
  }
  return out;
}
const won = (v: number | undefined) => (v === undefined ? '-' : v.toLocaleString('ko-KR'));

// ── 1. 예상계상표: 셀 단위 (인력 × 과제 × 연차 × 현금/현물) ──
const expectedCells = new Map<string, number>();
const expectedRaw = new Map<string, number>();
const cellSheet = sheet('예상계상표');
// 마지막 '합계' 행(=SUM)은 셀이 아니라 전체 합계
const expectedGrandTotal = cellSheet.find((row) => row[0] === '합계')?.[6];
for (const row of cellSheet.slice(1)) {
  if (!row[0] || row[0] === '합계') continue;
  const key = `${row[0]}|${row[2]}|${row[3]}|${toFund(row[4])}`;
  if (expectedCells.has(key)) throw new Error(`예상계상표 중복 키 ${key}`);
  expectedCells.set(key, row[6] as number);
  expectedRaw.set(key, row[5] as number);
}
const appCells = new Map(r.cells.map((c) => [`${c.personId}|${c.projectId}|${c.projectYear}|${c.fundType}`, c.amount]));

describe('1. 예상계상표 ↔ 엔진 셀 (1원 단위)', () => {
  it('예상계상표 데이터 행 94개 = 셀 93개 + 합계 행 1개', () => {
    expect(cellSheet.slice(1).filter((row) => row[0]).length).toBe(94);
    expect(expectedCells.size).toBe(93);
    expect(r.cells.length).toBe(93);
  });

  it('합계 행 = 엔진 전체 합계', () => {
    expect(expectedGrandTotal).toBe(r.total.total);
  });

  it('셀 93개가 모두 같은 키, 같은 금액', () => {
    expect(diffMaps(expectedCells, appCells, won)).toEqual([]);
  });

  it('반올림 전 금액(원 미만 포함)도 같음 (셀 정확값 = 1/120000원 단위 정수 × 377,580, D37)', () => {
    const appRaw = new Map(r.cells.map((c) => [`${c.personId}|${c.projectId}|${c.projectYear}|${c.fundType}`, c.raw]));
    const diffs: string[] = [];
    for (const [k, e] of expectedRaw) {
      const a = appRaw.get(k);
      // 예상값은 엑셀 수식(부동소수점)이라 0.01원 이내면 같은 값으로 본다
      if (a === undefined || Math.abs(rawToWonExact(a) - e) > 0.01) diffs.push(`${k} 예상 ${e} / 앱 ${a === undefined ? '-' : rawToWonExact(a)}`);
    }
    expect(diffs).toEqual([]);
    // 월 중 계산 방식이 없는 과제(한 달)라 모든 셀이 기존 정확값 단위 그대로
    expect(r.cells.every((c) => c.raw % FINE_SCALE === 0n)).toBe(true);
    expect(d.projects.every((p) => p.partialMonth === undefined)).toBe(true);
  });
});

// ── 2. 과제별합계: 연차별 현금·현물·합계, 한도·현금 비율 판정, 과제 전체 ──
const projectSheet = sheet('과제별합계');
const split = projectSheet.findIndex((row, i) => i > 0 && row[0] === '과제ID');
const yearRows = projectSheet.slice(1, split).filter((row) => row[0]);
const totalRows = projectSheet.slice(split + 1).filter((row) => row[0]);

describe('2. 과제별합계 ↔ 엔진', () => {
  it('과제 × 연차별 현금·현물·합계', () => {
    const exp = new Map(yearRows.map((row) => [`${row[0]}|${row[2]}`, [row[3], row[4], row[5]] as unknown[]]));
    const app = new Map(r.projects.flatMap((p) => p.byYear.map((y) => [`${p.projectId}|${y.projectYear}`, [y.total.cash, y.total.inKind, y.total.total] as unknown[]] as const)));
    expect(diffMaps<unknown[]>(exp, new Map(app))).toEqual([]);
  });

  it('연차별 한도 판정 (이내 / 초과(경고) / 미입력(info))', () => {
    const exp = new Map(yearRows.map((row) => [`${row[0]}|${row[2]}`, String(row[7])]));
    const app = new Map<string, string>();
    for (const p of r.projects)
      for (const y of p.byYear) {
        const has = (code: string) => r.issues.some((i) => i.code === code && i.projectId === p.projectId && i.projectYear === y.projectYear);
        app.set(`${p.projectId}|${y.projectYear}`, has('CAP_OVER') ? '초과(경고)' : has('CAP_NOT_SET') ? '미입력(info)' : '이내');
      }
    expect(diffMaps(exp, app)).toEqual([]);
  });

  it('과제 전체 현금·현물·합계, 현금 비율, 최소 비율 판정, 전체 합계', () => {
    const exp = new Map<string, unknown[]>();
    const app = new Map<string, unknown[]>();
    for (const row of totalRows) {
      if (row[0] === '전체') {
        exp.set('전체', [row[3], row[4], row[5]]);
        continue;
      }
      exp.set(String(row[0]), [row[3], row[4], row[5], Math.round((row[6] as number) * 1e6) / 1e6, row[7]]);
    }
    for (const p of r.projects) {
      const pj = d.projects.find((x) => x.id === p.projectId)!;
      const ratio = p.total.total === 0 ? 0 : p.total.cash / p.total.total;
      const warn = r.issues.some((i) => i.code === 'CASH_RATIO' && i.projectId === p.projectId);
      const verdict = pj.cashRatioMin === undefined ? '기준 없음' : warn ? '미달(경고)' : '충족';
      app.set(p.projectId, [p.total.cash, p.total.inKind, p.total.total, Math.round(ratio * 1e6) / 1e6, verdict]);
    }
    app.set('전체', [r.total.cash, r.total.inKind, r.total.total]);
    expect(diffMaps(exp, app, (v) => JSON.stringify(v))).toEqual([]);
  });
});

// ── 3. 예상검증결과: 코드 × 대상 × 월 (건수가 아니라 '누구의 어느 달이 어떤 코드인지') ──
const EXCLUDE_CODES = new Set(['AFTER_RESIGN', 'BEFORE_HIRE', 'ON_LEAVE', 'OUT_OF_PERIOD', 'NO_SALARY']);
const PERSON_MONTH = new Set(['RATE_OVER', 'CONCURRENT_OVER', 'PI_OVER']);
const issueSheet = sheet('예상검증결과');
const issueRows = issueSheet.slice(1, issueSheet.findIndex((row) => row[0] === '건수 요약')).filter((row) => row[0] && row[1]);

/** 예상 시트의 '월/연차' 칸 → 비교용 대상 표기 */
function expectedWhen(v: unknown): string {
  const s = String(v);
  if (/^\d+연차$/.test(s)) return `Y${parseInt(s, 10)}`;
  if (s === '전체') return 'ALL';
  return s; // YYYY-MM 또는 YYYY-MM~YYYY-MM
}
const expectedIssues = new Set(issueRows.map((row) => `${row[0]}|${row[1]}|${row[2] ?? ''}|${row[4] ?? ''}|${expectedWhen(row[5])}`));

/** 엔진 결과를 같은 표기로 펼친다 */
function appIssueKeys(): Set<string> {
  const keys = new Set<string>();
  for (const e of r.excluded) keys.add(`error|${e.reason}|${e.personId}|${e.projectId}|${e.month}`);
  for (const i of r.issues) {
    if (!isLegacy(i)) continue; // 예상값 이후 생긴 코드는 따로 고정 (아래 '새 코드 목록')
    if (EXCLUDE_CODES.has(i.code)) continue; // 계상 제외 오류는 배정 단위로 묶여 있어 excluded(배정 × 월)로 펼침
    const person = i.personId ?? '';
    if (PERSON_MONTH.has(i.code)) keys.add(`${i.level}|${i.code}|${person}||${i.month}`);
    else if (i.code === 'ZERO_RATE') {
      const a = d.assignments.find((x) => x.id === i.assignmentId);
      keys.add(`${i.level}|${i.code}|${person}|${i.projectId ?? ''}|${a ? `${a.start}~${a.end}` : i.month}`);
    } else if (i.code === 'SALARY_STALE') keys.add(`${i.level}|${i.code}|${person}||${i.month}~${i.monthEnd}`);
    else if (i.code === 'CAP_OVER' || i.code === 'CAP_NOT_SET') keys.add(`${i.level}|${i.code}||${i.projectId}|${i.projectYear === undefined ? 'ALL' : `Y${i.projectYear}`}`);
    else if (i.code === 'CASH_RATIO') keys.add(`${i.level}|${i.code}||${i.projectId}|ALL`);
    else keys.add(`${i.level}|${i.code}|${person}|${i.projectId ?? ''}|${i.month ?? ''}`);
  }
  return keys;
}

const setDiff = (expected: Set<string>, actual: Set<string>) => [
  ...[...expected].filter((k) => !actual.has(k)).map((k) => `앱에 없음  ${k}`),
  ...[...actual].filter((k) => !expected.has(k)).map((k) => `예상에 없음 ${k}`),
];

describe('3. 예상검증결과 ↔ 엔진 검증 결과 (코드 · 대상 · 월)', () => {
  it('모든 (수준, 코드, 인력, 과제, 월/기간) 이 같음', () => {
    expect(setDiff(expectedIssues, appIssueKeys()).sort()).toEqual([]);
  });

  it('계상 제외 오류는 배정마다 엔진 오류도 있음 (excluded와 issues가 서로 맞음)', () => {
    const missing = r.excluded.filter((e) => !r.issues.some((i) => i.code === e.reason && i.personId === e.personId && i.projectId === e.projectId));
    expect(missing).toEqual([]);
  });

  it('새 코드 목록 (예상값 이후 추가, 비교에서 빼고 따로 고정): 공고일 미입력 5건(과제) + 육아휴직 간접비 안내 1건(E17)', () => {
    expect(newCodeKeys(r.issues)).toEqual([
      ...d.projects.map((p) => `info|ANNOUNCE_DATE_MISSING||${p.id}|`), // A1: 공고일이 없는 과제
      'info|PARENTAL_LEAVE_INDIRECT|E17||', // A2: 육아휴직(2027-02~07)과 겹치는 배정. 병가(E33)는 배정이 없어 안내 없음
    ]);
    expect(d.projects.every((p) => p.announceDate === undefined)).toBe(true);
    // 새 코드는 모두 참고(info): 오류·경고 건수와 isComplete에 영향 없음
    expect(r.issues.filter((i) => !isLegacy(i)).every((i) => i.level === 'info')).toBe(true);
  });

  it('미완성: isComplete false', () => {
    const last = issueSheet.find((row) => row[1] === '기대 isComplete');
    expect(String(last?.[2])).toMatch(/^false/);
    expect(r.isComplete).toBe(false);
  });
});

// ── 4. 계상에서 빠진 달 (사람 · 과제 · 월 · 사유) ──
describe('4. 계상 제외 달 ↔ 예상값', () => {
  it('사람 · 과제 · 월 · 사유가 같음', () => {
    const exp = new Set(issueRows.filter((row) => EXCLUDE_CODES.has(String(row[1]))).map((row) => `${row[2]}|${row[4]}|${row[5]}|${row[1]}`));
    const app = new Set(r.excluded.map((e) => `${e.personId}|${e.projectId}|${e.month}|${e.reason}`));
    expect(setDiff(exp, app).sort()).toEqual([]);
    expect(app.size).toBe(r.excluded.length); // 같은 사람·과제·월이 두 번 빠진 경우 없음
  });
});

// ── 5. 앱이 만든 엑셀(인원별 시트) ↔ 예상값 ──
describe('5. 앱 엑셀 인원별 시트 ↔ 예상계상표', () => {
  const ex = buildExcelSheets(d, r, new Date(2026, 11, 21, 12, 0));
  const app = XLSX.read(new Uint8Array(writeXlsx(XLSX, ex)), { type: 'array' });
  const s = ex.sheets.find((x) => x.name === '인원별')!;
  const rows = XLSX.utils.sheet_to_json<Row>(app.Sheets['인원별']!, { header: 1, defval: null, raw: true });
  const header = rows[s.headerRow] as string[];
  const col = (name: string) => header.indexOf(name);
  const body = rows.slice(s.headerRow + 1);
  const projectByCode = new Map(d.projects.map((p) => [p.code, p.id]));
  const personByName = new Map(d.persons.map((p) => [p.name, p.id]));

  it('이름이 겹치지 않아 이름으로 인력을 찾을 수 있음', () => {
    expect(personByName.size).toBe(d.persons.length);
  });

  it('인원 합계(현금·현물·합계) = 예상계상표를 인력별로 더한 값', () => {
    const exp = new Map<string, number[]>();
    for (const [key, amount] of expectedCells) {
      const [pid, , , fund] = key.split('|');
      const v = exp.get(pid!) ?? [0, 0, 0];
      v[fund === 'cash' ? 0 : 1]! += amount;
      v[2]! += amount;
      exp.set(pid!, v);
    }
    const got = new Map(
      body.filter((x) => x[col('구분')] === '인원 합계').map((x) => [personByName.get(String(x[col('이름')]))!, [x[col('현금')], x[col('현물')], x[col('합계')]] as number[]]),
    );
    expect(diffMaps(exp, got, (v) => (v ? v.map((n) => won(n)).join(' / ') : '-'))).toEqual([]);
    const all = body.find((x) => x[col('구분')] === '전체 합계')!;
    expect(all[col('합계')]).toBe([...expectedCells.values()].reduce((a, b) => a + b, 0));
  });

  it('인원 × 과제 × 연차 행의 현금·현물 = 예상계상표 셀', () => {
    const got = new Map<string, number>();
    for (const x of body.filter((y) => y[col('구분')] === '연차')) {
      const pid = personByName.get(String(x[col('이름')]))!;
      const prj = projectByCode.get(String(x[col('과제번호')]))!;
      for (const fund of ['cash', 'inKind'] as const) {
        const v = x[col(fund === 'cash' ? '현금' : '현물')] as number;
        if (v !== 0) got.set(`${pid}|${prj}|${x[col('연차')]}|${fund}`, v);
      }
    }
    // 예상계상표의 0원 셀은 엑셀 행에서 구분되지 않으므로 0이 아닌 셀만 비교
    const exp = new Map([...expectedCells].filter(([, v]) => v !== 0));
    expect(diffMaps(exp, got, won)).toEqual([]);
    expect(personName.size).toBe(34);
  });
});

describe('6. 비참여 인원 이름 변경 (E28: 공개 전 실존 인물과 같은 이름을 바꿈, 2026-12-22)', () => {
  const e28 = d.persons.find((p) => p.id === 'E28')!;
  it('E28 = 유도경 (경영지원팀장), 예상값 엑셀 인력 시트와 같은 이름', () => {
    expect([e28.name, e28.position]).toEqual(['유도경', '경영지원팀장']);
    expect(sheet('인력').some((row) => row[0] === 'E28' && row[1] === '유도경')).toBe(true);
  });
  it('비참여라 금액·검증·계상 제외 어디에도 나오지 않음 (이름을 바꿔도 결과 불변)', () => {
    expect(d.assignments.filter((a) => a.personId === 'E28')).toEqual([]);
    expect(d.externalParticipations.filter((x) => x.personId === 'E28')).toEqual([]);
    expect(r.cells.filter((c) => c.personId === 'E28')).toEqual([]);
    expect(r.issues.filter((i) => i.personId === 'E28')).toEqual([]);
    expect(r.excluded.filter((x) => x.personId === 'E28')).toEqual([]);
  });
  it('전체 결과 숫자는 이름 변경 전과 같음', () => {
    const c = legacyCounts(r.issues);
    expect([r.total.cash, r.total.inKind, r.total.total, r.cells.length, c.errorCount, c.warningCount, c.infoCount]).toEqual([
      212_381_000, 2_027_310_000, 2_239_691_000, 93, 15, 19, 4,
    ]);
  });
});

describe('v4 → v5 변환 (D35)', () => {
  it('기존 인력에 직접 현금을 지정한 배정(A028 한소율)은 현금-중앙행정기관 인정 + 재원 확인 필요 안내', () => {
    expect(parsed.ok && parsed.migratedFrom).toBe(4);
    expect(d.assignments.find((a) => a.id === 'A028')!.fundSource).toBe('cashMinistry');
    const notes = (parsed.ok && parsed.notes) || [];
    expect(notes.filter((n) => n.startsWith('재원 확인 필요'))).toEqual([expect.stringContaining('한소율')]);
    // 현금은 이 1건뿐, 신규 인력(미지정)은 현금-신규채용
    expect(d.assignments.filter((a) => a.fundSource === 'cashMinistry')).toHaveLength(1);
  });
});
