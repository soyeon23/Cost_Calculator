/**
 * 엑셀 내보내기: 실제 xlsx 바이트를 만든 뒤 다시 읽어서 금액이 엔진 값과 같은지 확인.
 */
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { CURRENT_DATASET_VERSION } from '../../src/domain/migrate';
import type { Dataset } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { buildExcelSheets, writeXlsx } from '../../src/io/excel';
import { backupFileName } from '../../src/io/fileName';
import { createSampleDataset } from '../../src/sample/sampleData';
import { dataset, person, project, salary } from '../engine/fixtures';
import { appendixData, appendixScenario } from '../engine/capacityFixture';

const NOW = new Date(2026, 11, 21, 9, 5); // 2026-12-21 09:05 (현지 시각)

/** 내려받은 파일을 다시 읽어 시트별 행 배열로 */
function roundTrip(d: Dataset) {
  const r = computeReport(d);
  const ex = buildExcelSheets(d, r, NOW);
  const wb = XLSX.read(new Uint8Array(writeXlsx(XLSX, ex)), { type: 'array', cellNF: true });
  const rows = (name: string) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name]!, { header: 1, defval: null, raw: true });
  return { r, ex, wb, rows };
}
/** 머리글 행 이후를 {열이름: 값} 객체로 */
function records(rows: unknown[][], headerRow: number) {
  const header = rows[headerRow] as string[];
  return rows.slice(headerRow + 1).map((row) => Object.fromEntries(header.map((h, i) => [h, row[i] ?? null])) as Record<string, unknown>);
}
const sum = (xs: Record<string, unknown>[], k: string) => xs.reduce((s, x) => s + (x[k] as number), 0);

const complete = () =>
  dataset({
    persons: [
      person({ id: 'p1', name: '가나다', salaryByYear: { 2026: salary(37_000_000), 2027: salary(41_000_000) } }),
      person({ id: 'p2', name: '라마바', salaryByYear: { 2026: salary(29_333_333) } }),
    ],
    projects: [
      project({ id: 'A', code: 'RS-A', name: '과제 A', periods: [{ year: 1, start: '2026-04', end: '2026-12' }, { year: 2, start: '2027-01', end: '2027-12' }], laborCostCapByYear: { 1: 1e10, 2: 1e10 } }),
      project({ id: 'B', code: 'RS-B', name: '과제 B', periods: [{ year: 1, start: '2026-07', end: '2027-06' }], laborCostCapByYear: { 1: 1e10 } }),
    ],
    assignments: [
      { id: 'a1', personId: 'p1', projectId: 'A', role: 'PI', start: '2026-04', end: '2027-12', rate: 33.33, fundSource: 'inKind' },
      { id: 'a2', personId: 'p1', projectId: 'B', role: 'member', start: '2026-07', end: '2027-06', rate: 41.17, fundSource: 'inKind' },
      { id: 'a3', personId: 'p2', projectId: 'A', role: 'member', start: '2026-04', end: '2027-12', rate: 70, fundSource: 'cashNewHire' },
      { id: 'a4', personId: 'p2', projectId: 'B', role: 'member', start: '2026-07', end: '2027-06', rate: 12.5, fundSource: 'inKind' },
    ],
  });

describe('엑셀: 다시 읽은 금액 = 엔진 값', () => {
  it('시트 4개 + 현금 과제마다 별지 제3호서식(D43), 오류 없으면 안내 줄 없음, 파일 이름', () => {
    const { r, ex, wb } = roundTrip(complete());
    expect(r.isComplete).toBe(true);
    expect(wb.SheetNames).toEqual(['계상표', '인원별', '검증결과', '별지3_RS-A', '정보']); // 과제 B는 현물만 → 정보 시트에 안내
    expect(ex.fileName).toBe('rnd-cost-20261221-0905.xlsx');
    expect(ex.sheets.filter((s) => !s.name.startsWith('별지3_')).every((s) => s.headerRow === 0)).toBe(true);
    expect(backupFileName(NOW)).toBe('rnd-cost-backup-20261221-0905.json');
  });

  it('계상표: 인원 행·연차 소계·과제 합계·전체 합계가 엔진 값, 합계 = 현금 + 현물', () => {
    const { r, rows } = roundTrip(complete());
    const t = records(rows('계상표'), 0);
    const kind = (k: string) => t.filter((x) => x['구분'] === k);
    // 인원 행 = 엔진의 과제 × 연차 × 인원
    const expected = r.projects.flatMap((p) => p.byYear.flatMap((y) => y.byPerson.map((b) => [p.projectId, y.projectYear, b.personId, b.total] as const)));
    expect(kind('인원')).toHaveLength(expected.length);
    for (const row of t.filter((x) => x['구분'] !== '')) expect(row['합계']).toBe((row['현금'] as number) + (row['현물'] as number));
    const total = kind('전체 합계')[0]!;
    expect([total['현금'], total['현물'], total['합계']]).toEqual([r.total.cash, r.total.inKind, r.total.total]);
    for (const p of r.projects) {
      const code = p.projectId === 'A' ? 'RS-A' : 'RS-B';
      expect(kind('과제 합계').find((x) => x['과제번호'] === code)!['합계']).toBe(p.total.total);
      for (const y of p.byYear) {
        const sub = kind('연차 소계').find((x) => x['과제번호'] === code && x['연차'] === y.projectYear)!;
        expect([sub['현금'], sub['현물'], sub['합계']]).toEqual([y.total.cash, y.total.inKind, y.total.total]);
        const people = kind('인원').filter((x) => x['과제번호'] === code && x['연차'] === y.projectYear);
        expect(sum(people, '합계')).toBe(y.total.total); // 단순 합 = 엔진 소계
      }
    }
    expect(sum(kind('과제 합계'), '합계')).toBe(r.total.total);
    expect(sum(kind('인원'), '현금')).toBe(r.total.cash);
  });

  it('인원별: 같은 금액을 인원 → 과제 → 연차로, 인원 합계 = 엔진', () => {
    const { r, rows } = roundTrip(complete());
    const t = records(rows('인원별'), 0);
    for (const ps of r.persons) {
      const name = ps.personId === 'p1' ? '가나다' : '라마바';
      const mine = t.filter((x) => x['이름'] === name);
      expect(mine.find((x) => x['구분'] === '인원 합계')!['합계']).toBe(ps.total.total);
      expect(sum(mine.filter((x) => x['구분'] === '연차'), '합계')).toBe(ps.total.total);
      for (const bp of ps.byProject) {
        const sub = mine.find((x) => x['구분'] === '과제 소계' && x['과제명'] === (bp.projectId === 'A' ? '과제 A' : '과제 B'))!;
        expect([sub['현금'], sub['현물'], sub['합계']]).toEqual([bp.total.cash, bp.total.inKind, bp.total.total]);
      }
    }
    expect(t.at(-1)!['합계']).toBe(r.total.total);
    expect(sum(t.filter((x) => x['구분'] === '인원 합계'), '합계')).toBe(r.total.total);
  });

  it('금액 칸은 숫자(천 단위 쉼표 형식)라 엑셀에서 바로 계산 가능', () => {
    const { wb } = roundTrip(complete());
    const ws = wb.Sheets['계상표']!;
    const c = ws['J2']!; // 첫 인원 행 합계
    expect(c.t).toBe('n');
    expect(c.z).toBe('#,##0');
    expect(ws['A1']!.v).toBe('구분');
  });

  it('정보: 생성 일시·데이터 버전·프리셋 수치·완성 여부', () => {
    const { rows } = roundTrip(complete());
    const info = Object.fromEntries(rows('정보').slice(1).map((x) => [x[0], x[1]]));
    expect(info['생성 일시']).toBe('2026-12-21 09:05');
    expect(info['데이터 버전']).toBe(CURRENT_DATASET_VERSION);
    expect(info['완성 여부']).toBe('확정');
    expect(info['  월 참여율 합계 상한']).toBe('100%');
    expect(info['  금액 처리']).toBe('1,000원 미만 절사');
    // 과제별 계산 방식 (D37·D38): 설정이 없으면 한 달 · 프리셋 셀별
    expect(info['과제별 계산 방식']).toBeDefined();
    expect(info['  월 중 계산']).toBe('한 달');
    expect(info['  반올림']).toBe('1,000원 미만 절사 · 사람·연차 셀별 (프리셋)');
  });

  it('정보: 과제마다 중앙행정기관·전문기관 (D48)', () => {
    const { rows } = roundTrip(createSampleDataset());
    const info = rows('정보').filter((x) => ['  중앙행정기관', '  전문기관'].includes(x[0] as string)).map((x) => x[1]);
    expect(info).toEqual(['예시부', '가상산업기술진흥원', '예시부', '예시연구재단', '예시부', '샘플기술평가원']);
  });
});

describe('엑셀: 미완성', () => {
  it('모든 시트 맨 위 안내, 파일 이름 _미완성, 검증결과 = 엔진 목록 전체', () => {
    const d = createSampleDataset();
    const { r, ex, wb, rows } = roundTrip(d);
    expect(r.isComplete).toBe(false);
    expect(ex.fileName).toBe('rnd-cost-20261221-0905_미완성.xlsx');
    for (const name of wb.SheetNames) {
      const [first, ...others] = rows(name)[0]!;
      expect(first).toBe(`오류 ${r.errorCount}건이 있어 확정값이 아닙니다`);
      expect(others.every((x) => x === null)).toBe(true);
      expect(rows(name)[1]!.every((x) => x === null)).toBe(true);
    }
    const issues = records(rows('검증결과'), 2);
    expect(issues).toHaveLength(r.issues.length);
    expect(issues.filter((x) => x['수준'] === '오류')).toHaveLength(r.errorCount);
    expect(issues.filter((x) => x['수준'] === '경고')).toHaveLength(r.warningCount);
    expect(issues.filter((x) => x['수준'] === '참고')).toHaveLength(r.infoCount);
    expect(issues[0]!['수준']).toBe('오류');
    const t = records(rows('계상표'), 2);
    expect(t.find((x) => x['구분'] === '전체 합계')!['합계']).toBe(r.total.total);
    const info = Object.fromEntries(rows('정보').slice(3).map((x) => [x[0], x[1]]));
    expect(info['완성 여부']).toBe(`미완성 · 오류 ${r.errorCount}건`);
  });

  it('계상 제외 달이 있는 인원은 비고에 개월 수', () => {
    const d = createSampleDataset();
    const p = d.persons[0]!;
    d.persons[0] = { ...p, leaves: [{ start: '2027-06', end: '2027-07', type: '기타' }] };
    const { r, rows } = roundTrip(d);
    const n = r.excluded.filter((e) => e.personId === p.id && e.projectYear !== undefined).length;
    expect(n).toBeGreaterThan(0);
    const t = records(rows('계상표'), 2).filter((x) => x['이름'] === p.name && x['비고']);
    expect(t.reduce((s, x) => s + Number(/(\d+)개월/.exec(String(x['비고']))![1]), 0)).toBe(n);
  });
});

describe("추가 과제 여력 시트 (fix-batch-2 F5, D44)", () => {
  const scenario = appendixScenario({ targetCash: 15_000_000, targetInKind: 12_000_000, newHire: { monthlyPay: 3_500_000, hireDate: '2027-01-01', count: 1 }, raise: { rate: 5, target: 'all' } });

  it('가상 과제가 없으면 시트 없음', () => {
    const { wb } = roundTrip(appendixData());
    expect(wb.SheetNames.some((n) => n.startsWith('추가 과제 여력'))).toBe(false);
  });

  it("참여율 미정: '미정 없는 인원만 합계' 줄과 '미정 포함' (D58)", () => {
    const base = appendixData();
    const undecided = { ...base.assignments.find((a) => a.id === 'aD')!, id: 'aD2', projectId: 'PB2', rate: null };
    const { rows } = roundTrip({ ...base, assignments: [...base.assignments, undecided], capacityScenarios: [{ ...scenario, targetInKind: 15_000_000 }] });
    const x = rows('추가 과제 여력_2027 신규 가상 과제(검토)');
    const row = (label: string) => x.find((y) => y[0] === label)!;
    expect(row('최대 편성 가능 인건비').slice(1, 4)).toEqual([9_000_000, 12_720_000, 21_720_000]);
    expect(row('미정 없는 인원만 합계').slice(1, 4)).toEqual([9_000_000, 8_400_000, 17_400_000]);
    expect(row('미정 없는 인원만 합계')[4]).toContain('미정 포함 1명');
    expect(row('가상D')[1]).toBe('연구원 · 미정 포함');
    expect(x.some((y) => y[0] === '  참여율 미정 포함 1명 (0%로 보고 계산)')).toBe(true);
  });

  it('가상 과제마다 시트 1개(정보 앞), 다시 읽은 값 = 엔진 값 (부록 예시)', () => {
    const d = { ...appendixData(), capacityScenarios: [scenario, { ...scenario, id: 'cs2', name: '두 번째 검토' }] };
    const { wb, rows, r } = roundTrip(d);
    expect(wb.SheetNames.slice(-3)).toEqual(['추가 과제 여력_2027 신규 가상 과제(검토)', '추가 과제 여력_두 번째 검토', '정보']);
    const x = rows('추가 과제 여력_2027 신규 가상 과제(검토)');
    const row = (label: string) => x.find((y) => y[0] === label)!;
    expect(row('최대 편성 가능 인건비').slice(1, 4)).toEqual([9_000_000, 12_720_000, 21_720_000]);
    expect(row('현금').slice(1, 5)).toEqual([15_000_000, 9_000_000, 6_000_000, '부족']);
    expect(row('현물').slice(1, 5)).toEqual([12_000_000, 12_720_000, 720_000, '남음']);
    expect(row('가상B').slice(0, 11)).toEqual(['가상B', '선임연구원', 2, '20%', '20%', '20%', '50%', '50%', '50%', 8_400_000, '현물']);
    expect(row('가상C')[3]).toBe('[3책5공]');
    expect(row('월별 여력').slice(3, 10)).toEqual([1_520_000, 1_520_000, 1_520_000, 5_720_000, 5_720_000, 5_720_000, 21_720_000]);
    expect(row('입사 전').slice(0, 3)).toEqual(['입사 전', '1명', '가상E(3개월)']);
    expect(x.some((y) => y[0] === '  현금 부족을 메우는 필요 인원: 1명 (올림)')).toBe(true);
    expect(row('연봉 인상 5% (전체) 늘어나는 금액').slice(1, 4)).toEqual([450_000, 636_000, 1_086_000]);
    expect(row('가정 반영 (신규 채용 1명 · 연봉 인상 5%)').slice(1, 4)).toEqual([30_450_000, 13_356_000, 43_806_000]);
    // 필요 인상률 (D56): 현금 9,000,000 → 15,000,000 = 66.67% (가상E 36,000,000 → 60,001,200)
    expect(row('목표를 채우는 최소 인상률').slice(1, 4)).toEqual([6_000_000, 15_000_300, '66.67%']);
    expect(row('  가상E').slice(1, 4)).toEqual([36_000_000, 60_001_200, 24_001_200]);
    expect(x.some((y) => y[0] === '인상해도 추가 가능 금액 없음: 가상A, 가상C')).toBe(true);
    // 금액 칸은 숫자 형식, 실제 계상표 합계는 가상 과제와 무관
    const ws = wb.Sheets['추가 과제 여력_2027 신규 가상 과제(검토)']!;
    const cellOf = (rIdx: number, c: number) => ws[XLSX.utils.encode_cell({ r: rIdx, c })];
    expect(cellOf(x.indexOf(row('최대 편성 가능 인건비')), 3).z).toBe('#,##0');
    expect(r.total).toEqual(computeReport(appendixData()).total);
  });
});
