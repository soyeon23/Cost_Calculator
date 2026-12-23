/**
 * 재직·참여 상태 (D35, 수정 묶음 2에서 화면 '기준' 기간에 맞춤 — D59). 순수 함수, 이번 달은 화면에서 받는다.
 *
 * 보는 기간 (statusScope)
 * - 이번 달이 들어 있는 연도·연차(기본): 이번 달만. 다른 연도·연차와 '전체 기간': 그 기간 전체(한 달이라도 해당하면 그 상태).
 * 상태 (겹치지 않음, 앞의 것이 우선). 고른 과제만이 아니라 모든 과제와 외부 참여 과제를 본다.
 * - 퇴사: 그 기간 전체가 퇴사월 다음 달 이후
 * - 참여 중: 재직하고 휴직이 아닌 달에 참여율이 있거나 미정인 배정(외부 포함)이 있음. 0%(불참)는 참여가 아님
 * - 휴직: 휴직한 달이 있음
 * - 대기: 다른 기간에만 배정이 있음
 * - 미배정: 배정이 없거나 모두 0%
 */
import type { Dataset, Person, YearMonth } from '../../domain/types';
import { compareYm, monthRange, ymOf } from '../../domain/yearMonth';
import { isAfterResign, isBeforeHire, leaveAt } from '../../engine/cost';
import type { Scope } from '../../engine/yearView';

export type EmploymentStatus = '참여 중' | '대기' | '미배정' | '휴직' | '퇴사';

export interface StatusScope {
  start: YearMonth;
  end: YearMonth;
  /** '이번 달' · '2027년' · '1차' · '전체 기간' */
  label: string;
  thisMonth: boolean;
}

export interface Employment {
  status: EmploymentStatus;
  /** 참여 중인 달에 참여율 미정 배정이 있음 */
  undecided: boolean;
}

export const UNDECIDED_RATE_TAG = '참여율 미정';

export function statusScope(scope: Scope | undefined, now: YearMonth): StatusScope {
  const inside = scope && scope.key !== 'all' && compareYm(scope.start, now) <= 0 && compareYm(now, scope.end) <= 0;
  if (!scope || inside) return { start: now, end: now, label: '이번 달', thisMonth: true };
  return { start: scope.start, end: scope.end, label: scope.short, thisMonth: false };
}

const covers = (s: { start: string; end: string }, m: YearMonth) => compareYm(ymOf(s.start), m) <= 0 && compareYm(m, ymOf(s.end)) <= 0;

export function employmentOf(d: Pick<Dataset, 'assignments' | 'externalParticipations'>, p: Person, s: Pick<StatusScope, 'start' | 'end'>): Employment {
  const months = monthRange(s.start, s.end);
  if (months.every((m) => isAfterResign(p, m))) return { status: '퇴사', undecided: false };
  const spans = [...d.assignments, ...d.externalParticipations].filter((x) => x.personId === p.id && x.rate !== 0);
  const employed = months.filter((m) => !isBeforeHire(p, m) && !isAfterResign(p, m));
  const working = employed.filter((m) => !leaveAt(p, m));
  const joined = spans.filter((x) => working.some((m) => covers(x, m)));
  if (joined.length > 0) return { status: '참여 중', undecided: joined.some((x) => x.rate === null) };
  if (working.length < employed.length) return { status: '휴직', undecided: false };
  return { status: spans.length > 0 ? '대기' : '미배정', undecided: false };
}

/** 검색에 쓰는 글자 */
export const employmentText = (e: Employment) => (e.undecided ? `${e.status} ${UNDECIDED_RATE_TAG}` : e.status);
