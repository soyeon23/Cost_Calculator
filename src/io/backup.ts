/**
 * JSON 백업 가져오기 파싱 (순수 함수). 어떤 입력에도 예외를 던지지 않고 결과 객체를 반환한다.
 */
import type { Dataset } from '../domain/types';
import { datasetSchema } from '../domain/schema';

export type ParseResult = { ok: true; data: Dataset } | { ok: false; errors: string[] };

const MAX_ERRORS = 20;

function formatPath(path: readonly PropertyKey[]): string {
  if (path.length === 0) return '(최상위)';
  return path.map((p) => (typeof p === 'number' ? `[${p}]` : `.${String(p)}`)).join('').replace(/^\./, '');
}

function checkReferences(data: Dataset): string[] {
  const errors: string[] = [];
  const dup = (label: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) errors.push(`${label} id 중복: ${id}`);
      seen.add(id);
    }
  };
  dup('인력', data.persons.map((p) => p.id));
  dup('과제', data.projects.map((p) => p.id));
  dup('배정', data.assignments.map((a) => a.id));
  dup('프리셋', data.presets.map((p) => p.id));

  for (const p of data.projects) {
    const years = new Set(p.periods.map((period) => period.year));
    for (const key of Object.keys(p.laborCostCapByYear ?? {})) {
      if (!years.has(Number(key))) errors.push(`과제 ${p.id}: 연차별 한도에 없는 연차 (${key}차년도)`);
    }
  }

  const personIds = new Set(data.persons.map((p) => p.id));
  const projectIds = new Set(data.projects.map((p) => p.id));
  for (const a of data.assignments) {
    if (!personIds.has(a.personId)) errors.push(`배정 ${a.id}: 존재하지 않는 인력 참조 (${a.personId})`);
    if (!projectIds.has(a.projectId)) errors.push(`배정 ${a.id}: 존재하지 않는 과제 참조 (${a.projectId})`);
  }
  return errors;
}

export function parseBackupJson(text: string): ParseResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['JSON 형식이 올바르지 않습니다. 파일이 손상되었거나 백업 파일이 아닙니다.'] };
  }
  return parseBackupValue(json);
}

/** 이미 파싱된 값(IndexedDB 저장값 등)을 검증. 예외를 던지지 않는다 */
export function parseBackupValue(json: unknown): ParseResult {
  const result = datasetSchema.safeParse(json);
  if (!result.success) {
    const errors = result.error.issues
      .slice(0, MAX_ERRORS)
      .map((issue) => `${formatPath(issue.path)}: ${issue.message}`);
    if (result.error.issues.length > MAX_ERRORS) {
      errors.push(`외 ${result.error.issues.length - MAX_ERRORS}건의 오류`);
    }
    return { ok: false, errors: ['백업 데이터 형식 오류', ...errors] };
  }

  const refErrors = checkReferences(result.data);
  if (refErrors.length > 0) return { ok: false, errors: ['백업 데이터 참조 오류', ...refErrors] };

  return { ok: true, data: result.data };
}

export function serializeBackup(data: Dataset): string {
  return JSON.stringify(data, null, 2);
}
