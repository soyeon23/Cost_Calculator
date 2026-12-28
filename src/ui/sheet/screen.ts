/** 참여율 현황의 줄 순서와 '상태' 글자: 화면과 엑셀 내보내기가 함께 씀 (D82·D94). 순수 함수 */
import type { Dataset, Issue, Person } from '../../domain/types';
import { ymOf } from '../../domain/yearMonth';
import { assumedScenarios, withAssumptions } from '../../engine/assumptions';
import type { UnderMin } from '../../engine/minRate';
import { pairRate, pairRateAt } from '../../engine/pairRate';
import type { RateStatus } from '../../engine/rateStatus';
import { employmentOf, UNDECIDED_RATE_TAG, type Employment } from '../cards/employment';
import type { SheetView } from '../nav';
import { assumedColumns, fundKindText, visibleColumns } from './model';
import { DEFAULT_SORT, orderIds, STATUS_KEYS, statusValue, type SheetSort } from './order';

/** 지금 화면의 정렬. 보이지 않는 열로 정렬돼 있으면 그 순서로 연봉을 짐작할 수 있어 기본 순서(잔여 큰 순)로 돌아간다 */
export function screenSort(d: Dataset, view: SheetView, o: { date: string; showPay: boolean }): SheetSort {
  if (!view.sort) return DEFAULT_SORT;
  const { key } = view.sort;
  if (key === 'state') return view.sort;
  if ((STATUS_KEYS as readonly string[]).includes(key)) return o.showPay || key !== 'amount' ? view.sort : DEFAULT_SORT;
  const projectId = d.projects.find((p) => p.id === view.projectId)?.id;
  const hideAnnual = !o.showPay && view.filter !== 'noSalary';
  const columns = visibleColumns(d, { date: o.date, projectId, shown: view.shown, showEnded: view.showEnded, hideAnnual });
  const extra = view.assumed && assumedScenarios(d).length > 0 ? assumedColumns(withAssumptions(d), o.date) : [];
  return [...columns, ...extra].some((c) => c.key === key) ? view.sort : DEFAULT_SORT;
}

/** 전체 인원의 줄 순서. whole = 가정을 포함했으면 더한 데이터, status도 whole 기준 */
export function sheetOrder(d: Dataset, whole: Dataset, status: ReadonlyMap<string, RateStatus>, sort: SheetSort, date: string): string[] {
  const month = ymOf(date);
  const { key } = sort;
  const value = (p: Person): string | number | undefined => {
    const s = status.get(p.id)!;
    if ((STATUS_KEYS as readonly string[]).includes(key)) return statusValue(key, s);
    if (key === 'name') return p.name;
    if (key === 'annual') return s.annual;
    if (key === 'position' || key === 'hireDate' || key === 'resignDate') return p[key] || undefined;
    if (key === 'fund') return fundKindText(whole.assignments.filter((a) => a.personId === p.id && a.rate !== 0)) || undefined;
    if (key === 'state') {
      const { status: state } = employmentOf(d, p, { start: month, end: month });
      return state === '참여 중' ? undefined : state;
    }
    const pair = pairRate(whole, { personId: p.id, projectId: key });
    return pair.kind === 'none' ? undefined : (pairRateAt(pair, date) ?? (pair.kind === 'single' ? (pair.rate ?? 0) : 0));
  };
  return orderIds(d.persons, sort, value);
}

export const OVER_TAG = '월 상한 초과';
export const YEAR_CHECK_TAG = '연차별 확인 권장';
export const MIXED_FUND_TAG = '지급구분 섞임';

/** 과제의 최소 참여율보다 낮은 배정 (D99): '최소 미만(공고 10%)'. 최소가 다른 과제가 여럿이면 '10%·20%' */
export const underMinTag = (list: readonly UnderMin[]): string => (list.length === 0 ? '' : `최소 미만(공고 ${[...new Set(list.map((x) => x.min))].sort((a, b) => a - b).map((x) => `${x}%`).join('·')})`);

/** '상태' 열의 글자. '참여 중'은 적지 않음. under = 최소 참여율보다 낮은 배정(전체 인원) */
export function stateTags(personId: string, e: Employment, s: RateStatus, issues: readonly Issue[], under: readonly UnderMin[]): string[] {
  const low = underMinTag(under.filter((x) => x.personId === personId));
  const has = (code: Issue['code']) => issues.some((i) => i.code === code && i.personId === personId);
  return [
    ...(e.status !== '참여 중' ? [e.status] : []),
    ...(e.undecided ? [UNDECIDED_RATE_TAG] : []),
    ...(has('RATE_OVER') ? [OVER_TAG] : s.checkYears ? [YEAR_CHECK_TAG] : []),
    ...(has('FUND_MIXED_IN_PROJECT') ? [MIXED_FUND_TAG] : []),
    ...(low ? [low] : []),
  ];
}
