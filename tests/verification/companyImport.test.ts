/**
 * 가상컴퍼니 34명을 가져오기 양식으로 옮긴 파일(company-import.xlsx)을 엑셀 가져오기로 읽은 결과가
 * 기존 JSON(company.json)으로 불러온 결과와 완전히 같은지.
 * company-import.xlsx는 node scripts/make-import-template.mjs --from tests/verification/company.json --out tests/verification/company-import.xlsx 로 만든다.
 */
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { computeReport, type CostReport } from '../../src/engine/report';
import { parseBackupValue } from '../../src/io/backup';
import { importExcel } from '../../src/io/excelImport';
import companyJson from './company.json';
import importB64 from './company-import.xlsx?inline';
import { legacyCounts } from './legacyCodes';

const fromJson = parseBackupValue(companyJson);
if (!fromJson.ok) throw new Error(fromJson.errors.join());
const fromExcel = importExcel(XLSX, Uint8Array.from(atob(importB64.slice(importB64.indexOf(',') + 1)), (c) => c.charCodeAt(0)));
if (!fromExcel.ok) throw new Error(JSON.stringify(fromExcel.errors, null, 1));

// company-import.xlsx는 '전담기관'·'연차별 한도' 열이 있는 이전 양식 그대로 둔다(이전 파일도 계속 읽히는지 확인).
// 그 양식에 없던 중앙행정기관(D48)만 JSON 쪽에서 빼고 비교한다.
const a: Dataset = { ...fromJson.data, projects: fromJson.data.projects.map(({ ministry: _m, ...p }) => p) };
const b = fromExcel.dataset;

/** id를 사람이 보는 이름(인력 이름, 과제번호, 배정·외부 과제는 순서)으로 바꿔 비교 가능하게 */
function namer(d: Dataset) {
  const person = new Map(d.persons.map((p) => [p.id, `인력:${p.name}`]));
  const project = new Map(d.projects.map((p) => [p.id, `과제:${p.code}`]));
  const assignment = new Map(d.assignments.map((x, i) => [x.id, `배정#${i + 1}`]));
  const external = new Map(d.externalParticipations.map((x, i) => [x.id, `외부#${i + 1}`]));
  const all = new Map<string, string>([...person, ...project, ...assignment, ...external]);
  const rename = (v: unknown): unknown => {
    if (typeof v === 'string') return all.get(v) ?? v;
    if (typeof v === 'bigint') return `${v}n`;
    if (Array.isArray(v)) return v.map(rename);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'id' ? undefined : rename(x)]));
    return v;
  };
  return rename;
}
const na = namer(a);
const nb = namer(b);

describe('가상컴퍼니: 엑셀 가져오기 = JSON 불러오기', () => {
  it('미리보기 건수', () => {
    expect(fromExcel.preview).toEqual({ persons: 34, projects: 5, assignments: 57, leaves: 2, externals: 3, salaryRecords: 65, noSalaryPersons: 0, noInsurancePersons: 0 });
  });

  it('회사명·사업명(가상)도 엑셀로 옮겨짐', () => {
    expect(b.company).toEqual({ size: 'sme', specialistRegistered: false, name: '주식회사 가상컴퍼니' });
    expect(b.projects.map((p) => p.businessName)).toEqual(['가상 제조AI 기술개발 사업', '가상 자율제조 기술개발 사업', '가상 산업AI 경량화 기술개발 사업', '가상 산업안전 기술실증 사업', '가상 AX 전환 바우처 사업']);
  });

  it('중앙행정기관은 가상 이름(JSON), 전문기관은 이전 양식의 전담기관 열에서 읽음', () => {
    expect(new Set(fromJson.data.projects.map((p) => p.ministry))).toEqual(new Set(['가상부']));
    expect(b.projects.map((p) => p.agency)).toEqual(a.projects.map((p) => p.agency));
  });

  it('데이터 내용이 같음 (id만 다름)', () => {
    expect(nb(b)).toEqual(na(a));
  });

  describe('계산·검증 결과가 완전히 같음', () => {
    const ra = computeReport(a);
    const rb = computeReport(b);
    const keys: (keyof CostReport)[] = ['isComplete', 'errorCount', 'warningCount', 'infoCount', 'total', 'projects', 'persons', 'cells', 'issues', 'excluded', 'personMonths'];
    it.each(keys)('%s', (k) => {
      expect(nb(rb[k])).toEqual(na(ra[k]));
    });
    it('예상값과 맞춘 숫자 그대로', () => {
      const c = legacyCounts(rb.issues);
      expect([rb.total.total, c.errorCount, c.warningCount, c.infoCount, rb.cells.length]).toEqual([2_239_691_000, 15, 19, 4, 93]);
    });
  });
});
