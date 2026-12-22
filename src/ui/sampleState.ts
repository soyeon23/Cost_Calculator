/**
 * 예시 데이터 안내 (C1, D40): 저장 표시 없이 데이터만 보고 판단한다 (새로고침해도 같음, 백업 파일에 표시가 남지 않음).
 * - 예시를 보는 중: 과제가 있고, 모든 인력·과제·배정·외부 과제의 id가 예시 데이터의 것('sample-'로 시작)
 *   → 직접 과제·연구원을 추가하면 안내가 사라짐
 * - 고친 것이 없음: 예시 원본과 내용이 같음 (키 순서 무시)
 */
import type { Dataset } from '../domain/types';
import { createSampleDataset } from '../sample/sampleData';

const SAMPLE_PREFIX = 'sample-';

export function isSampleView(d: Dataset): boolean {
  if (d.projects.length === 0) return false;
  const ids = [...d.persons, ...d.projects, ...d.assignments, ...d.externalParticipations].map((x) => x.id);
  return ids.every((id) => id.startsWith(SAMPLE_PREFIX));
}

/** 키 순서와 관계없는 비교용 문자열 */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v);
}

export const isUnmodifiedSample = (d: Dataset) => canonical(d) === canonical(createSampleDataset());
