/**
 * 사람 × 과제의 지급구분(현금/현물) (수정 묶음 5, D77·D78). 순수 함수.
 * - 같은 사람·같은 과제는 배정이 몇 줄이어도 재원이 하나다. 과제가 다르면 달라도 된다.
 * - 신규 과제 검토의 기본값은 회사 관행(임원 현물, 그 밖은 현금)에 따른 제안일 뿐이고 규정이 아니다.
 */
import type { Assignment, CompanySettings, Dataset, FundSource, Person, Project } from '../domain/types';
import { mainFundSource } from './pairRate';
import { cashSourceFor } from './suggest';

export type FundKind = 'cash' | 'inKind';

/** 설정 '현물 우선 직급'의 기본값 (관행. 규정 수치 아님) */
export const DEFAULT_IN_KIND_POSITIONS: readonly string[] = ['대표', '사장', '부사장', '전무', '상무', '이사', '연구소장'];

export const inKindPositions = (c: Pick<CompanySettings, 'inKindPositions'>): readonly string[] => c.inKindPositions ?? DEFAULT_IN_KIND_POSITIONS;

const tight = (t: string) => t.replace(/\s+/g, '');

/** 목록의 직급이거나 목록의 직급을 이어 붙인 직급('대표이사' = 대표 + 이사). 일부만 겹치는 직급('이사보')은 아님 */
export function isInKindPosition(position: string, list: readonly string[]): boolean {
  const words = list.map(tight).filter(Boolean);
  const fits = (rest: string): boolean => rest === '' || words.some((w) => rest.startsWith(w) && fits(rest.slice(w.length)));
  const t = tight(position);
  return t !== '' && fits(t);
}

/** 지급구분 제안과 이유: 직급 → (직급이 없으면) 기존 과제 → 현물. 불참(0%) 배정은 보지 않음 */
export function suggestFundKind(d: Pick<Dataset, 'company' | 'assignments'>, p: Pick<Person, 'id' | 'position'>): { kind: FundKind; why: string } {
  const position = p.position.trim();
  if (position !== '') {
    return isInKindPosition(position, inKindPositions(d.company)) ? { kind: 'inKind', why: `직급 '${position}': 현물 우선 직급` } : { kind: 'cash', why: `직급 '${position}': 현물 우선 직급 아님` };
  }
  const mine = d.assignments.filter((a) => a.personId === p.id && a.rate !== 0);
  if (mine.length === 0) return { kind: 'inKind', why: '직급·기존 과제 없음' };
  return mine.some((a) => a.fundSource !== 'inKind') ? { kind: 'cash', why: '직급 없음 · 기존 과제에 현금 있음' } : { kind: 'inKind', why: '직급 없음 · 기존 과제가 모두 현물' };
}

/** 신규 과제 검토에서 고른 지급구분 → 저장할 재원. 현금은 신규채용 요건에 맞으면 현금-신규채용, 아니면 현금-전문연구사업자(신고한 회사만). 근거가 없으면 현물 */
export function reviewFundSource(person: Person, project: Project, company: CompanySettings, kind: FundKind): FundSource {
  if (kind === 'inKind') return 'inKind';
  const cash = cashSourceFor(person, project, company);
  return cash === 'cashMinistry' ? 'inKind' : cash;
}

/** 전문연구사업자로 신고했는데 '현금-중앙행정기관 인정'으로 저장된 배정 (검증 참고 SPECIALIST_AVAILABLE, D79). 신고하지 않았으면 없음 */
export const specialistCandidates = (d: Pick<Dataset, 'company' | 'assignments'>): Assignment[] => (d.company.specialistRegistered ? d.assignments.filter((a) => a.fundSource === 'cashMinistry') : []);

/** [일괄 변경]: 위 배정을 모두 현금-전문연구사업자로. 바꿀 것이 없으면 목록 그대로 */
export function toSpecialist(d: Pick<Dataset, 'company' | 'assignments'>): Assignment[] {
  const ids = new Set(specialistCandidates(d).map((a) => a.id));
  return ids.size === 0 ? d.assignments : d.assignments.map((a) => (ids.has(a.id) ? { ...a, fundSource: 'cashSpecialist' as const } : a));
}

/** 재원이 둘 이상인 사람 × 과제의 배정 묶음 (과제·사람이 처음 나온 순서) */
export function mixedFundPairs(assignments: readonly Assignment[]): Assignment[][] {
  const pairs = new Map<string, Assignment[]>();
  for (const a of assignments) {
    const key = JSON.stringify([a.personId, a.projectId]);
    pairs.set(key, [...(pairs.get(key) ?? []), a]);
  }
  return [...pairs.values()].filter((rows) => rows.some((a) => a.fundSource !== rows[0]!.fundSource));
}

/** [하나로 맞추기]: 참여 일수가 가장 긴 재원으로. 이미 하나면 목록 그대로 */
export function unifyFund(d: Pick<Dataset, 'assignments'>, personId: string, projectId: string): Assignment[] {
  const mine = (a: Assignment) => a.personId === personId && a.projectId === projectId;
  const rows = d.assignments.filter(mine);
  if (rows.every((a) => a.fundSource === rows[0]!.fundSource)) return d.assignments;
  const fundSource = mainFundSource(rows);
  return d.assignments.map((a) => (mine(a) && a.fundSource !== fundSource ? { ...a, fundSource } : a));
}
