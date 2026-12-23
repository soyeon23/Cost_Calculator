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

/** 상태 이유 한 줄. 예: '2026-12 참여 없음 · 2027-01부터 참여', '2026년 참여율 미정 1건', '2027-03-02 입사 전 · 2027-03부터 참여' */
export function employmentReason(d: Pick<Dataset, 'assignments' | 'externalParticipations'>, p: Person, s: StatusScope): string {
  const e = employmentOf(d, p, s);
  const when = s.thisMonth ? s.start : s.label;
  if (e.status === '퇴사') return `${p.resignDate} 퇴사`;
  const mine = [...d.assignments, ...d.externalParticipations].filter((x) => x.personId === p.id);
  const months = monthRange(s.start, s.end);
  const here = mine.filter((x) => months.some((m) => covers(x, m)));
  if (e.status === '참여 중') return e.undecided ? `${when} 참여율 미정 ${here.filter((x) => x.rate === null).length}건` : `${when} 참여 중`;
  if (e.status === '휴직')
    return p.leaves
      .filter((l) => months.some((m) => covers(l, m)))
      .map((l) => `${l.type} ${l.start === l.end ? l.start : `${l.start}~${l.end}`}`)
      .join(' · ');

  const notHired = months.every((m) => isBeforeHire(p, m)) ? [`${p.hireDate} 입사 전`] : [];
  if (e.status === '미배정') return [...notHired, mine.length > 0 ? '모두 불참(0%)' : '배정 없음'].join(' · ');

  // 대기: 그 기간 다음에 처음 참여하는 달, 없으면 마지막으로 참여한 달
  const spans = mine.filter((x) => x.rate !== 0);
  const joins = (list: YearMonth[]) => list.filter((m) => !isBeforeHire(p, m) && !isAfterResign(p, m) && !leaveAt(p, m)).sort(compareYm);
  const later = joins(spans.flatMap((x) => monthRange(ymOf(x.start), ymOf(x.end)).filter((m) => compareYm(m, s.end) > 0)))[0];
  const earlier = joins(spans.flatMap((x) => monthRange(ymOf(x.start), ymOf(x.end)).filter((m) => compareYm(m, s.start) < 0))).at(-1);
  return [
    ...(notHired.length > 0 ? notHired : [`${when} ${here.some((x) => x.rate === 0) ? '불참(0%)' : '참여 없음'}`]),
    ...(later ? [`${later}부터 참여`] : earlier ? [`${earlier}까지 참여`] : []),
  ].join(' · ');
}

/** 검색에 쓰는 글자 */
export const employmentText = (e: Employment) => (e.undecided ? `${e.status} ${UNDECIDED_RATE_TAG}` : e.status);
