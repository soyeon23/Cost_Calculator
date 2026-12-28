/**
 * JSON 백업 가져오기 파싱 (순수 함수). 어떤 입력에도 예외를 던지지 않고 결과 객체를 반환한다.
 */
import type { Dataset } from '../domain/types';
import { datasetSchema } from '../domain/schema';
import { migrateDataset } from '../domain/migrate';
import { fundAdjustList } from '../engine/fundAdjust';
import { DEFAULT_PRESET } from '../rules';

/** migratedFrom: 이전 버전 데이터를 자동 변환했으면 원래 버전 */
export type ParseResult = { ok: true; data: Dataset; migratedFrom?: number; notes?: string[] } | { ok: false; errors: string[] };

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
  dup('외부 참여 과제', data.externalParticipations.map((x) => x.id));

  for (const p of data.projects) {
    const years = new Set(p.periods.map((period) => period.year));
    for (const key of Object.keys(p.laborCostCapByYear ?? {})) {
      if (!years.has(Number(key))) errors.push(`과제 ${p.id}: 연차별 한도에 없는 연차 (${key}차년도)`);
    }
    for (const key of Object.keys(p.laborCostAgreedByYear ?? {})) {
      if (!years.has(Number(key))) errors.push(`과제 ${p.id}: 협약 인건비에 없는 연차 (${key}차년도)`);
    }
    for (const s of p.stages ?? []) {
      for (let y = s.fromYear; y <= s.toYear; y++) {
        if (!years.has(y)) errors.push(`과제 ${p.id}: 단계 '${s.name}'에 없는 연차 (${y}차년도)`);
      }
    }
    // 협약 기준은 저장 시점의 고정값이라 인력 참조를 검사하지 않음 (퇴사·삭제된 인력도 남아 있어야 함)
    const snapIds = (p.agreements ?? []).map((a) => a.id);
    if (new Set(snapIds).size !== snapIds.length) errors.push(`과제 ${p.id}: 협약 기준 id 중복`);
  }

  const personIds = new Set(data.persons.map((p) => p.id));
  const projectIds = new Set(data.projects.map((p) => p.id));
  for (const a of data.assignments) {
    if (!personIds.has(a.personId)) errors.push(`배정 ${a.id}: 존재하지 않는 인력 참조 (${a.personId})`);
    if (!projectIds.has(a.projectId)) errors.push(`배정 ${a.id}: 존재하지 않는 과제 참조 (${a.projectId})`);
  }
  for (const p of data.projects) {
    for (const [year, adj] of Object.entries(p.finalRateAdjust ?? {})) {
      if (!personIds.has(adj.personId)) errors.push(`과제 ${p.id}: ${year}차년도 끝자리 조정 인원이 없음 (${adj.personId})`);
    }
    for (const x of fundAdjustList(p.fundAdjust)) {
      if (!personIds.has(x.personId)) errors.push(`과제 ${p.id}: ${x.year}차년도 ${x.kind === 'cash' ? '현금' : '현물'} 끝자리 조정 인원이 없음 (${x.personId})`);
    }
  }
  for (const x of data.externalParticipations) {
    if (!personIds.has(x.personId)) errors.push(`외부 참여 과제 ${x.id}: 존재하지 않는 인력 참조 (${x.personId})`);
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
  const { value, migratedFrom, notes } = migrateDataset(json);
  const result = datasetSchema.safeParse(value);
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

  // 프리셋의 선택 항목(최종 참여율 자릿수 D39, 연구수당 비율 D40)이 없으면 기본 프리셋 값으로 채움 (계산 결과는 같음)
  const data: Dataset = {
    ...result.data,
    presets: result.data.presets.map((p) => ({
      ...p,
      finalRateRounding: p.finalRateRounding ?? DEFAULT_PRESET.finalRateRounding!,
      researchAllowanceRate: p.researchAllowanceRate ?? DEFAULT_PRESET.researchAllowanceRate!,
    })),
  };
  return migratedFrom === undefined ? { ok: true, data } : { ok: true, data, migratedFrom, ...(notes ? { notes } : {}) };
}

export function serializeBackup(data: Dataset): string {
  return JSON.stringify(data, null, 2);
}
