/** 화면 이동 상태 (탭·상세 결과 보기·열린 패널·강조 대상). 저장하지 않는다 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { Issue, IssueLevel } from '../domain/types';
import { appStore } from '../store';
import type { OptionalColumn } from './sheet/model';
import type { SheetFilter, SheetSort } from './sheet/order';

export type TabId = 'sheet' | 'calc' | 'detail' | 'capacity' | 'settings';
export type DetailView = 'table' | 'heatmap' | 'issues' | 'agreement';

export type Panel = { kind: 'person'; id: string; section?: 'salary' | 'externals' } | { kind: 'project'; id: string };

/** 목표 금액 역산 도우미를 열 때 채워 둘 값 */
export interface GoalSeekRequest {
  projectId: string;
  projectYear: number;
  /** 목표 금액(원). 없으면 지금 금액 */
  target?: number;
}

/** '참여율 현황' 표의 보기 설정 (저장하지 않음, 탭을 옮겨도 유지) */
export interface SheetView {
  projectId?: string;
  /** 기준 시점 입력 글자. 없거나 읽을 수 없으면 오늘 */
  date?: string;
  /** 기준 시점에 끝난 과제의 열도 보임 */
  showEnded?: boolean;
  /** '가정 포함 보기': 가정으로 포함한 검토안을 합계에 더하고 읽기 전용 열로 보임 (기본 꺼짐, D80) */
  assumed?: boolean;
  /** [열 설정]으로 켠 열 */
  shown: OptionalColumn[];
  /** 줄 순서. 없으면 잔여 큰 순 (D82) */
  sort?: SheetSort;
  /** 요약 카드로 거르기 */
  filter?: SheetFilter;
  /** '연구 인력만 보기': '연구 인력' 체크를 끈 사람을 표와 요약에서 뺌 (기본 꺼짐, D102) */
  researchOnly?: boolean;
}

/** 사람별 배정 창을 열 때 (D63) */
export interface AssignRequest {
  personId: string;
  /** 처음 포커스할 과제·연차 */
  projectId?: string;
  year?: number;
  /** 그 칸의 '기간 나누기'를 펼친 채로 */
  split?: boolean;
  /** 초과 기간만 나누기(C5): 이 구간 앞뒤로 나눈 줄을 펼친 채로. [적용] 전에는 저장하지 않음 */
  overRanges?: { start: string; end: string }[];
}

/** 계산기 표에서 강조할 대상 */
export type Highlight =
  | { kind: 'cell'; personId: string; projectId: string }
  | { kind: 'row'; personId: string }
  | { kind: 'project'; projectId: string };

interface NavState {
  tab: TabId;
  detailView: DetailView;
  /** 상세 결과 → 검증 목록으로 갈 때 미리 걸 수준 필터 */
  issueLevel?: IssueLevel;
  panel?: Panel;
  highlight?: Highlight & { seq: number };
  /** 상단 '사람 추가' 창 */
  addPersonOpen: boolean;
  setAddPerson(open: boolean): void;
  /** 목표 금액 역산 도우미 창 (B2) */
  goalSeek?: GoalSeekRequest;
  openGoalSeek(req: GoalSeekRequest | undefined): void;
  /** 사람별 배정 창 */
  assign?: AssignRequest;
  openAssign(req: AssignRequest | undefined): void;
  /** 엑셀 내보내기 창 (D69) */
  exportOpen: boolean;
  setExport(open: boolean): void;
  /** '연봉 모두 보기 / 가리기' (D60). 저장하지 않음 (새로고침하면 다시 가림) */
  showSecrets: boolean;
  /** 모두 보기·가리기를 누를 때마다 늘어남: 그 전의 칸별 보기 상태를 버리는 데 씀 */
  secretSeq: number;
  setShowSecrets(on: boolean): void;
  /** 모두 가린 상태에서 눈 버튼으로 하나씩 펼쳐 둔 칸 수. 하나라도 있으면 '모두' 버튼은 가리기로 동작 (D85) */
  openSecrets: number;
  countSecret(by: 1 | -1): void;
  sheet: SheetView;
  setSheet(patch: Partial<SheetView>): void;
  setTab(tab: TabId): void;
  showDetail(view: DetailView, opts?: { issueLevel?: IssueLevel }): void;
  openPanel(panel: Panel | undefined): void;
  /** 계산기 탭(급여 정산 기능을 끄면 참여율 현황)으로 이동해 대상을 강조 (패널도 함께 열 수 있음) */
  focus(target: Highlight | undefined, panel?: Panel): void;
}

let seq = 0;
export const navStore = createStore<NavState>()((set) => ({
  tab: 'sheet',
  detailView: 'table',
  addPersonOpen: false,
  showSecrets: false,
  secretSeq: 0,
  setShowSecrets: (showSecrets) => set((s) => ({ showSecrets, secretSeq: s.secretSeq + 1 })),
  openSecrets: 0,
  countSecret: (by) => set((s) => ({ openSecrets: s.openSecrets + by })),
  setAddPerson: (addPersonOpen) => set({ addPersonOpen }),
  openGoalSeek: (goalSeek) => set({ goalSeek }),
  openAssign: (assign) => set({ assign }),
  exportOpen: false,
  setExport: (exportOpen) => set({ exportOpen }),
  sheet: { shown: [] },
  setSheet: (patch) => set((s) => ({ sheet: { ...s.sheet, ...patch } })),
  setTab: (tab) => set({ tab }),
  showDetail: (detailView, opts) => set({ tab: 'detail', detailView, issueLevel: opts?.issueLevel }),
  openPanel: (panel) => set({ panel }),
  focus: (target, panel) => {
    if (appStore.getState().settings.settlement === true) return set({ tab: 'calc', highlight: target ? { ...target, seq: ++seq } : undefined, ...(panel ? { panel } : {}) });
    // 급여 정산 기능을 끄면 계산기가 없으므로 참여율 현황의 그 사람 줄로. 배정이 원인이면 배정 창을 엶 (D70)
    // 요약 카드로 거른 채면 그 사람이 안 보일 수 있어 필터를 풂
    set((s) => ({ tab: 'sheet', sheet: { ...s.sheet, filter: undefined, researchOnly: undefined }, ...(panel ? { panel } : {}), ...(target?.kind === 'cell' ? { assign: { personId: target.personId, projectId: target.projectId } } : {}) }));
    if (target && target.kind !== 'project') scrollToElement(`sheet-${target.personId}`);
  },
}));

export function useNav<T>(selector: (s: NavState) => T): T {
  return useStore(navStore, selector);
}

/** 검증 항목 → 원인을 고칠 곳 (계산기 표의 칸·행·과제, 필요하면 패널) */
export function issueTarget(i: Issue, personOfAssignment: (id: string) => string | undefined): { label: string; go: () => void } | undefined {
  const nav = navStore.getState();
  switch (i.code) {
    case 'NO_SALARY':
    case 'SALARY_STALE':
    case 'ESTIMATED_INPUT':
      if (!i.personId) return undefined;
      return {
        label: '인력 정보',
        go: () => nav.focus({ kind: 'row', personId: i.personId! }, { kind: 'person', id: i.personId!, section: 'salary' }),
      };
    case 'CAP_OVER':
    case 'CASH_RATIO':
    case 'CAP_NOT_SET':
    case 'LABOR_COST_REVIEW':
    case 'AGREEMENT_CASH_CHANGED':
    case 'AGREEMENT_NEW_HIRE_DECREASED':
      if (!i.projectId) return undefined;
      return {
        label: '과제 정보',
        go: () => nav.focus({ kind: 'project', projectId: i.projectId! }, { kind: 'project', id: i.projectId! }),
      };
    case 'RATE_OVER':
    case 'CONCURRENT_OVER':
    case 'PI_OVER':
      if (!i.personId) return undefined;
      return { label: '인력 행', go: () => nav.focus({ kind: 'row', personId: i.personId! }) };
    case 'ZERO_RATE':
      if (i.externalId && i.personId) {
        return {
          label: '외부 참여 과제',
          go: () => nav.focus({ kind: 'row', personId: i.personId! }, { kind: 'person', id: i.personId!, section: 'externals' }),
        };
      }
      return cellTarget(i, personOfAssignment);
    case 'SPECIALIST_AVAILABLE':
    case 'FUND_MIXED_IN_PROJECT':
    case 'OUT_OF_PERIOD':
    case 'BEFORE_HIRE':
    case 'AFTER_RESIGN':
    case 'ON_LEAVE':
      return cellTarget(i, personOfAssignment);
    case 'LEAVE_PAY_MISSING':
    case 'PARENTAL_LEAVE_INDIRECT':
      if (!i.personId) return undefined;
      return { label: '인력 정보', go: () => nav.focus({ kind: 'row', personId: i.personId! }, { kind: 'person', id: i.personId! }) };
  }
}

function cellTarget(i: Issue, personOfAssignment: (id: string) => string | undefined) {
  const personId = i.personId ?? (i.assignmentId ? personOfAssignment(i.assignmentId) : undefined);
  if (!personId || !i.projectId) return undefined;
  const projectId = i.projectId;
  return { label: '배정 칸', go: () => navStore.getState().focus({ kind: 'cell', personId, projectId }) };
}

/** 강조 대상 요소를 화면 안으로 스크롤 (렌더 후 실행) */
export function scrollToElement(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }));
}
