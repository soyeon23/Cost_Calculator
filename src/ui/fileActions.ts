/** 백업·엑셀 내려받기 (브라우저 안에서 파일을 만들어 바로 저장, 서버 전송 없음) */
import type { CompanySettings, Dataset } from '../domain/types';
import { serializeBackup } from '../io/backup';
import { downloadBlob, JSON_TYPE, XLSX_TYPE } from '../io/download';
import { writeXlsx } from '../io/excel';
import { importExcel, type ImportResult } from '../io/excelImport';
import { backupFileName } from '../io/fileName';
import { buildExport, type ExportOptions } from '../io/rateExcel';

export function downloadBackup(d: Dataset): string {
  const name = backupFileName(new Date());
  downloadBlob(serializeBackup(d), JSON_TYPE, name);
  return name;
}

/** SheetJS는 누를 때만 불러온다 (같은 출처의 별도 파일, 외부 CDN 아님) */
export async function downloadExcel(d: Dataset, options: ExportOptions): Promise<string> {
  const XLSX = await import('xlsx');
  const ex = buildExport(d, new Date(), options);
  downloadBlob(writeXlsx(XLSX, ex), XLSX_TYPE, ex.fileName);
  return ex.fileName;
}

/** 가져오기 파일 크기 상한 (브라우저가 멈추지 않도록) */
export const IMPORT_MAX_BYTES = 20 * 1024 * 1024;

/** 엑셀 가져오기: 파일을 브라우저 메모리에서만 읽는다 (전송 없음) */
export async function readExcelImport(file: File, current: CompanySettings): Promise<ImportResult> {
  if (file.size > IMPORT_MAX_BYTES) return { ok: false, errors: [{ sheet: '(파일)', reason: `파일이 너무 큼 (최대 ${IMPORT_MAX_BYTES / 1024 / 1024}MB)` }] };
  const [XLSX, buf] = await Promise.all([import('xlsx'), file.arrayBuffer()]);
  return importExcel(XLSX, buf, current);
}

/** 양식 파일 주소 (같은 출처의 정적 파일) */
export const IMPORT_TEMPLATE_URL = `${import.meta.env.BASE_URL}templates/import-template.xlsx`;
