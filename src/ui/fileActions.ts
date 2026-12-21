/** 백업·엑셀 내려받기 (브라우저 안에서 파일을 만들어 바로 저장, 서버 전송 없음) */
import type { Dataset } from '../domain/types';
import { computeReport } from '../engine/report';
import { serializeBackup } from '../io/backup';
import { downloadBlob, JSON_TYPE, XLSX_TYPE } from '../io/download';
import { buildExcelSheets, writeXlsx } from '../io/excel';
import { backupFileName } from '../io/fileName';

export function downloadBackup(d: Dataset): string {
  const name = backupFileName(new Date());
  downloadBlob(serializeBackup(d), JSON_TYPE, name);
  return name;
}

/** SheetJS는 누를 때만 불러온다 (같은 출처의 별도 파일, 외부 CDN 아님) */
export async function downloadExcel(d: Dataset): Promise<string> {
  const XLSX = await import('xlsx');
  const ex = buildExcelSheets(d, computeReport(d), new Date());
  downloadBlob(writeXlsx(XLSX, ex), XLSX_TYPE, ex.fileName);
  return ex.fileName;
}
