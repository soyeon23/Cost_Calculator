/**
 * 이름표 (단계 C 공통 원칙, D38·D40): 기본값과 같으면 숨기고, 다르면 '항목: 값'으로 표시.
 * 줄임 표기 없이 뜻이 바로 읽히는 글자로 쓴다.
 */
import type { Assignment, Person, Project } from '../../domain/types';
import { fundAdjustList } from '../../engine/fundAdjust';
import { FUND_SOURCE_LABEL } from '../../engine/suggest';
import { projectSpan } from './model';

export interface Tag {
  /** 항목 이름 (예: '역할') */
  label: string;
  /** 값 (예: '연구책임자') */
  value: string;
}

export const tagText = (t: Tag) => `${t.label}: ${t.value}`;

/** 기간 표시: 줄이지 않고 시작~끝을 모두 씀 (예: 2027-03~2027-06, 2026-07-16~2026-12-31) */
export const fullRange = (r: { start: string; end: string }) => (r.start === r.end ? r.start : `${r.start}~${r.end}`);

/** 배정 이름표. 기본값 = 과제 전체 기간 · 참여연구원 · 현물 */
export function assignmentTags(a: Assignment, pj: Project): Tag[] {
  const span = projectSpan(pj);
  const tags: Tag[] = [];
  // 연차 칸에서 만든 배정은 '1차'로 표시하므로 그 연차 전체면 기간을 숨김 (D53)
  const usual = a.autoYear === undefined ? span : pj.periods.find((x) => x.year === a.autoYear);
  if (a.start !== usual?.start || a.end !== usual?.end) tags.push({ label: '기간', value: fullRange(a) });
  if (a.role === 'PI') tags.push({ label: '역할', value: '연구책임자' });
  if (a.fundSource !== 'inKind') tags.push({ label: '재원', value: FUND_SOURCE_LABEL[a.fundSource] });
  return tags;
}

const PARTIAL = { daily: '일할', half: '반월', full: '한 달' } as const;
const POSITION = { cell: '사람·연차 셀별', row: '구간 행별', month: '월별' } as const;

/**
 * 과제 이름표. 값이 저장돼 있지 않은 상태(= 이전 데이터와 같은 계산)를 기본으로 보고 숨김.
 * 새 과제는 일할 · 천 원 구간 행별이 저장되므로 그 두 이름표가 보인다 (D38).
 */
export function projectTags(pj: Project, persons: readonly Person[]): Tag[] {
  const tags: Tag[] = [];
  if (pj.partialMonth && pj.partialMonth !== 'full') tags.push({ label: '월 중 계산', value: PARTIAL[pj.partialMonth] });
  if (pj.roundingOverride) {
    tags.push({ label: '반올림', value: `${pj.roundingOverride.unit === 1000 ? '천 원' : '원'} · ${POSITION[pj.roundingOverride.position]}${pj.roundingOverride.mode === 'round' ? ' · 반올림' : ''}` });
  }
  if (pj.costMethod === 'finalRate') {
    tags.push({ label: '표기', value: '최종 참여율' });
    for (const [year, adj] of Object.entries(pj.finalRateAdjust ?? {})) {
      tags.push({ label: '끝자리 조정', value: `${year}차년도 ${persons.find((p) => p.id === adj.personId)?.name ?? '(없는 인력)'}` });
    }
    tags.push(...fundAdjustTags(pj, persons));
  }
  return tags;
}

/** 현금·현물별 끝자리 조정 인원 (D96). 급여 정산을 꺼도 보임 */
export const fundAdjustTags = (pj: Project, persons: readonly Person[]): Tag[] =>
  pj.costMethod !== 'finalRate' ? [] : fundAdjustList(pj.fundAdjust).map((x) => ({ label: '끝자리 조정', value: `${x.year}차년도 ${x.kind === 'cash' ? '현금' : '현물'} ${persons.find((p) => p.id === x.personId)?.name ?? '(없는 인력)'}` }));

/** 인력 이름표: 퇴사일, 휴직(유형 · 기간) */
export function personTags(p: Person): Tag[] {
  const tags: Tag[] = [];
  if (p.resignDate) tags.push({ label: '퇴사', value: p.resignDate });
  for (const l of p.leaves) tags.push({ label: '휴직', value: `${l.type} ${fullRange(l)}` });
  return tags;
}
