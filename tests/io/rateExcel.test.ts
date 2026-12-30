/** 기본 엑셀: 참여율 현황 · 신규 과제 검토 (개편 4차, D69). 파일을 다시 읽어 부록 값과 비교. 모두 가상 */
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { createAgreementSnapshot } from '../../src/engine/agreement';
import { openSalaryRecord } from '../../src/engine/estimate';
import { computeReport } from '../../src/engine/report';
import { writeXlsx } from '../../src/io/excel';
import { buildExport, type ExportOptions } from '../../src/io/rateExcel';
import { planPaste } from '../../src/ui/sheet/paste';
import { visibleColumns } from '../../src/ui/sheet/model';
import { external } from '../engine/fixtures';
import { appendixData, TODAY } from '../engine/rateFixture';

const NOW = new Date(2026, 11, 23, 9, 5);
const SCENARIO: CapacityScenario = {
  id: 's', name: '2027 신규/과제', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-23T09:00',
  staffing: { kind: 'roles', pi: { count: 1, minRate: 30 }, member: { count: 3, minRate: 20 } }, piPersonId: 'E',
};
const data = (): Dataset => ({ ...appendixData(), capacityScenarios: [SCENARIO] });

function read(d: Dataset, over: Partial<ExportOptions> = {}) {
  const ex = buildExport(d, NOW, { date: TODAY, settlement: false, salary: 'all', ...over });
  const wb = XLSX.read(new Uint8Array(writeXlsx(XLSX, ex)), { type: 'array', cellNF: true });
  const rows = (name: string) => XLSX.utils.sheet_to_json<(string | number | null)[]>(wb.Sheets[name]!, { header: 1, defval: null, raw: true });
  return { ex, wb, rows, text: JSON.stringify(wb.SheetNames.map(rows)) };
}

describe('참여율 현황 시트', () => {
  it('기준 시점이 맨 위, 과제마다 지급구분·참여율, 합계·잔여·3책5공·연봉·추가 가능 인건비가 부록 표와 같음', () => {
    const { ex, wb, rows } = read(data());
    expect(ex.fileName).toBe('rnd-rate-20261223-0905.xlsx');
    expect(wb.SheetNames).toEqual(['참여율 현황', '신규 과제 검토_2027 신규_과제']);
    const t = rows('참여율 현황');
    expect(t[0]![0]).toBe(`기준 시점 ${TODAY}`);
    const head = t[4]!;
    const at = (h: string) => head.indexOf(h);
    expect(head.filter(Boolean)).toEqual(['이름', '연봉', '과제X', '과제Y', '다른과제 g1', '다른과제 g2', '다른과제 g3', '다른과제 h1', '합계(%)', '잔여(%)', '연간 추가 가능 인건비', '3책5공', '상태', '비고']);
    expect(t[3]![at('과제X')]).toBe('2025-04~2027-12');
    expect(t[5]!.slice(2, 6)).toEqual(['지급구분', '참여율(%)', '지급구분', '참여율(%)']);
    const people = t.slice(6, 14);
    expect(people.map((r) => [r[0], r[at('과제X') + 1], r[at('과제Y') + 1], r[at('합계(%)')], r[at('잔여(%)')]])).toEqual([
      ['가상A', 64, 35, 99, 1], ['가상B', 30, 10, 40, 60], ['가상C', null, 18, 18, 82], ['가상D', 51, 26, 77, 23],
      ['가상E', null, null, 0, 100], ['가상F', 60, 15, 75, 25], ['가상G', 20, 10, 60, 40], ['가상H', 10, 10, 30, 70],
    ]);
    expect(people[1]![at('과제X')]).toBe('현물');
    expect([people[1]![at('연봉')], people[1]![at('연간 추가 가능 인건비')], people[0]![at('연간 추가 가능 인건비')]]).toEqual([48_000_000, 28_800_000, '연봉 미입력']);
    expect(people[6]![at('3책5공')]).toBe('책임 0/3 · 참여 5/5');
    expect(people[6]![at('비고')]).toContain('동시수행 상한');
    const sum = t[14]!;
    expect([sum[0], sum[at('잔여(%)')], sum[at('연봉')], sum[at('연간 추가 가능 인건비')]]).toEqual(['합계', 401, '연봉 있음 1명', 28_800_000]);
    expect(sum[at('비고')]).toContain('연봉 없는 7명의 잔여 341%는 금액에서 제외');
    // 금액만 천 단위 쉼표, 참여율은 소수가 잘리지 않게 일반 형식
    const cell = (r: number, c: number) => wb.Sheets['참여율 현황']![XLSX.utils.encode_cell({ r, c })];
    expect([cell(7, at('연봉')).z, cell(14, at('연간 추가 가능 인건비')).z]).toEqual(['#,##0', '#,##0']);
    expect(cell(7, at('잔여(%)')).z).not.toBe('#,##0');
  });

  it('기준 시점을 바꾸면 끝난 과제는 빠지고(보기를 켜면 넣음), 미정·연차별 평균·외부 과제·퇴사를 표시', () => {
    const base = appendixData({ persons: (p) => (p.id === 'E' ? { ...p, resignDate: '2027-08-31' } : p) });
    const d = {
      ...base,
      externalParticipations: [external({ personId: 'C', start: '2027-01', end: '2028-12', rate: 12.5 })],
      assignments: base.assignments.flatMap((a) => (a.id === 'B-x' ? [{ ...a, end: '2026-12', autoSpan: undefined as never }, { ...a, id: 'B-x2', start: '2027-01', rate: 50, autoSpan: undefined as never }] : a.id === 'D-x' ? [{ ...a, rate: null }] : [a])),
    };
    const { rows } = read(d, { date: '2027-09-01' });
    const t = rows('참여율 현황');
    const head = t[4]!;
    const at = (h: string) => head.indexOf(h);
    expect(head).not.toContain('과제Y');
    expect(read(d, { date: '2027-09-01', showEnded: true }).rows('참여율 현황')[4]).toContain('과제Y');
    const of = (n: string) => t.find((r) => r[0] === n)!;
    expect([of('가상B')[at('합계(%)')], of('가상B')[at('상태')], of('가상B')[at('비고')]]).toEqual([50, '연차별 확인 권장', '연차별로 다름(기간 평균): 과제X']);
    expect(of('가상D')[at('과제X') + 1]).toBe('미정');
    expect([of('가상C')[at('외부 과제(%)')], of('가상C')[at('잔여(%)')]]).toEqual([12.5, 87.5]);
    expect([of('가상E')[at('잔여(%)')], of('가상E')[at('상태')]]).toEqual([null, '퇴사']);
  });

  it("합계는 화면과 같은 형식: '약 N.N명분', 참여율 합은 천 단위 쉼표", () => {
    const base = data();
    const more = Array.from({ length: 14 }, (_, i) => ({ ...base.persons[4]!, id: `Z${i}`, name: `가상Z${i}` }));
    const d = { ...base, persons: [...base.persons, ...more], assignments: base.assignments.map((a) => (a.id === 'A-x' ? { ...a, rate: 63.62 } : a)) };
    const { wb, rows } = read(d);
    const shown = (sheet: string, label: string, c: (row: (string | number | null)[]) => number) => {
      const t = rows(sheet);
      const r = t.findIndex((x) => x[0] === label);
      return (XLSX.utils.format_cell(wb.Sheets[sheet]![XLSX.utils.encode_cell({ r, c: c(t[4]!) })]));
    };
    expect(shown('참여율 현황', '합계', (h) => h.indexOf('잔여(%)'))).toBe('1,801.38');
    expect(rows('참여율 현황').find((r) => r[0] === '합계')!.at(-1)).toContain('잔여 약 18.0명분');
    expect(shown('신규 과제 검토_2027 신규_과제', '더 넣을 수 있음 합(%)', () => 1)).toBe('1,760');
    expect(rows('신규 과제 검토_2027 신규_과제').find((r) => r[0] === '더 넣을 수 있음 합(%)')![2]).toBe('약 17.6명분');
  });

  it("'연구 인력' 열은 끈 사람이 있을 때만, 다시 붙여넣어도 바뀌는 칸 없음 (D102)", () => {
    expect(read(appendixData()).rows('참여율 현황')[4]).not.toContain('연구 인력');
    const d = appendixData({ persons: (p) => (p.id === 'B' ? { ...p, researcher: false } : p) });
    const t = read(d).rows('참여율 현황');
    const at = t[4]!.indexOf('연구 인력');
    expect(['가상A', '가상B'].map((n) => t.find((r) => r[0] === n)![at])).toEqual(['O', 'X']);
    const plan = planPaste(d, { cells: t.slice(4).map((r) => r.map((c) => (c === null ? '' : String(c)))), cols: visibleColumns(d, { date: TODAY }), ym: '2026-12', newId: () => 'n' });
    expect(plan.changes).toEqual([]);
  });

  it('이 시트의 표를 그대로 붙여넣으면 바뀌는 칸이 없음 (머리글을 모두 알아봄)', () => {
    const d = appendixData();
    const cells = read(d).rows('참여율 현황').slice(4).map((r) => r.map((c) => (c === null ? '' : String(c))));
    const plan = planPaste(d, { cells, cols: visibleColumns(d, { date: TODAY }), ym: '2026-12', newId: () => 'n' });
    expect(plan.changes).toEqual([]);
    expect(plan.newPeople).toEqual([]);
    expect(plan.problems.map((x) => [x.column, x.text])).toEqual([['비고', '비고'], ['이름', '합계']]); // 합계 줄은 넣지 않고 알림
  });
});

it("앞으로 줄어드는 잔여 (D101): 해당하는 사람이 있으면 연도까지 적은 열과 합계 비고, 다시 붙여넣어도 알림 없음", () => {
  const base = appendixData();
  const d = { ...base, assignments: base.assignments.map(({ autoSpan: _, ...a }) => (a.id === 'C-y' ? { ...a, start: '2027-03' } : a)) };
  const t = read(d).rows('참여율 현황');
  const at = t[4]!.indexOf('앞으로 줄어드는 잔여');
  const row = (name: string) => t.find((r) => r[0] === name)!;
  expect([row('가상C')[at - 1], row('가상C')[at], row('가상E')[at]]).toEqual([100, '2027-03부터 82%', null]);
  expect(row('합계').at(-1)).toContain('잔여 약 4.2명분(가장 빠듯할 때 약 4.0명분)');
  const plan = planPaste(d, { cells: t.slice(4).map((r) => r.map((c) => (c === null ? '' : String(c)))), cols: visibleColumns(d, { date: TODAY }), ym: '2026-12', newId: () => 'n' });
  expect(plan.problems.map((x) => x.column)).toEqual(['비고', '이름']);
});

describe('열 설정 반영 (D94)', () => {
  const heads = (over: Partial<ExportOptions>, d = data()) => read(d, over).rows('참여율 현황')[4]!.filter(Boolean);
  const PROJECTS = ['과제X', '과제Y', '다른과제 g1', '다른과제 g2', '다른과제 g3', '다른과제 h1'];
  it('켠 열만 화면과 같은 순서로, 끄면 빠짐. 이름·과제·합계·잔여는 늘 있음', () => {
    expect(heads({ shown: ['hireDate', 'position'] })).toEqual(['이름', '직급', '입사일', '연봉', ...PROJECTS, '합계(%)', '잔여(%)', '연간 추가 가능 인건비', '3책5공', '상태', '비고']);
    expect(heads({ shown: [] })).toEqual(['이름', '연봉', ...PROJECTS, '합계(%)', '잔여(%)', '연간 추가 가능 인건비', '3책5공', '상태', '비고']);
    const t = read(data(), { shown: ['hireDate', 'position', 'fund'] }).rows('참여율 현황');
    expect(t.find((r) => r[0] === '가상C')!.slice(0, 5)).toEqual(['가상C', '연구원', '2026-04-10', null, '현물']);
  });
  it("'모든 열'은 끌 수 있는 열·협약변경 확보·외부 과제·끝난 과제까지", () => {
    expect(heads({ columns: 'all', shown: [], date: '2027-09-01' })).toEqual(['이름', '직급', '입사일', '연봉', '퇴사일', '지급구분', ...PROJECTS, '외부 과제(%)', '합계(%)', '잔여(%)', '앞으로 줄어드는 잔여', '협약변경 시 확보(%) · 참고', '연간 추가 가능 인건비', '3책5공', '상태', '비고']);
    expect(heads({ shown: [], date: '2027-09-01' })).not.toContain('과제Y');
  });
  it('연봉 선택이 우선: 빼면 모든 열이어도 연봉·금액 없음', () => {
    for (const columns of ['screen', 'all'] as const) {
      expect(heads({ columns, salary: 'noSalary' })).not.toContain('연봉');
      expect(heads({ columns, salary: 'noSalary' })).toContain('연간 추가 가능 인건비');
      const none = read(data(), { columns, salary: 'noAmounts' });
      expect(none.rows('참여율 현황')[4]!.filter((x) => /연봉|인건비/.test(String(x)))).toEqual([]);
      expect(none.text).not.toMatch(/48000000|28800000/);
    }
  });
  it("'모든 열'로 내보낸 표를 그대로 붙여넣어도 바뀌는 칸이 없음", () => {
    const d = appendixData();
    const cells = read(d, { columns: 'all' }).rows('참여율 현황').slice(4).map((r) => r.map((c) => (c === null ? '' : String(c))));
    const plan = planPaste(d, { cells, cols: visibleColumns(d, { date: TODAY, shown: ['position', 'hireDate', 'resignDate', 'fund'] }), ym: '2026-12', newId: () => 'n' });
    expect([plan.changes, plan.newPeople]).toEqual([[], []]);
  });
  it('줄은 화면 정렬 순서. 뺀 연봉·금액으로 정렬했으면 잔여 큰 순', () => {
    const names = (over: Partial<ExportOptions>) => read(data(), over).rows('참여율 현황').slice(6, 14).map((r) => r[0]);
    const byLeft = ['가상E', '가상C', '가상H', '가상B', '가상G', '가상F', '가상D', '가상A'];
    expect(names({ sort: { key: 'left', desc: true } })).toEqual(byLeft);
    expect(names({ sort: { key: 'name', desc: true } })[0]).toBe('가상H');
    expect(names({ sort: { key: 'annual', desc: true } })[0]).toBe('가상B');
    expect(names({ sort: { key: 'annual', desc: true }, salary: 'noSalary' })).toEqual(byLeft);
    expect(names({ sort: { key: 'amount', desc: true }, salary: 'noAmounts' })).toEqual(byLeft);
  });
  it('상태는 글자로, 연봉이 오른 사람이 있으면 협약변경 확보 참고값', () => {
    const base = data();
    const raise = [openSalaryRecord(60_000_000), openSalaryRecord(66_000_000)].map(({ openStart: _o, ...r }, i) => ({ ...r, effectiveFrom: ['2025-01', '2026-06'][i]! }));
    const t = read({ ...base, persons: base.persons.map((p) => (p.id === 'B' ? { ...p, salaryHistory: raise } : p.id === 'E' ? { ...p, resignDate: '2026-11-30' } : p)) }).rows('참여율 현황');
    const at = (h: string) => t[4]!.indexOf(h);
    const of = (n: string) => t.find((r) => r[0] === n)!;
    expect(of('가상B')[at('협약변경 시 확보(%) · 참고')]).toBe(2.72 + 0.9); // 과제X 30 → 27.28, 과제Y 10 → 9.1
    expect([of('가상B')[at('상태')] ?? '', of('가상E')[at('상태')], of('가상B')[at('잔여(%)')]]).toEqual(['', '퇴사', 60]);
  });
});

describe('가정으로 포함한 검토안 (D80)', () => {
  const d = (): Dataset => ({
    ...appendixData(),
    capacityScenarios: [{ ...SCENARIO, id: 'a', name: '신규A', assumed: [{ personId: 'E', role: 'PI', rate: 30, fund: 'inKind' }, { personId: 'C', role: 'member', rate: 20, fund: 'inKind' }] }, { ...SCENARIO, id: 'b', name: '신규B' }],
  });
  it("현황 시트는 '가정 포함 보기'를 따르고, 검토 시트는 자신을 뺀 가정을 적음", () => {
    const off = read(d(), { date: '2027-01-01' }).rows('참여율 현황');
    expect(off.flat().join()).not.toContain('가정');
    const t = read(d(), { date: '2027-01-01', assumed: true }).rows('참여율 현황');
    const at = (h: string) => t[4]!.indexOf(h);
    const e = t.find((r) => r[0] === '가상E')!;
    expect(t[2]![0]).toBe('가정 포함: 신규A(2027-01~12) · 실제 배정이 아님');
    expect([e[at('(가정) 신규A')], e[at('(가정) 신규A') + 1], e[at('합계(%)')], e[at('잔여(%)')]]).toEqual(['현물', 30, 30, 70]);
    const book = read(d());
    const value = (sheet: string, k: string) => book.rows(sheet).find((r) => r[0] === k)?.[1];
    expect(value('신규 과제 검토_신규B', '가정 포함')).toBe('신규A(2027-01~12)');
    expect(book.rows('신규 과제 검토_신규B').find((r) => r[0] === '가상E')![2]).toBe(70);
    expect(value('신규 과제 검토_신규A', '가정 포함')).toBeUndefined();
    expect(value('신규 과제 검토_신규A', '가정으로 포함한 값')).toBe('가상E 책임 30% 현물, 가상C 20% 현물');
    expect(book.rows('신규 과제 검토_신규A').find((r) => r[0] === '가상E')![2]).toBe(100);
  });
});

describe('신규 과제 검토 시트', () => {
  it('입력 조건 · 요약 · 판정 · 사람별 표가 부록 검토 1과 같음', () => {
    const { rows, wb } = read(data());
    const t = rows('신규 과제 검토_2027 신규_과제');
    const value = (k: string) => t.find((r) => r[0] === k)?.[1];
    expect(value('사업기간')).toBe('2027-01-01~2027-12-31');
    expect(value('필요 인력')).toBe('연구책임자 1명 × 30% 이상 + 참여연구원 3명 × 20% 이상');
    expect([value('판정'), value('더 넣을 수 있음 합(%)'), value('참여할 수 있는 인원'), value('최대 인건비 · 현물')]).toEqual(['충족', 360, 6, 28_800_000]);
    const h = t.findIndex((r) => r[0] === '이름');
    expect(t[h]!.filter(Boolean)).toEqual(['이름', '직급', '더 넣을 수 있음(%) · 오늘 기준', '기존 과제 종료 시점', '3책5공', '최대 인건비', '지급구분', '현금 가능 여부', '지급구분 제안', '판정', '배정 참여율(%) · 직접', '이번 배정 최대(%)', '이번 배정', '배정 후 합계(%)', '배정 후 잔여(%)', '이번 배정 금액', '1차 금액']);
    expect(t.slice(h + 1, h + 9).map((r) => [r[0], r[2]])).toEqual([['가상E', 100], ['가상C', 82], ['가상H', 70], ['가상B', 60], ['가상F', 25], ['가상D', 23], ['가상A', 1], ['가상G', 40]]);
    expect(t[h + 4]).toEqual(['가상B', '연구원', 60, '2027-09~ 협약변경 시 최대 70% (과제Y)','책임 0/3 · 참여 2/5', 28_800_000, '현물', '현물만', '현금 근거 없음 · 현물 고정', '가능', null, 60, 20, 60, 40, 9_600_000, 9_600_000]);
    expect([value('배정 방식'), value('배정 후 회사 전체 잔여')]).toEqual(['최소로 배정', '311% (약 3.1명분) (그중 3책5공 상한으로 새 과제에 못 쓰는 잔여 40%)']);
    const cash = read({ ...data(), company: { size: 'sme', specialistRegistered: true } }).rows('신규 과제 검토_2027 신규_과제');
    expect(cash.find((r) => r[0] === '가상B')!.slice(6, 9)).toEqual(['현금', '현금 가능(전문연구사업자)', "제안 현금 · 직급 '연구원': 현물 우선 직급 아님"]);
    expect(cash.find((r) => r[0] === '최대 인건비 · 현금')![1]).toBe(28_800_000);
    expect(wb.Sheets['신규 과제 검토_2027 신규_과제']![XLSX.utils.encode_cell({ r: h + 4, c: 5 })].z).toBe('#,##0');
  });
});

it('협약변경 반영 계획: 신청 계획 옆에 따로, 공고일이 비면 오늘 기준 (D92)', () => {
  const plan = (amend: boolean): CapacityScenario => ({
    id: 's', name: '신규', start: '2027-01-01', end: '2028-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-23T09:00', personIds: ['B'], funds: { B: 'inKind' },
    plan: { method: 'target', ...(amend ? { amend: true } : {}) }, targetInKind: 200_000_000, targetByYear: { 1: { inKind: 100_000_000 }, 2: { inKind: 100_000_000 } },
  });
  const sheet = (amend: boolean) => read({ ...data(), capacityScenarios: [plan(amend)] }).rows('신규 과제 검토_신규');
  const row = (t: ReturnType<typeof sheet>, k: string) => t.find((r) => r[0] === k)!.filter((x) => x !== null);
  const on = sheet(true);
  expect(row(on, '공고일 (신청 기준일)')[1]).toBe('입력 안 함 · 오늘 2026-12-23 기준');
  // 가상B 48,000,000 × 60%, 2차에는 과제X·Y가 끝나 100%
  expect(row(on, '1차').slice(-7)).toEqual([0, 28_800_000, 28_800_000, 0, 28_800_000, 28_800_000, '']);
  expect(row(on, '2차').slice(-7)).toEqual([0, 28_800_000, 28_800_000, 0, 48_000_000, 48_000_000, '협약변경 필요']);
  expect(row(on, '총합').slice(-7)).toEqual([0, 57_600_000, 57_600_000, 0, 76_800_000, 76_800_000, '']);
  expect(row(on, '가상B').at(-1)).toBe('2차 100%');
  expect(sheet(false).flat().join()).not.toContain('협약변경 반영');
});

it('기존 과제 종료 시점이 여러 개면 셀 안에서 줄바꿈 (D88)', () => {
  const d = { ...data(), capacityScenarios: [{ ...SCENARIO, end: '2028-12-31' }] };
  const bytes = new Uint8Array(writeXlsx(XLSX, buildExport(d, NOW, { date: TODAY, settlement: false, salary: 'all' })));
  const wb = XLSX.read(bytes, { type: 'array', cellNF: true, cellStyles: true });
  const ws = wb.Sheets['신규 과제 검토_2027 신규_과제']!;
  const t = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, { header: 1, defval: null });
  const r = t.findIndex((x) => x[0] === '가상B');
  expect(t[r]![3]).toBe('2027-09~ 협약변경 시 최대 70% (과제Y)\n2028-01~ 협약변경 시 최대 100% (과제X)');
  expect(ws['!rows']![r]!.hpt).toBe(33);
  // 그 칸이 쓰는 서식에 줄바꿈이 켜져 있음
  const zip = XLSX.CFB.read(bytes, { type: 'array' });
  const xml = (path: string) => new TextDecoder().decode(new Uint8Array(XLSX.CFB.find(zip, path).content));
  const style = Number(new RegExp(`<c r="D${r + 1}"[^>]* s="(\\d+)"`).exec(xml('/xl/worksheets/sheet2.xml'))![1]);
  const xfs = xml('/xl/styles.xml').match(/<cellXfs.*<\/cellXfs>/)![0].match(/<xf [^>]*?\/>|<xf .*?<\/xf>/g)!;
  expect(xfs[style]).toContain('wrapText="1"');
  expect(xfs.filter((x) => x.includes('wrapText'))).toHaveLength(1);
});

describe('배정 방식 (D81)', () => {
  it('목표 결과와 부족 원인, 여유 남기기. 사람별 금액을 빼면 한 사람의 금액이 드러나는 목표 결과도 뺌', () => {
    const target: CapacityScenario = { ...SCENARIO, plan: { method: 'target', raisePI: true }, targetInKind: 40_000_000, margin: { personCap: 90, limitLast: true } };
    const d = { ...data(), capacityScenarios: [target] };
    const row = (over: Partial<ExportOptions>, key: string) => read(d, over).rows('신규 과제 검토_2027 신규_과제').find((r) => r[0] === key)?.[1];
    expect(row({}, '배정 방식')).toBe('목표 금액에 맞춰 배정 · 여유 큰 순 · 책임자도 올리기');
    expect(row({}, '여유 남기기')).toBe('1인 상한 90% · 다른 과제용으로 남겨둘 참여율(합계) 0% · 이 과제로 3책5공이 꽉 차는 사람은 나중에 배정');
    expect(row({}, '목표 결과')).toBe('현물 목표 대비 16,000,000원 부족 (목표 40,000,000원 · 배정 24,000,000원) — 1인 상한 때문에 4,800,000원 덜 채움 · 인력 부족 11,200,000원');
    expect(row({ salary: 'noAmounts' }, '목표 결과')).toBe('현물 목표: 한 사람의 금액이라 제외');
    expect(read(d, { salary: 'noAmounts' }).text).not.toMatch(/24,000,000|24000000/);
  });

  it('배정 요약과 배정 참여율(직접). 사람별 금액을 빼면 한 사람의 금액이 드러나는 요약도 뺌 (D84)', () => {
    const paid = appendixData({ persons: (p) => (p.id === 'C' ? { ...p, salaryHistory: [openSalaryRecord(50_000_000)] } : p) });
    const d = { ...paid, capacityScenarios: [{ ...SCENARIO, staffing: undefined, plan: { method: 'target' as const }, targetInKind: 20_000_000, fixedRates: { B: 30 } }] } as Dataset;
    const sheet = (salary: ExportOptions['salary']) => read(d, { salary }).rows('신규 과제 검토_2027 신규_과제');
    const all = sheet('all');
    expect(all.filter((r) => r[0] === '배정 요약').map((r) => r[1])).toEqual(['현금 · 목표 없음 · 직접 배정 0원 · 자동 배정 0원', '현물 · 목표 20,000,000원 · 직접 배정 14,400,000원 · 자동 배정 5,600,000원 · 남은 금액 0원']);
    const h = all.find((r) => r[0] === '이름')!;
    const b = all.find((r) => r[0] === '가상B')!;
    expect([b[h.indexOf('배정 참여율(%) · 직접')], b[h.indexOf('이번 배정')], b[h.indexOf('이번 배정 금액')]]).toEqual([30, 30, 14_400_000]);
    expect(sheet('noAmounts').filter((r) => r[0] === '배정 요약').map((r) => r[1])).toEqual(['현금 · 목표 없음 · 직접 배정 0원 · 자동 배정 0원', '현물 · 한 사람의 금액이 드러나 제외']);
    expect(read(d, { salary: 'noAmounts' }).text).not.toMatch(/14,400,000|14400000/);
  });
});

it('연차별 배정 금액 표와 사람별 연차 금액 열. 사람별 금액을 빼면 둘 다 뺌 (D86)', () => {
  const base = appendixData({ persons: (p) => (p.id === 'E' ? { ...p, salaryHistory: [openSalaryRecord(70_000_000)] } : p) });
  const d = { ...base, capacityScenarios: [{ ...SCENARIO, start: '2027-04-01', end: '2031-12-31', staffing: undefined, plan: { method: 'target' as const }, fixedRates: { E: 30 } }] } as Dataset;
  const { rows, wb } = read(d);
  const name = '신규 과제 검토_2027 신규_과제';
  const t = rows(name);
  const at = t.findIndex((r) => r[0] === '연차별 배정 금액');
  expect(t.slice(at, at + 7).map((r) => r.slice(0, 6))).toEqual([
    ['연차별 배정 금액', '기간', '개월 수', '현금', '현물', '합계'],
    ['1차', '2027-04~2027-12', 9, 0, 15_750_000, 15_750_000],
    ...[2, 3, 4, 5].map((n) => [`${n}차`, `${2026 + n}-01~${2026 + n}-12`, 12, 0, 21_000_000, 21_000_000]),
    ['총합', '2027-04-01~2031-12-31', 57, 0, 99_750_000, 99_750_000],
  ]);
  expect(t[at + 7]![0]).toBe('연봉은 연차마다 같다고 보고 계산');
  const h = t.find((r) => r[0] === '이름')!;
  const e = t.findIndex((r) => r[0] === '가상E');
  const from = h.indexOf('이번 배정 금액');
  expect(h.slice(from)).toEqual(['이번 배정 금액', '1차 금액', '2차 금액', '3차 금액', '4차 금액', '5차 금액']);
  expect(t[e]!.slice(from)).toEqual([99_750_000, 15_750_000, 21_000_000, 21_000_000, 21_000_000, 21_000_000]);
  for (const [r, c] of [[at + 1, 4], [at + 6, 5], [e, from + 5]] as const) expect(wb.Sheets[name]![XLSX.utils.encode_cell({ r, c })].z).toBe('#,##0');
  const none = read(d, { salary: 'noAmounts' });
  expect(none.rows(name).find((r) => r[0] === '연차별 배정 금액')![1]).toBe('사람별 금액을 짐작할 수 있어 제외');
  expect(none.text).not.toMatch(/차 금액|15750000|21000000|99750000|99,750,000/);
});

describe('연봉 포함 여부와 급여 정산 시트', () => {
  it('연봉 빼기: 연봉 열이 없고 금액은 남음. 사람별 금액도 빼기: 사람별 금액이 없음', () => {
    const no = read(data(), { salary: 'noSalary' });
    expect(no.text).not.toContain('48000000');
    expect(no.rows('참여율 현황')[4]).not.toContain('연봉');
    expect(no.text).toContain('28800000');
    // 연봉 있는 사람이 1명이면 합계가 곧 그 사람의 금액이라 합계도 뺌
    expect(read(data(), { salary: 'noAmounts' }).text).not.toMatch(/48000000|28800000/);
  });
  it('사람별 금액을 빼도 두 명 이상의 합계는 남음', () => {
    const d = { ...appendixData({ persons: (p) => (p.id === 'C' ? { ...p, salaryHistory: [openSalaryRecord(50_000_000)] } : p) }), capacityScenarios: [SCENARIO] };
    const { text, rows } = read(d, { salary: 'noAmounts' });
    expect(text).not.toMatch(/48000000|50000000|28800000|41000000/);
    expect(rows('참여율 현황').find((r) => r[0] === '추가 가능 인건비 합계')).toContain(69_800_000);
    expect(rows('신규 과제 검토_2027 신규_과제').find((r) => r[0] === '최대 인건비 · 현물')![1]).toBe(69_800_000);
  });
  it('급여 정산 시트는 기능을 켰을 때만 뒤에 붙고, 사람별 금액을 뺄 때는 넣지 않음', () => {
    const on = read(data(), { settlement: true });
    expect(on.wb.SheetNames.slice(0, 5)).toEqual(['참여율 현황', '신규 과제 검토_2027 신규_과제', '계상표', '인원별', '검증결과']);
    expect(on.ex.fileName).toMatch(/^rnd-rate-cost-20261223-0905/);
    expect(read(data(), { settlement: true, salary: 'noAmounts' }).wb.SheetNames).toEqual(['참여율 현황', '신규 과제 검토_2027 신규_과제']);
  });
  it('급여 정산 시트에서도 연봉 빼기를 지킴 (당초·변경 비교의 연봉, 필요 인상률)', () => {
    const base = data();
    const d: Dataset = {
      ...base,
      projects: base.projects.map((p) => (p.id === 'x' ? { ...p, agreements: [createAgreementSnapshot(base, computeReport(base), 'x', { id: 'g', label: '최초 협약', savedAt: '2026-01-01T09:00' })] } : p)),
      capacityScenarios: [{ ...SCENARIO, targetInKind: 40_000_000 }],
    };
    const salaries = /[[,](48000|48000000)[,\]]/;
    const all = read(d, { settlement: true });
    expect(all.wb.SheetNames).toContain('당초·변경 비교');
    expect(all.text).toMatch(salaries);
    const no = read(d, { settlement: true, salary: 'noSalary' });
    expect(no.wb.SheetNames).toEqual(all.wb.SheetNames);
    expect(no.rows('당초·변경 비교').some((r) => r.includes('연봉(뺌)'))).toBe(true);
    expect(no.text).not.toMatch(salaries);
    expect(no.text).toContain('인상 대상 (연봉은 뺌)');
  });
});
