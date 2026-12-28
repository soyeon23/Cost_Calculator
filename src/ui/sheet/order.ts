/** 참여율 현황의 줄 순서와 요약 카드 필터 (D82). 화면용 순수 함수, 값은 모두 engine/rateStatus.ts에서 받는다 */
import type { Dataset, Person } from '../../domain/types';
import type { RateStatus } from '../../engine/rateStatus';

/** 열 key(과제 열은 과제 id) 또는 total · left · amount · limit · state */
export interface SheetSort {
  key: string;
  desc: boolean;
}
export const DEFAULT_SORT: SheetSort = { key: 'left', desc: true };
/** 처음 누르면 큰 값부터인 열. 나머지(이름·직급·날짜 등)는 가나다·빠른 순 */
const TEXT_KEYS = new Set(['name', 'position', 'hireDate', 'resignDate', 'fund', 'state']);
export const nextSort = (now: SheetSort, key: string): SheetSort => ({ key, desc: now.key === key ? !now.desc : !TEXT_KEYS.has(key) });

/** 요약 카드를 눌러 거르기 ('잔여 합' 카드는 거를 대상이 없어 누를 수 없음) */
export type SheetFilter = 'amount' | 'low' | 'noSalary';
/** 잔여가 이 값 이하이면 '거의 없음' (표시 기준, 규정 수치 아님) */
export const LOW_LEFT_BP = 500;

/** 재직 인원 전체에서 판단. 연봉이 있는지는 보지 않음 */
export const isLow = (s: RateStatus) => s.presence === 'active' && s.remainingBp <= LOW_LEFT_BP;

export function matches(filter: SheetFilter, s: RateStatus): boolean {
  if (s.presence !== 'active') return false;
  if (filter === 'amount') return (s.amount ?? 0) > 0;
  return filter === 'low' ? isLow(s) : s.amount === undefined;
}

/**
 * '연구 인력만 보기' (D101): 과제에 참여한 적이 있거나(외부 과제 포함), 직급에 '연구'가 들어가거나, 연구책임자 가능으로 표시한 사람.
 * 직급이 비어 있으면 알 수 없으므로 숨기지 않는다.
 */
export function isResearcher(d: Pick<Dataset, 'assignments' | 'externalParticipations'>, p: Person): boolean {
  const position = p.position.trim();
  return position === '' || position.includes('연구') || p.piCapable === true || [...d.assignments, ...d.externalParticipations].some((x) => x.personId === p.id);
}

type SortValue = string | number | undefined;

/** 값이 없는 사람(잔여는 입사 전·퇴사·휴직)은 방향과 관계없이 맨 아래, 같은 값은 등록 순 */
export function orderIds(persons: readonly Person[], sort: SheetSort, value: (p: Person) => SortValue): string[] {
  const rows = persons.map((p, i) => ({ id: p.id, i, v: value(p) }));
  const cmp = (a: string | number, b: string | number) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'ko'));
  rows.sort((a, b) => {
    if (a.v === undefined || b.v === undefined) return a.v === b.v ? a.i - b.i : a.v === undefined ? 1 : -1;
    return cmp(a.v, b.v) * (sort.desc ? -1 : 1) || a.i - b.i;
  });
  return rows.map((r) => r.id);
}

/** 합계·잔여·3책5공·금액 열의 값. 그 밖의 열은 undefined를 돌려주지 않고 화면에서 정한다 */
export function statusValue(key: string, s: RateStatus): SortValue {
  if (key === 'total') return s.totalBp;
  if (key === 'limit') return s.concurrent * 1000 + s.pi;
  if (s.presence !== 'active') return undefined;
  // 지금 값이 같으면 앞으로 줄어드는 사람을 덜 남은 것으로 (D101). bp는 정수라 소수 부분은 같은 값끼리만 가른다
  const later = (now: number, low: number | undefined) => now - (low === undefined ? 0 : (now - low) / 1e10);
  return key === 'amount' ? s.amount && later(s.amount, s.lowest?.amount) : later(s.remainingBp, s.lowest?.remainingBp);
}
export const STATUS_KEYS = ['total', 'left', 'amount', 'limit'] as const;
