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
