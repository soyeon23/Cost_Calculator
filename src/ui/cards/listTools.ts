/**
 * 계산기 목록 도구 (C6~C9, D40): 통합 검색 · 상태별 인원 수 · 과제 거르기 · 정렬. 순수 함수.
 */
import type { Dataset, Person } from '../../domain/types';
import type { CostReport } from '../../engine/report';
import { FUND_SOURCE_LABEL } from '../../engine/suggest';
import type { EmploymentStatus, PersonStatus, RateSummary } from './model';

export const EMPLOYMENT_ORDER: EmploymentStatus[] = ['참여 중', '대기', '미배정', '휴직', '퇴사'];

export type SortKey = 'problem' | 'name' | 'cost' | 'rate';
export const SORT_LABEL: Record<SortKey, string> = { problem: '문제 우선', name: '이름순', cost: '인건비순', rate: '참여율순' };

/** 상태별 인원 수 (이번 달 기준, 겹치지 않음) */
export function employmentCounts(statuses: readonly EmploymentStatus[]): { total: number } & Record<EmploymentStatus, number> {
  const out = { total: statuses.length, '참여 중': 0, 대기: 0, 미배정: 0, 휴직: 0, 퇴사: 0 };
  for (const s of statuses) out[s]++;
  return out;
}

/**
 * 한 검색창: 이름 · 직급 · 과제명 · 과제번호 · 역할(연구책임자·참여연구원) · 재원 · 상태(재직·참여 상태, 오류·경고 문구).
 * 띄어 쓴 낱말은 모두 맞아야 함(AND). 대소문자 무시.
 */
export function matchesQuery(d: Dataset, p: Person, status: PersonStatus, employment: EmploymentStatus, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const mine = d.assignments.filter((a) => a.personId === p.id);
  const projects = d.projects.filter((pj) => mine.some((a) => a.projectId === pj.id));
  const hay = [
    p.name,
    p.position,
    ...projects.flatMap((pj) => [pj.name, pj.code]),
    ...d.externalParticipations.filter((x) => x.personId === p.id).flatMap((x) => [x.title, x.organization, '외부 참여 과제']),
    ...mine.map((a) => (a.role === 'PI' ? '연구책임자 책임자' : '참여연구원')),
    ...mine.map((a) => FUND_SOURCE_LABEL[a.fundSource]),
    employment,
    status.text,
    ...status.reasons.map((r) => r.text),
    status.level === 'error' ? '오류 확인 필요' : status.level === 'warning' ? '경고 확인 필요' : '정상',
  ]
    .join('\n')
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** 과제 거르기: 그 과제에 배정이 있는 사람 */
export const inProject = (d: Dataset, personId: string, projectId: string) => d.assignments.some((a) => a.personId === personId && a.projectId === projectId);

export interface SortableItem {
  person: Person;
  status: PersonStatus;
  rate: RateSummary;
  idle: boolean;
  /** '문제 우선'에서 같은 수준 안의 순서 (사유 심각도) */
  reasonRank: number;
  /** 등록 순서 */
  index: number;
}

const LEVEL = { error: 0, warning: 1, none: 2 } as const;

/** 정렬. 배정 없음은 어느 정렬이든 맨 아래. 같은 값은 등록 순 */
export function sortItems<T extends SortableItem>(items: readonly T[], key: SortKey, r: CostReport): T[] {
  const cost = (x: T) => r.persons.find((p) => p.personId === x.person.id)?.total.total ?? 0;
  const cmp: Record<SortKey, (a: T, b: T) => number> = {
    problem: (a, b) => LEVEL[a.status.level ?? 'none'] - LEVEL[b.status.level ?? 'none'] || a.reasonRank - b.reasonRank,
    name: (a, b) => a.person.name.localeCompare(b.person.name, 'ko'),
    cost: (a, b) => cost(b) - cost(a),
    rate: (a, b) => b.rate.maxBp - a.rate.maxBp,
  };
  return [...items].sort((a, b) => Number(a.idle) - Number(b.idle) || cmp[key](a, b) || a.index - b.index);
}
