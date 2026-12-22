/** B4: 별지 제3호서식 · 당초·변경 비교 (D43, docs/form-3-spec.md) */
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { Assignment, Dataset, FundSource, Project } from '../../src/domain/types';
import { createAgreementSnapshot } from '../../src/engine/agreement';
import { computeReport } from '../../src/engine/report';
import { buildComparison, buildForm3, durationText, FORM3_NOTES } from '../../src/io/agreementForms';
import { buildExcelSheets, COMPARISON_SHEET, uniqueSheetName, writeXlsx } from '../../src/io/excel';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const pj = (extra: Partial<Project> = {}) =>
  project({
    id: 'pj',
    code: 'RS-0000-0001',
    name: '가상 과제',
    agency: '가상전담기관',
    businessName: '가상 사업',
    partialMonth: 'half',
    announceDate: '2026-03-02',
    roundingOverride: { unit: 1000, position: 'row' },
    periods: [{ year: 1, start: '2026-07-16', end: '2026-12-31' }],
    laborCostCapByYear: { 1: 1e12 },
    ...extra,
  });
const a = (id: string, personId: string, start: string, end: string, rate: number, fundSource: FundSource = 'cashNewHire', role: 'PI' | 'member' = 'member'): Assignment =>
  assignment({ id, personId, projectId: 'pj', start, end, rate, fundSource, role });
const people = [
  person({ id: 'A', name: '가상A', position: '책임', salaryByYear: { 2026: salary(60_000_000) } }),
  person({ id: 'B', name: '가상B', position: '선임', salaryByYear: { 2026: salary(48_000_000) } }),
  person({ id: 'C', name: '가상C', position: '선임', salaryByYear: { 2026: salary(53_000_000) } }),
];
const before = (extra: Partial<Project> = {}): Dataset => ({
  ...dataset({
    persons: people,
    projects: [pj(extra)],
    assignments: [a('a1', 'A', '2026-07-16', '2026-12-31', 30, 'cashNewHire', 'PI'), a('b1', 'B', '2026-07-16', '2026-12-31', 40), a('c1', 'C', '2026-08-01', '2026-12-31', 35)],
  }),
  company: { size: 'sme', specialistRegistered: false, name: '가상컴퍼니' },
});
const changeA = (d: Dataset): Dataset => ({
  ...d,
  assignments: [a('a1', 'A', '2026-07-16', '2026-09-30', 30, 'cashNewHire', 'PI'), a('a2', 'A', '2026-10-01', '2026-12-31', 50, 'cashNewHire', 'PI'), ...d.assignments.filter((x) => x.id !== 'a1')],
});
const save = (d: Dataset, id = 'ag1', label = '최초 협약', savedAt = '2026-07-01T09:00'): Dataset => {
  const snap = createAgreementSnapshot(d, computeReport(d), 'pj', { id, label, savedAt });
  return { ...d, projects: d.projects.map((p) => (p.id === 'pj' ? { ...p, agreements: [...(p.agreements ?? []), snap] } : p)) };
};
const form = (d: Dataset) => buildForm3(d, computeReport(d), 'pj', '2026-11-01');

describe('별지 제3호서식', () => {
  it('부록 예시 1을 재원 A로: 원래계획 24,779 / 변경 후 27,779 (천 원), 합계도 같음', () => {
    const f = form(changeA(save(before())));
    expect(f.rows.map((r) => r.label)).toEqual(['전체기간', '1년차']);
    for (const r of f.rows) {
      expect(r.original).toEqual({ A: 24_779, B: 0, C: 0, sum: 24_779 });
      expect(r.changed).toEqual({ A: 27_779, B: 0, C: 0, sum: 27_779 });
    }
    expect(f.agreement).toEqual({ label: '최초 협약', savedAt: '2026-07-01T09:00' });
  });

  it('머리 표: 사업명·과제명·기관명·연구책임자·기간(N년 M월)·수신', () => {
    const f = form(before());
    expect(f).toMatchObject({
      businessName: '가상 사업',
      projectName: '가상 과제',
      orgName: '가상컴퍼니',
      piAffiliation: '가상컴퍼니',
      piName: '가상A',
      periodText: '2026.07.16 ~ 2026.12.31 (0년 5월 16일)',
      stagePeriods: [],
      recipient: '가상전담기관',
    });
    expect(form(before({ agency: '' })).recipient).toBe('OOO');
    expect(durationText('2026-04-01', '2028-12-31')).toBe('2년 9월');
    expect(durationText('2026-04', '2028-12')).toBe('2년 9월');
    expect(durationText('2028-02-29', '2029-02-28')).toBe('1년 0월');
  });

  it('협약 기준이 없으면 원래계획 빈칸', () => {
    const f = form(before());
    expect(f.agreement).toBeUndefined();
    expect(f.rows.every((r) => r.original === undefined)).toBe(true);
    expect(f.rows[0]!.changed.A).toBe(24_779);
  });

  it('스냅샷 2개면 원래계획 = 최신 스냅샷', () => {
    const d = save(changeA(save(before())), 'ag2', '1차 변경 승인', '2026-10-01T09:00');
    const f = form(d);
    expect(f.rows[0]!.original!.A).toBe(27_779);
    expect(f.agreement!.label).toBe('1차 변경 승인');
  });

  it('재원 3종 + 단계: A + B + C = 합계, 전체기간 = 연차 합, 단계 계 = 단계 안 연차 합, 원 단위 과제는 천 원 절사 후 다시 합', () => {
    const d: Dataset = {
      ...dataset({
        persons: [
          person({ id: 'A', name: '가상A', salaryByYear: { 2026: salary(61_234_567), 2027: salary(62_345_678), 2028: salary(63_456_789) } }),
          person({ id: 'B', name: '가상B', salaryByYear: { 2026: salary(47_777_777), 2027: salary(48_888_888), 2028: salary(49_999_999) } }),
          person({ id: 'C', name: '가상C', salaryByYear: { 2026: salary(53_333_333), 2027: salary(54_444_444), 2028: salary(55_555_555) } }),
        ],
        projects: [
          pj({
            partialMonth: 'daily',
            roundingOverride: { unit: 1, position: 'cell' },
            periods: [
              { year: 1, start: '2026-04-01', end: '2027-03-31' },
              { year: 2, start: '2027-04-01', end: '2028-03-31' },
              { year: 3, start: '2028-04-01', end: '2028-12-31' },
            ],
            stages: [
              { name: '1단계', fromYear: 1, toYear: 2 },
              { name: '2단계', fromYear: 3, toYear: 3 },
            ],
            laborCostCapByYear: { 1: 1e12, 2: 1e12, 3: 1e12 },
          }),
        ],
        assignments: [
          a('a', 'A', '2026-04-01', '2028-12-31', 33.33, 'cashNewHire'),
          a('b', 'B', '2026-04-10', '2028-12-31', 41.17, 'cashSpecialist'),
          a('c', 'C', '2026-04-01', '2028-11-20', 27.77, 'cashMinistry'),
          a('k', 'C', '2026-04-01', '2028-11-20', 10, 'inKind'),
        ],
      }),
      company: { size: 'sme', specialistRegistered: true },
    };
    const r = computeReport(d);
    const f = buildForm3(d, r, 'pj', '2026-11-01');
    expect(f.rows.map((x) => x.label)).toEqual(['전체기간', '1단계 계', '1년차', '2년차', '2단계 계', '1년차']);
    expect(f.stagePeriods).toEqual([
      { name: '1단계', text: '2026.04.01 ~ 2028.03.31 (2년 0월)' },
      { name: '2단계', text: '2028.04.01 ~ 2028.12.31 (0년 9월)' },
    ]);
    const years = f.rows.filter((x) => x.kind === 'year');
    for (const [i, y] of years.entries()) {
      const won = (src: FundSource) => r.cells.filter((c) => c.projectYear === i + 1 && c.fundSource === src).reduce((s, c) => s + c.amount, 0);
      expect(y.projectYear).toBe(i + 1);
      expect(y.changed).toEqual({
        A: Math.floor(won('cashNewHire') / 1000),
        B: Math.floor(won('cashSpecialist') / 1000),
        C: Math.floor(won('cashMinistry') / 1000),
        sum: Math.floor(won('cashNewHire') / 1000) + Math.floor(won('cashSpecialist') / 1000) + Math.floor(won('cashMinistry') / 1000),
      });
      expect(y.changed.A % 1).toBe(0);
    }
    const sumOf = (rows: typeof years) => (['A', 'B', 'C', 'sum'] as const).map((k) => rows.reduce((s, x) => s + x.changed[k], 0));
    expect(Object.values(f.rows[0]!.changed)).toEqual(sumOf(years));
    expect(Object.values(f.rows[1]!.changed)).toEqual(sumOf(years.slice(0, 2)));
    expect(Object.values(f.rows[4]!.changed)).toEqual(sumOf(years.slice(2)));
    for (const x of f.rows) expect(x.changed.sum).toBe(x.changed.A + x.changed.B + x.changed.C);
    // 원 단위라 천 원 미만이 실제로 있었는지 (절사가 의미 있는 데이터인지)
    expect(r.cells.some((c) => c.fundSource !== 'inKind' && c.amount % 1000 !== 0)).toBe(true);
  });
});

describe('당초·변경 비교표', () => {
  it('부록 예시 1: 당초 행 3개 24,779 · 변경 행 4개 27,779 (천 원)', () => {
    const d = changeA(save(before()));
    const c = buildComparison(d, computeReport(d), 'pj')!;
    expect(c.note).toBeUndefined(); // 구간 행별 천 원: 행 합계 = 계상액
    const y = c.years[0]!;
    expect(y.before.map((x) => [x.fund, x.position, x.name, x.salary, x.period, x.rate, x.amount])).toEqual([
      ['현금-신규채용', '책임', '가상A', 60_000, '7.16~12.31 (5.5개월)', 30, 8_250],
      ['현금-신규채용', '선임', '가상B', 48_000, '7.16~12.31 (5.5개월)', 40, 8_800],
      ['현금-신규채용', '선임', '가상C', 53_000, '8.1~12.31 (5개월)', 35, 7_729],
    ]);
    expect(y.after.map((x) => [x.name, x.period, x.rate, x.amount])).toEqual([
      ['가상A', '7.16~9.30 (2.5개월)', 30, 3_750],
      ['가상A', '10.1~12.31 (3개월)', 50, 7_500],
      ['가상B', '7.16~12.31 (5.5개월)', 40, 8_800],
      ['가상C', '8.1~12.31 (5개월)', 35, 7_729],
    ]);
    expect([y.beforeTotal, y.afterTotal]).toEqual([24_779, 27_779]);
  });

  it('협약 기준이 없으면 없음, 셀별 반올림 과제는 안내', () => {
    expect(buildComparison(before(), computeReport(before()), 'pj')).toBeUndefined();
    const d = save(before({ roundingOverride: { unit: 1000, position: 'cell' } }));
    expect(buildComparison(d, computeReport(d), 'pj')!.note).toContain('행 지급액의 합과 다를 수 있음');
  });
});

describe('엑셀: 협약 양식 시트', () => {
  const NOW = new Date(2026, 10, 1, 9, 0);
  const read = (d: Dataset) => {
    const ex = buildExcelSheets(d, computeReport(d), NOW);
    const wb = XLSX.read(writeXlsx(XLSX, ex), { type: 'array' });
    const rows = (name: string) => XLSX.utils.sheet_to_json<(string | number | null)[]>(wb.Sheets[name]!, { header: 1, defval: null });
    return { ex, wb, rows };
  };

  it('시트 순서, 별지 제3호서식 값(다시 읽기) = 양식 함수 값, 각주·수신', () => {
    const d = changeA(save(before()));
    const { wb, rows } = read(d);
    expect(wb.SheetNames).toEqual(['계상표', '인원별', '검증결과', COMPARISON_SHEET, '별지3_RS-0000-0001', '정보']);
    const s = rows('별지3_RS-0000-0001');
    expect(s[0]![0]).toBe('영리기관의 현금 계상 인건비 관리 계획 및 현황');
    const total = s.find((x) => x[0] === '전체기간')!;
    expect(total.slice(2, 10)).toEqual([24_779, 27_779, 0, 0, 0, 0, 24_779, 27_779]);
    const y1 = s.find((x) => x[1] === '1년차')!;
    expect(y1.slice(2, 10)).toEqual([24_779, 27_779, 0, 0, 0, 0, 24_779, 27_779]);
    const flat = s.flat().filter((x) => typeof x === 'string');
    for (const n of FORM3_NOTES) expect(flat).toContain(n);
    expect(flat).toContain('가상전담기관의 장 귀하');
    expect(flat).toContain('가상A');
    expect(wb.Sheets['별지3_RS-0000-0001']!['!merges']!.length).toBeGreaterThan(5);
    const cmp = rows(COMPARISON_SHEET);
    const sums = cmp.filter((x) => x[0] === '합계');
    expect(sums.map((x) => [x[6], x[14]])).toEqual([[24_779, 27_779]]);
  });

  it('현물만 있는 과제는 서식에서 빼고 정보 시트에 적음, 협약 기준 없으면 비교 시트 없음', () => {
    const d = before();
    const inKind: Dataset = { ...d, assignments: d.assignments.map((x) => ({ ...x, fundSource: 'inKind' as const })) };
    const { wb, rows } = read(inKind);
    expect(wb.SheetNames).toEqual(['계상표', '인원별', '검증결과', '정보']);
    expect(rows('정보').find((x) => x[0] === '  서식에서 뺀 과제 (현물만)')![1]).toBe('가상 과제');
  });

  it('미완성이면 양식 시트도 맨 위 안내, 병합은 그만큼 아래로', () => {
    const d = changeA(save(before()));
    const broken: Dataset = { ...d, assignments: [...d.assignments, a('x', 'C', '2026-06', '2026-06', 10)] };
    const { wb, rows } = read(broken);
    for (const name of [COMPARISON_SHEET, '별지3_RS-0000-0001']) expect(rows(name)[0]![0]).toMatch(/^오류 \d+건이 있어 확정값이 아닙니다$/);
    expect(rows('별지3_RS-0000-0001')[2]![0]).toBe('영리기관의 현금 계상 인건비 관리 계획 및 현황');
    expect(wb.Sheets['별지3_RS-0000-0001']!['!merges']![0]).toEqual({ s: { r: 2, c: 0 }, e: { r: 2, c: 9 } });
  });

  it('회사명이 비어 있으면 제목 아래 안내, 있으면 없음', () => {
    const d = changeA(save(before()));
    const noName: Dataset = { ...d, company: { size: 'sme', specialistRegistered: false } };
    const notice = '※ 설정에서 회사명을 입력하세요 (연구개발기관명·연구책임자 소속이 빈칸)';
    expect(read(noName).rows('별지3_RS-0000-0001')[1]![0]).toBe(notice);
    expect(read(d).rows('별지3_RS-0000-0001').flat()).not.toContain(notice);
  });

  it('시트 이름: 금지 문자·31자·중복', () => {
    const used = new Set<string>();
    expect(uniqueSheetName('별지3_A/B:C', used)).toBe('별지3_A_B_C');
    expect(uniqueSheetName('별지3_A/B:C', used)).toBe('별지3_A_B_C(2)');
    expect(uniqueSheetName('x'.repeat(40), used)).toHaveLength(31);
  });
});
