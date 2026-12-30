/**
 * 엑셀 가져오기: 실제 양식 파일(public/templates/import-template.xlsx)에 가상 데이터를 채워 읽는다.
 */
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import type { Assignment } from '../../src/domain/types';
import { openSalaryRecord } from '../../src/engine/estimate';
import { computeReport } from '../../src/engine/report';
import { setYearRate } from '../../src/engine/yearRates';
import { IMPORT_TEMPLATE, importExcel, type ImportError } from '../../src/io/excelImport';
import { fromV3 } from './v3Rows';
import templateB64 from '../../public/templates/import-template.xlsx?inline';

const templateBytes = () => Uint8Array.from(atob(templateB64.slice(templateB64.indexOf(',') + 1)), (c) => c.charCodeAt(0));
type Rows = Partial<Record<string, unknown[][]>>;

/** 양식을 열어 시트마다 3행부터 행을 붙이고, 파일 바이트로 다시 쓴다 (행은 v3 열 순서) */
function fill(rows: Rows, edit?: (wb: XLSX.WorkBook) => void): Uint8Array {
  const wb = XLSX.read(templateBytes(), { type: 'array', cellNF: true });
  for (const [name, data] of Object.entries(rows)) XLSX.utils.sheet_add_aoa(wb.Sheets[name]!, fromV3(name, data!), { origin: -1, cellDates: false });
  edit?.(wb);
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}
const run = (rows: Rows, edit?: (wb: XLSX.WorkBook) => void) => importExcel(XLSX, fill(rows, edit));
const errorsOf = (rows: Rows, edit?: (wb: XLSX.WorkBook) => void): ImportError[] => {
  const r = run(rows, edit);
  if (r.ok) throw new Error('오류가 나야 함');
  return r.errors;
};

/** 정상 가상 데이터 */
const base = (): Rows => ({
  인력: [
    ['가상하나', '책임연구원', '2019-03', null],
    ['가상두리', '연구원', '2026-05-15', '2027-06'],
    ['가상세찌', '주임연구원', '2021-01-04', null],
  ],
  급여: [
    ['가상하나', '2026-01', 60_000_000, 2_400_000, 6_000_000, 7_182_000, 5_700_000, 'Y', 'Y', 'Y', 'Y'],
    ['가상하나', '2027-04', '63,000,000', null, null, null, null, null, 'N', null, null],
    ['가상두리', '2026-05', 38_000_000, 0, 0, 3_990_000, 3_166_666, 'Y', 'Y', 'Y', 'Y'],
  ],
  과제: [
    ['RS-0000-00000101', '가상 과제 가', 'R&D', 'Y', 1, '2026-04', '2026-12', 80_000_000, '120,000,000', '가상 전담기관', 10, null],
    ['RS-0000-00000101', null, null, null, 2, '2027-01', '2027-12', null, 0, null, null, null],
    ['RS-0000-00000102', '가상 바우처', '바우처', 'N', 1, '2026-07', '2027-06', null, null, null, null, 120_000_000],
  ],
  배정: [
    ['가상하나', 'RS-0000-00000101', 33.33, '2026-04', '2027-12', '책임', '현물'],
    ['가상하나', 'RS-0000-00000102', '20.5', '2026-07', '2027-03', null, '현금-중앙행정기관 인정'],
    ['가상두리', 'RS-0000-00000101', 70, '2026-05', '2027-06', '참여', '현금-신규채용'],
    ['가상세찌', 'RS-0000-00000101', 50, '2026-04', '2027-12', null, '현물'],
  ],
  휴직: [['가상하나', '2027-02', '2027-03', '육아휴직']],
  외부참여: [['가상세찌', '가상 외부 과제', '가상대학교', '참여', '2026-06', '2026-11', 10]],
});

describe('양식 파일', () => {
  it('안내 + 시트 7개(회사 추가), 머리글·메모·예시가 양식 정의와 같음', () => {
    const wb = XLSX.read(templateBytes(), { type: 'array' });
    expect(wb.SheetNames).toEqual(['안내', ...IMPORT_TEMPLATE.sheets.map((s) => s.name)]);
    for (const s of IMPORT_TEMPLATE.sheets) {
      const ws = wb.Sheets[s.name]!;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
      expect(rows[0]).toEqual(s.columns.map((c) => (c.required || c.requiredOnFirst ? `${c.header}*` : c.header)));
      expect(rows[1]).toEqual(s.example);
      s.columns.forEach((c, i) => expect(ws[XLSX.utils.encode_cell({ r: 0, c: i })]!.c![0]!.t).toBe(c.note));
    }
  });

  it('빈 양식(예시만)은 인력이 없다는 오류', () => {
    expect(importExcel(XLSX, templateBytes())).toEqual({ ok: false, errors: [{ sheet: '인력', reason: '입력된 인력이 없음 (3행부터 입력)' }] });
  });
});

describe("인력 시트의 '연구 인력' 열 (D102)", () => {
  const cell = (at: string, v: string) => (wb: XLSX.WorkBook) => {
    wb.Sheets['인력']![at] = { t: 's', v };
  };
  it('X만 끔, O·빈칸은 켬. 다른 글자는 오류', () => {
    const r = run(base(), (wb) => ['F3', 'F4'].forEach((at, i) => cell(at, i === 0 ? 'X' : 'O')(wb)));
    expect(r.ok && r.dataset.persons.map((p) => p.researcher)).toEqual([false, undefined, undefined]);
    expect(errorsOf(base(), cell('F3', '아마도'))).toMatchObject([{ sheet: '인력', row: 3, col: '연구 인력' }]);
  });
  it('열이 없는 이전 양식도 전원 켬으로 읽음', () => {
    const r = run(base(), (wb) => {
      for (const at of ['F1', 'F2']) delete wb.Sheets['인력']![at];
    });
    expect(r.ok && r.dataset.persons.map((p) => p.researcher)).toEqual([undefined, undefined, undefined]);
  });
});

describe('정상 가져오기', () => {
  const r = run(base());
  if (!r.ok) throw new Error(JSON.stringify(r.errors, null, 1));
  const d = r.dataset;
  const p = (name: string) => d.persons.find((x) => x.name === name)!;

  it('미리보기 건수', () => {
    expect(r.preview).toEqual({ persons: 3, projects: 2, assignments: 4, leaves: 1, externals: 1, salaryRecords: 3, noSalaryPersons: 1, noInsurancePersons: 1 });
  });

  it('인력: 월만 쓴 입사일 = 1일, 퇴사일 = 말일 (고용 구분은 받지 않음, 재원은 배정마다)', () => {
    expect(p('가상하나')).toMatchObject({ hireDate: '2019-03-01', position: '책임연구원' });
    expect(p('가상두리')).toMatchObject({ hireDate: '2026-05-15', resignDate: '2027-06-30' });
    expect(d.persons.some((x) => 'hireType' in x)).toBe(false);
  });

  it('급여: 쉼표 금액, 빈 4대보험·퇴직충당금은 추정하지 않고 0 (D51), 포함 기본 Y', () => {
    const [h1, h2] = p('가상하나').salaryHistory;
    expect(h1).toEqual({
      effectiveFrom: '2026-01',
      components: { baseSalary: 60_000_000, allowances: 2_400_000, bonus: 6_000_000, insuranceEmployer: 7_182_000, severanceReserve: 5_700_000, include: { allowances: true, bonus: true, insuranceEmployer: true, severanceReserve: true } },
    });
    expect(h2).toEqual({
      effectiveFrom: '2027-04',
      components: {
        baseSalary: 63_000_000,
        allowances: 0,
        bonus: 0,
        insuranceEmployer: 0,
        severanceReserve: 0,
        include: { allowances: true, bonus: false, insuranceEmployer: true, severanceReserve: true },
      },
    });
    expect(p('가상세찌').salaryHistory).toEqual([]);
  });

  it('과제: 과제번호로 연차를 묶고, 비운 과제 칸은 첫 행 값', () => {
    const a = d.projects.find((x) => x.code === 'RS-0000-00000101')!;
    expect(a).toMatchObject({
      name: '가상 과제 가',
      projectType: 'rnd',
      countsTowardLimit: true,
      agency: '가상 전담기관',
      cashRatioMin: 10,
      periods: [
        { year: 1, start: '2026-04', end: '2026-12' },
        { year: 2, start: '2027-01', end: '2027-12' },
      ],
      laborCostAgreedByYear: { 1: { cash: 80_000_000, inKind: 120_000_000 }, 2: { inKind: 0 } }, // 비운 재원은 값 없음, 0은 0원
    });
    expect(a.laborCostCapByYear).toBeUndefined();
    expect(d.projects[1]!.laborCostAgreedByYear).toBeUndefined();
    expect(d.projects[1]).toMatchObject({ projectType: 'voucher', countsTowardLimit: false, laborCostCap: 120_000_000, agency: '' });
  });

  it('배정: 기간·재원 필수, 역할 기본 참여, 소수 참여율', () => {
    const [a1, a2, a3, a4] = d.assignments;
    expect(a1).toMatchObject({ rate: 33.33, start: '2026-04', end: '2027-12', role: 'PI', fundSource: 'inKind' });
    expect(a2).toMatchObject({ rate: 20.5, start: '2026-07', end: '2027-03', role: 'member', fundSource: 'cashMinistry' });
    expect(a3).toMatchObject({ fundSource: 'cashNewHire' });
    expect(a4).toMatchObject({ start: '2026-04', end: '2027-12', fundSource: 'inKind' });
  });

  it('배정의 기간·재원을 비우면 오류 (과제 기간으로 짐작하지 않음)', () => {
    const rows = base();
    rows['배정']![3]![3] = null;
    rows['배정']![3]![4] = null;
    rows['배정']![3]![6] = null;
    expect(errorsOf(rows)).toEqual([
      { sheet: '배정', row: 6, col: '재원', reason: '필수 칸이 비어 있음' },
      { sheet: '배정', row: 6, col: '시작월', reason: '참여율·기간을 직접 정하는 행에는 시작월과 종료월이 모두 필요함' },
      { sheet: '배정', row: 6, col: '종료월', reason: '참여율·기간을 직접 정하는 행에는 시작월과 종료월이 모두 필요함' },
    ]);
  });

  it('휴직·외부 참여, 엔진 계산 (추정 알림 없음)', () => {
    expect(p('가상하나').leaves).toEqual([{ start: '2027-02', end: '2027-03', type: '육아휴직' }]);
    expect(d.externalParticipations).toEqual([
      { id: 'x1', personId: p('가상세찌').id, title: '가상 외부 과제', organization: '가상대학교', role: 'member', start: '2026-06', end: '2026-11', rate: 10 },
    ]);
    const rep = computeReport(d);
    expect(rep.total.total).toBeGreaterThan(0);
    expect(rep.issues.some((i) => i.code === 'ESTIMATED_INPUT')).toBe(false);
    // 급여 없는 인원: 금액 0, 참여율 점검은 동작 (50% + 외부 10%)
    expect(rep.persons.find((x) => x.personId === p('가상세찌').id)).toBeUndefined();
    expect(Math.max(...rep.personMonths.filter((m) => m.personId === p('가상세찌').id).map((m) => m.totalBp))).toBe(6000);
  });

  it('급여 시트를 통째로 비워도 불러옴 (모두 참여율 점검 전용)', () => {
    const rows = base();
    delete rows['급여'];
    const r2 = run(rows);
    expect(r2.ok && r2.preview.noSalaryPersons).toBe(3);
  });

  it('엑셀이 날짜로 바꾼 칸과 백분율 서식 칸도 인식', () => {
    const r2 = run(base(), (wb) => {
      const ws = wb.Sheets['인력']!;
      ws['C3'] = { t: 'n', v: 43526, z: 'yyyy-mm-dd' }; // 2019-03-02
      const pj = wb.Sheets['과제']!;
      pj['F3'] = { t: 'n', v: 46113, z: 'mmm-yy' }; // 2026-04-01 → 2026-04
      const as = wb.Sheets['배정']!;
      as['J3'] = { t: 'n', v: 0.3333, z: '0.00%' };
    });
    if (!r2.ok) throw new Error(JSON.stringify(r2.errors));
    expect(r2.dataset.persons[0]!.hireDate).toBe('2019-03-02');
    expect(r2.dataset.projects[0]!.periods[0]!.start).toBe('2026-04');
    expect(r2.dataset.assignments[0]!.rate).toBe(33.33);
  });

  it('예시 행(2행)을 지우고 2행부터 입력해도 됨', () => {
    const r2 = run({}, (wb) => {
      for (const s of IMPORT_TEMPLATE.sheets) {
        const header = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[s.name]!, { header: 1 })[0]!;
        wb.Sheets[s.name] = XLSX.utils.aoa_to_sheet([header, ...fromV3(s.name, base()[s.name] ?? [])]);
      }
    });
    expect(r2.ok && r2.preview.persons).toBe(3);
  });
});

describe('오류: 기존 데이터를 만들지 않고 시트·행·열·사유', () => {
  it('빈 필수 칸', () => {
    const rows = base();
    rows['배정']![0]![1] = null;
    rows['급여']![2]![2] = null;
    expect(errorsOf(rows)).toEqual([
      { sheet: '급여', row: 5, col: '기본급', reason: '필수 칸이 비어 있음' },
      { sheet: '배정', row: 3, col: '과제번호', reason: '필수 칸이 비어 있음' },
    ]);
  });

  it('잘못된 날짜', () => {
    const rows = base();
    rows['인력']![0]![2] = '2026-02-30';
    rows['배정']![1]![3] = '2026-13';
    rows['휴직']![0]![2] = '내년 3월';
    expect(errorsOf(rows)).toEqual([
      { sheet: '인력', row: 3, col: '입사일', reason: "없는 날짜 ('2026-02-30')" },
      { sheet: '배정', row: 4, col: '시작월', reason: "없는 달 ('2026-13')" },
      { sheet: '휴직', row: 3, col: '종료월', reason: "연월 형식이 아님 ('내년 3월', YYYY-MM으로 입력)" },
    ]);
  });

  it('없는 과제번호, 없는 이름', () => {
    const rows = base();
    rows['배정']![2]![1] = 'RS-0000-99999999';
    rows['급여']![2]![0] = '없는사람';
    expect(errorsOf(rows)).toEqual([
      { sheet: '급여', row: 5, col: '이름', reason: "인력 시트에 없는 이름 ('없는사람')" },
      { sheet: '배정', row: 5, col: '과제번호', reason: "과제 시트에 없는 과제번호 ('RS-0000-99999999')" },
    ]);
  });

  it('중복 이름', () => {
    const rows = base();
    rows['인력']!.push(['가상하나', '연구원', '2024-01', null]);
    expect(errorsOf(rows)).toEqual([{ sheet: '인력', row: 6, col: '이름', reason: '같은 이름이 둘 이상 (3행과 6행) · 이름으로 다른 시트와 연결하므로 구분해 주세요' }]);
  });

  it('참여율 범위 밖·소수 셋째 자리', () => {
    const rows = base();
    rows['배정']![0]![2] = 101;
    rows['배정']![1]![2] = -5;
    rows['배정']![2]![2] = 33.333;
    rows['외부참여']![0]![6] = '삼십';
    expect(errorsOf(rows)).toEqual([
      { sheet: '배정', row: 3, col: '참여율', reason: '0~100 범위 밖 (101)' },
      { sheet: '배정', row: 4, col: '참여율', reason: '0~100 범위 밖 (-5)' },
      { sheet: '배정', row: 5, col: '참여율', reason: "소수 둘째 자리까지만 입력 ('33.333')" },
      { sheet: '외부참여', row: 3, col: '참여율', reason: "숫자가 아님 ('삼십')" },
    ]);
  });

  it('그 밖: 같은 과제의 다른 과제명, 겹치는 연차, 같은 급여 시작월, 역순 기간, 잘못된 선택값', () => {
    const rows = base();
    rows['과제']![1]![1] = '다른 이름';
    rows['과제']!.push(['RS-0000-00000101', null, null, null, 3, '2027-12', '2028-03', null, null, null, null, null]);
    rows['급여']!.push(['가상두리', '2026-05', 1, null, null, null, null, null, null, null, null]);
    rows['배정']![2]![3] = '2027-08';
    rows['배정']![1]![6] = '현금';
    expect(errorsOf(rows)).toEqual([
      { sheet: '급여', row: 6, col: '적용 시작월', reason: '같은 사람의 같은 적용 시작월이 둘 이상 (5행과 6행)' },
      { sheet: '과제', row: 4, col: '과제명', reason: '같은 과제번호의 첫 행(3행)과 값이 다름' },
      { sheet: '과제', row: 6, col: '시작월', reason: '2차년도 기간(~2027-12)과 겹침' },
      { sheet: '배정', row: 4, col: '재원', reason: "현물 / 현금-신규채용 / 현금-전문연구사업자 / 현금-중앙행정기관 인정 중 하나 ('현금')" },
      { sheet: '배정', row: 5, col: '종료월', reason: '종료월(2027-06)이 시작월(2027-08)보다 앞섬' },
    ]);
  });

  it('머리글을 바꾸거나 시트를 지운 경우', () => {
    expect(
      errorsOf(base(), (wb) => {
        wb.Sheets['배정']!['J1'] = { t: 's', v: '비율' };
        delete wb.Sheets['과제'];
        wb.SheetNames = wb.SheetNames.filter((n) => n !== '과제');
      }),
    ).toEqual([
      { sheet: '과제', reason: '시트가 없음 (양식의 시트 이름을 바꾸지 마세요)' },
      { sheet: '배정', row: 1, col: '참여율', reason: '머리글에 이 열이 없음 (양식의 머리글을 바꾸지 마세요)' },
    ]);
  });

  it('엑셀이 아닌 파일', () => {
    expect(importExcel(XLSX, new TextEncoder().encode('{"version":4}'))).toMatchObject({ ok: false });
    const r = importExcel(XLSX, new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]));
    expect(r).toEqual({ ok: false, errors: [{ sheet: '(파일)', reason: '엑셀 파일(.xlsx)로 읽을 수 없음. 파일이 손상되었거나 다른 형식' }] });
  });
});

describe('인력(연봉) · 연차별 참여율 (D57·D61)', () => {
  const code = 'RS-0000-00000301';
  /** 새 양식의 열 순서 그대로 */
  const next = (people: unknown[][], assigns: unknown[][], salaryRows: unknown[][] = []) =>
    importExcel(
      XLSX,
      fill({ 급여: salaryRows, 과제: [2025, 2026, 2027].map((y, i) => [code, '가상 과제', null, null, i + 1, y === 2025 ? '2025-04' : `${y}-01`, `${y}-12`]) }, (wb) => {
        XLSX.utils.sheet_add_aoa(wb.Sheets['인력']!, people, { origin: -1 });
        XLSX.utils.sheet_add_aoa(wb.Sheets['배정']!, assigns, { origin: -1 });
      }),
    );
  const ok = (r: ReturnType<typeof next>) => {
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    return r;
  };
  const bad = (r: ReturnType<typeof next>) => (r.ok ? [] : r.errors);

  it("이름만 필수. 연봉 48,000,000 · 3차 51% → 2027년 24,480,000. 빈칸 = 미참여, '미정'·'?' = 미정, 0 = 불참", () => {
    const r = ok(next([['가상A', null, null, '48,000,000', null], ['가상B']], [['가상A', code, '미정', '?', 51, null, null, '책임', '현물'], ['가상B', code, 0, 30, null, null, null, null, '현금-신규채용']]));
    expect(r.dataset.persons[0]).not.toHaveProperty('hireDate');
    expect(r.dataset.persons[0]!.salaryHistory).toEqual([openSalaryRecord(48_000_000)]);
    expect(r.preview).toMatchObject({ persons: 2, assignments: 5, noSalaryPersons: 1, noInsurancePersons: 0 });
    expect(r.dataset.assignments.map((a) => [a.id, a.personId, a.autoYear, a.start, a.end, a.rate, a.role, a.fundSource])).toEqual([
      ['a1', 'p1', 1, '2025-04', '2025-12', null, 'PI', 'inKind'],
      ['a2', 'p1', 2, '2026-01', '2026-12', null, 'PI', 'inKind'],
      ['a3', 'p1', 3, '2027-01', '2027-12', 51, 'PI', 'inKind'],
      ['a4', 'p2', 1, '2025-04', '2025-12', 0, 'member', 'cashNewHire'],
      ['a5', 'p2', 2, '2026-01', '2026-12', 30, 'member', 'cashNewHire'],
    ]);
    const rep = computeReport(r.dataset);
    expect(rep.persons.find((p) => p.personId === 'p1')!.total.total).toBe(24_480_000);
    expect(rep.undecided.filter((u) => u.personId === 'p1').length).toBe(21);
  });

  it('참여 기간은 입사일·퇴사일에 맞춤, 참여율이 모두 빈 행은 오류', () => {
    const people = [['가상A', null, '2026-03-16', null, '2027-06']];
    const r = ok(next(people, [['가상A', code, null, '미정', '미정', null, null, null, '현물']]));
    expect(r.dataset.assignments.map((a) => [a.autoYear, a.start, a.end, a.rate])).toEqual([[2, '2026-03-16', '2026-12', null], [3, '2027-01', '2027-06', null]]);
    expect(bad(next(people, [['가상A', code, null, null, null, null, null, null, '현물']]))).toEqual([
      { sheet: '배정', row: 3, col: '1차 참여율', reason: "참여율이 모두 비어 있음 · 참여하는 연차에 숫자를, 모르면 '미정'을 입력 (빈칸 = 그 연차 미참여)" },
    ]);
  });

  it('같은 값이면 인원·참여율 표의 칸과 완전히 같은 배정 (자르기·미정·불참·재직 기간 밖 포함)', () => {
    const r = ok(next([['가상A', null, '2026-03-16', null, '2026-11-20']], [['가상A', code, 10, '미정', 0, null, null, '참여', '현물']]));
    const d = r.dataset;
    let n = 0;
    let own: Assignment[] = [];
    for (const [year, rate] of [[1, 10], [2, null], [3, 0]] as const)
      own = setYearRate({ ...d, assignments: own }, { personId: d.persons[0]!.id, projectId: d.projects[0]!.id, year, rate, newId: () => `a${++n}` })!;
    expect(d.assignments).toEqual(own);
  });

  it('연차 중간 변경은 참여율·시작월·종료월로 여러 행, 참여율 빈칸 = 미정', () => {
    const row = (rate: number | null, start: string, end: string) => ['가상A', code, null, null, null, null, null, null, '현물', rate, start, end];
    const r = ok(next([['가상A']], [row(30, '2026-01', '2026-06'), row(null, '2026-07', '2026-12')]));
    expect(r.dataset.assignments.map((a) => [a.start, a.end, a.rate, a.autoYear])).toEqual([['2026-01', '2026-06', 30, undefined], ['2026-07', '2026-12', null, undefined]]);
  });

  it("재원 '현금': 신고한 회사(지금 설정 또는 파일의 회사 시트)면 현금-전문연구사업자, 신고 안 했으면 전처럼 오류 (D79)", () => {
    const rows: Rows = { 인력: [['가상A']], 과제: [[code, '가상 과제', 'R&D', 'Y', 1, '2026-01', '2026-12']], 배정: [['가상A', code, 10, '2026-01', '2026-12', null, '현금']] };
    const at = (specialistRegistered: boolean, extra: Rows = {}) => importExcel(XLSX, fill({ ...rows, ...extra }), { size: 'sme', specialistRegistered });
    expect(ok(at(true)).dataset.assignments.map((a) => a.fundSource)).toEqual(['cashSpecialist']);
    const error = [{ sheet: '배정', row: 3, col: '재원', reason: "현물 / 현금-신규채용 / 현금-전문연구사업자 / 현금-중앙행정기관 인정 중 하나 ('현금')" }];
    expect(bad(at(false))).toEqual(error);
    expect(bad(run(rows))).toEqual(error);
    // 파일의 회사 시트가 있으면 그 설정이 저장되므로 그 값으로 판단
    expect(ok(at(false, { 회사: [['가상 회사', '중소기업', 'Y']] })).dataset.assignments[0]!.fundSource).toBe('cashSpecialist');
    expect(bad(at(true, { 회사: [['가상 회사', '중소기업', 'N']] }))).toEqual(error);
  });

  it('오류: 같은 사람·과제의 행마다 재원이 다름 (D78). 과제나 사람이 다르면 괜찮음', () => {
    const row = (name: string, fund: string, start: string, end: string) => [name, code, null, null, null, null, null, null, fund, 10, start, end];
    const r = next([['가상A'], ['가상B']], [row('가상A', '현물', '2026-01', '2026-06'), row('가상B', '현금-중앙행정기관 인정', '2026-01', '2026-06'), row('가상A', '현금-중앙행정기관 인정', '2026-07', '2026-12')]);
    expect(bad(r)).toEqual([{ sheet: '배정', row: 5, col: '재원', reason: '같은 사람·과제의 3행과 재원이 다름 · 같은 과제는 모든 기간에서 재원이 하나여야 함' }]);
  });

  it('오류: 두 방식을 섞음, 같은 사람·과제가 두 행, 과제에 없는 연차', () => {
    const fund = '현물';
    const people = [['가상A'], ['가상B']];
    const r = next(people, [
      ['가상A', code, 50, null, null, null, null, null, fund, 30, '2026-01', '2026-06'],
      ['가상B', code, 50, null, null, null, null, null, fund],
      ['가상B', code, null, 20, null, null, null, null, fund],
      ['가상B', code, null, null, null, null, null, null, fund, 10, '2026-01', '2026-02'],
      ['가상A', code, null, null, null, 40, null, null, fund],
    ]);
    expect(bad(r).map((e) => [e.row, e.col, e.reason])).toEqual([
      [3, '참여율', '연차별 참여율과 참여율·시작월·종료월은 한 행에 함께 쓸 수 없음 (한쪽만 입력)'],
      [5, '이름', '같은 사람·과제의 행이 이미 있음 (4행) · 연차별 참여율은 사람·과제마다 한 행'],
      [6, '이름', '같은 사람·과제의 행이 이미 있음 (4행) · 연차별 참여율은 사람·과제마다 한 행'],
      [7, '4차 참여율', `과제에 없는 연차 (${code}: 1차·2차·3차)`],
    ]);
  });

  it('오류: 연봉을 인력과 급여 시트에 모두 넣음', () => {
    const r = next([['가상A', null, null, 48_000_000]], [], [['가상A', '2026-01', 50_000_000]]);
    expect(bad(r)).toEqual([{ sheet: '급여', row: 3, col: '이름', reason: '인력 시트(3행)에도 연봉이 있음 · 한쪽에만 입력 (인상·수당·상여가 있으면 급여 시트)' }]);
  });

  it("'6차 참여율' 열을 더하면 읽고, 알 수 없는 참여율 열은 오류", () => {
    const six = (header: string) =>
      run({ 인력: [['가상A']], 과제: [[code, '가상 과제', null, null, 6, '2031-01', '2031-12']] }, (wb) => {
        wb.Sheets['배정'] = XLSX.utils.aoa_to_sheet([
          ['이름*', '과제번호*', '재원*', '참여율', '시작월', '종료월', header],
          ['가상A', code, '현물', null, null, null, 25],
        ]);
      });
    const r = ok(six('6차 참여율'));
    expect(r.dataset.assignments.map((a) => [a.autoYear, a.rate, a.start])).toEqual([[6, 25, '2031-01']]);
    expect(bad(six('육차 참여율'))[0]).toEqual({ sheet: '배정', row: 1, col: '육차참여율', reason: "읽을 수 없는 참여율 열 ('1차 참여율'처럼 쓰세요)" });
  });
});

describe('휴직: 출산전후휴가 월지급액 (D36)', () => {
  it('출산전후휴가 + 월지급액 → 계상 가능한 휴가로 불러옴', () => {
    const rows = base();
    rows['휴직'] = [['가상하나', '2026-05', '2026-07', '출산전후휴가', '1,500,000']];
    const r = run(rows);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.dataset.persons[0]!.leaves).toEqual([{ start: '2026-05', end: '2026-07', type: '출산전후휴가', monthlyPay: 1_500_000 }]);
  });
  it('월지급액을 비운 출산전후휴가도 불러옴 (계산 결과에서 오류)', () => {
    const rows = base();
    rows['휴직'] = [['가상하나', '2026-05', '2026-07', '출산전후휴가', null]];
    const r = run(rows);
    expect(r.ok && r.dataset.persons[0]!.leaves).toEqual([{ start: '2026-05', end: '2026-07', type: '출산전후휴가' }]);
  });
  it('다른 유형에 월지급액을 쓰면 오류', () => {
    const rows = base();
    rows['휴직'] = [['가상하나', '2026-05', '2026-07', '병가', 100]];
    expect(errorsOf(rows)).toEqual([{ sheet: '휴직', row: 3, col: '월지급액', reason: '월지급액은 출산전후휴가에만 입력 (유형: 병가)' }]);
  });
});

describe('기간: 일 단위(YYYY-MM-DD)와 월 중 계산 방식 (D37)', () => {
  it('과제·배정 기간에 날짜 텍스트, 엑셀 날짜 칸(1일이 아니면 날짜, 1일이면 월), 월중계산', () => {
    const rows = base();
    rows['과제']![0] = ['RS-0000-00000101', '가상 과제 가', 'R&D', 'Y', 1, '2026-04-16', '2026-12', 80_000_000, 120_000_000, '가상 전담기관', 10, null, '반월'];
    rows['배정']![0] = ['가상하나', 'RS-0000-00000101', 33.33, '2026-04-16', '2027-12-31', '책임', '현물'];
    const r = run(rows, (wb) => {
      const as = wb.Sheets['배정']!;
      as['K4'] = { t: 'n', v: 46209, z: 'yyyy-mm-dd' }; // 2026-07-06 → 날짜
      as['L4'] = { t: 'n', v: 46447, z: 'yyyy-mm-dd' }; // 2027-03-01 → 1일이라 2027-03
    });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const p = r.dataset.projects[0]!;
    expect(p).toMatchObject({ partialMonth: 'half', periods: [{ year: 1, start: '2026-04-16', end: '2026-12' }, { year: 2, start: '2027-01', end: '2027-12' }] });
    expect(r.dataset.projects[1]).not.toHaveProperty('partialMonth'); // 비우면 한 달(값 없음)
    expect(r.dataset.assignments[0]).toMatchObject({ start: '2026-04-16', end: '2027-12-31' });
    expect(r.dataset.assignments[1]).toMatchObject({ start: '2026-07-06', end: '2027-03' });
  });
  it('화면 입력칸과 같은 형식을 받음: 숫자만(글자·숫자 칸), 점·빗금, 월만 받는 칸의 날짜 (fix-batch-3)', () => {
    const rows = base();
    rows['인력']![0]![2] = 20200302;
    rows['배정']![0] = ['가상하나', 'RS-0000-00000101', 10, '20260416', '2027.12.31', null, '현물'];
    rows['배정']![1] = ['가상하나', 'RS-0000-00000102', 10, 202607, '2026/12', null, '현물'];
    rows['휴직']![0]![1] = '20260816';
    rows['휴직']![0]![2] = '2026-09-10';
    const r = run(rows);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.dataset.persons[0]!.hireDate).toBe('2020-03-02');
    expect(r.dataset.assignments.slice(0, 2).map((a) => [a.start, a.end])).toEqual([['2026-04-16', '2027-12-31'], ['2026-07', '2026-12']]);
    expect(r.dataset.persons.flatMap((p) => p.leaves)[0]).toMatchObject({ start: '2026-08', end: '2026-09' });
  });
  it('같은 달 안에서 종료일이 시작일보다 앞서면 오류, 없는 날짜도 오류', () => {
    const rows = base();
    rows['배정']![0] = ['가상하나', 'RS-0000-00000101', 10, '2026-05-20', '2026-05-10', null, '현물'];
    rows['배정']![1] = ['가상하나', 'RS-0000-00000102', 10, '2026-07', '2026-02-30', null, '현물'];
    expect(errorsOf(rows)).toEqual([
      { sheet: '배정', row: 3, col: '종료월', reason: '종료월(2026-05-10)이 시작월(2026-05-20)보다 앞섬' },
      { sheet: '배정', row: 4, col: '종료월', reason: "없는 날짜 ('2026-02-30')" },
    ]);
  });
});

describe('회사 시트 · 사업명 (D43 보완)', () => {
  it('회사명·기업 유형·전문연구사업자 신고, 과제 사업명', () => {
    const rows = base();
    rows['회사'] = [['가상 주식회사', '중견기업', 'Y']];
    rows['과제'] = rows['과제']!.map((r, i) => [...r, null, i < 2 ? '가상 사업' : null]);
    const r = run(rows);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.dataset.company).toEqual({ size: 'midsize', specialistRegistered: true, name: '가상 주식회사' });
    expect(r.dataset.projects.map((p) => p.businessName)).toEqual(['가상 사업', undefined]);
  });

  it('회사 시트를 비우면 중소기업 · 신고 안 함 · 회사명 없음', () => {
    const r = run(base());
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.dataset.company).toEqual({ size: 'sme', specialistRegistered: false });
  });

  it('회사 행이 둘 이상이면 오류, 같은 과제의 다른 사업명도 오류', () => {
    const rows = base();
    rows['회사'] = [['가상 주식회사', null, null], ['가상 둘', null, null]];
    rows['과제'] = rows['과제']!.map((r, i) => [...r, null, i === 0 ? '가상 사업' : i === 1 ? '다른 사업' : null]);
    expect(errorsOf(rows)).toEqual([
      { sheet: '회사', row: 4, reason: '회사 정보는 한 행만 (3행)' },
      { sheet: '과제', row: 4, col: '사업명', reason: '같은 과제번호의 첫 행(3행)과 값이 다름' },
    ]);
  });

  it('이전 양식(회사 시트·사업명 열 없음)도 불러오고, 2행 예시는 그대로 건너뜀', () => {
    const r = run(base(), (wb) => {
      delete wb.Sheets['회사'];
      wb.SheetNames = wb.SheetNames.filter((n) => n !== '회사');
      const ws = wb.Sheets['과제']!;
      const range = XLSX.utils.decode_range(ws['!ref']!);
      for (let row = 0; row <= range.e.r; row++) delete ws[XLSX.utils.encode_cell({ r: row, c: 13 })];
      ws['!ref'] = XLSX.utils.encode_range({ s: range.s, e: { r: range.e.r, c: 12 } });
    });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.dataset.company).toEqual({ size: 'sme', specialistRegistered: false });
    expect(r.dataset.projects.map((p) => p.code)).toEqual(['RS-0000-00000101', 'RS-0000-00000102']);
  });

  it('중앙행정기관(선택): 과제마다 읽고, 비우면 없음, 같은 과제의 다른 값은 오류 (D48)', () => {
    const rows = base();
    rows['과제']![0]!.push(null, null, '가상부');
    const r = run(rows);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.dataset.projects.map((p) => p.ministry)).toEqual(['가상부', undefined]);
    rows['과제']![1]!.push(null, null, '다른부');
    const bad = run(rows);
    expect(!bad.ok && bad.errors.map((e) => e.col)).toEqual(['중앙행정기관']);
  });

  it("이전 양식의 '연차별 한도'·'전체 기간 한도'는 기존 합계·전체 기간 협약 인건비로 읽음 (현금·현물로 나누지 않음, D46)", () => {
    const old = [
      ['과제번호*', '과제명*', '유형', '3책5공 산입', '연차*', '시작월*', '종료월*', '연차별 한도', '전담기관', '현금 비율 최소(%)', '전체 기간 한도', '월중계산', '사업명'],
      ['RS-0000-00000001', '가상 과제', 'R&D', 'Y', '1', '2026-04', '2026-12', '300,000,000', '가상 전담기관', '10', '', '일할', '가상 사업'],
      ['RS-0000-00000101', '가상 과제 가', 'R&D', 'Y', 1, '2026-04', '2026-12', 200_000_000, null, null, 500_000_000, null, null],
      ['RS-0000-00000101', null, null, null, 2, '2027-01', '2027-12', null, null, null, null, null, null],
      ['RS-0000-00000102', '가상 바우처', '바우처', 'N', 1, '2026-07', '2027-06', '50,000,000', null, null, null, null, null],
    ];
    // 이전 '전담기관' 열도 전문기관으로 읽음 (D48)
    old[2]![8] = '가상 이전기관';
    const r = run(base(), (wb) => {
      wb.Sheets['과제'] = XLSX.utils.aoa_to_sheet(old);
    });
    if (r.ok) expect(r.dataset.projects.map((p) => p.agency)).toEqual(['가상 이전기관', '']);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.dataset.projects.map((p) => [p.code, p.laborCostCapByYear, p.laborCostCap, p.laborCostAgreedByYear])).toEqual([
      ['RS-0000-00000101', { 1: 200_000_000 }, 500_000_000, undefined],
      ['RS-0000-00000102', { 1: 50_000_000 }, undefined, undefined],
    ]);
  });
});
