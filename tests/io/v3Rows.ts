/** 가져오기 테스트의 행은 이전 양식(v3)의 열 순서로 적혀 있다. 지금 양식의 같은 머리글 자리로 옮긴다 (나머지 시트는 순서가 같음) */
import { IMPORT_TEMPLATE } from '../../src/io/excelImport';

const V3_ORDER: Record<string, string[]> = {
  인력: ['name', 'position', 'hireDate', 'resignDate'],
  배정: ['name', 'code', 'rate', 'start', 'end', 'role', 'fundSource'],
};

export function fromV3(sheet: string, rows: unknown[][]): unknown[][] {
  const keys = V3_ORDER[sheet];
  if (!keys) return rows;
  const columns = IMPORT_TEMPLATE.sheets.find((s) => s.name === sheet)!.columns;
  return rows.map((r) => columns.map((c) => (keys.includes(c.key) ? (r[keys.indexOf(c.key)] ?? null) : null)));
}
