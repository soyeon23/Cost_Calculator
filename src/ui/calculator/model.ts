/**
 * 계산기 화면용 순수 함수: 표 데이터 구성, 빠른 추가·기본 배정, 날짜 입력 정규화.
 * 금액·참여율은 모두 computeReport 결과를 그대로 옮긴다 (화면에서 다시 계산하지 않음).
 */
import type {
  Assignment,
  CompanySettings,
  Dataset,
  Issue,
  IssueLevel,
  Person,
  Project,
  SalaryRecord,
  YearMonth,
} from '../../domain/types';
import { readDate } from '../../domain/dateInput';
import { compareYm, endDateOf, indexToYm, isYearMonth, isYmOrDate, startDateOf, ymToIndex } from '../../domain/yearMonth';
import { EMPTY_SUMMARY, type CostSummary } from '../../engine/aggregate';
import { applyEstimates, estimatedRecord } from '../../engine/estimate';
import type { CostReport } from '../../engine/report';
import { suggestFundSource } from '../../engine/suggest';
import { resolvePreset } from '../../rules';

// ───────── 급여 이력 ─────────

/** 적용 시작월 오름차순 (형식이 틀린 값은 비교하지 않음) */
export const sortedHistory = (h: readonly SalaryRecord[]) =>
  [...h].sort((a, b) =>
    isYearMonth(a.effectiveFrom) && isYearMonth(b.effectiveFrom) ? compareYm(a.effectiveFrom, b.effectiveFrom) : 0,
  );

/** 가장 최근(적용 시작월이 가장 늦은) 급여 이력 */
export const latestRecord = (p: Person): SalaryRecord | undefined => sortedHistory(p.salaryHistory).at(-1);

/** 추정에 쓰는 요율: 기본 프리셋 */
export const insuranceRate = (d: Pick<Dataset, 'presets'>) => resolvePreset(d.presets, undefined).insuranceEmployerRate;

export const thisMonth = (now = new Date()): YearMonth =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

/** 입사월. 입사일이 비어 있거나 형식이 틀리면 undefined */
export const hireYmOf = (p: Pick<Person, 'hireDate'>): YearMonth | undefined => {
  const ym = p.hireDate?.slice(0, 7);
  return ym && isYearMonth(ym) ? ym : undefined;
};

/** 연구원 추가 창(C12): 이름 · 직급 · 기본급 · 입사일(필수) · 퇴사일(선택). 4대보험·퇴직급여충당금은 추정 */
export function createQuickPerson(
  id: string,
  input: { name: string; position?: string; baseSalary: number; hireDate: string; resignDate?: string },
  d: Pick<Dataset, 'projects' | 'presets'>,
): Person {
  // 입사일은 필수 입력 (C12). 짐작한 기본값(hireDateEstimated)은 더 만들지 않음 — 이전 데이터의 표시는 그대로
  const hireDate = normalizeDateInput(input.hireDate, 'start');
  const resign = input.resignDate?.trim() ? normalizeDateInput(input.resignDate, 'end') : '';
  return {
    id,
    name: input.name.trim(),
    position: (input.position ?? '').trim(),
    hireDate,
    ...(resign ? { resignDate: resign } : {}),
    salaryHistory: [estimatedRecord(input.baseSalary, hireDate.slice(0, 7), insuranceRate(d))],
    leaves: [],
  };
}

/** 연구원 추가 창의 입사일·퇴사일 검사: 오류 문구 목록 (빈 목록 = 통과) */
export function quickPersonDateErrors(hireDate: string, resignDate: string): string[] {
  const errs: string[] = [];
  const valid = (t: string, kind: 'start' | 'end') => (readDate(t).ok ? normalizeDateInput(t, kind) : undefined);
  const h = hireDate.trim() ? valid(hireDate, 'start') : undefined;
  if (!hireDate.trim()) errs.push('입사일: 입력 필요');
  else if (!h) errs.push('입사일: YYYY-MM 또는 YYYY-MM-DD');
  if (resignDate.trim()) {
    const r = valid(resignDate, 'end');
    if (!r) errs.push('퇴사일: YYYY-MM 또는 YYYY-MM-DD');
    else if (h && r < h) errs.push('퇴사일: 입사일보다 뒤여야 함');
  }
  return errs;
}

/**
 * 표에서 기본급(연) 수정: 가장 최근 급여 이력의 기본급을 바꾼다.
 * 그 이력에 추정 항목이 남아 있으면 새 기본급으로 다시 추정한다.
 * 급여 이력이 없으면 입사월부터 적용되는 이력을 새로 만든다(빠른 추가와 같이 추정).
 */
export function setLatestBaseSalary(p: Person, baseSalary: number, rate: number): Person {
  const latest = latestRecord(p);
  if (!latest) {
    const ym = hireYmOf(p) ?? thisMonth();
    return { ...p, salaryHistory: [estimatedRecord(baseSalary, ym, rate)] };
  }
  const updated = applyEstimates({ ...latest, components: { ...latest.components, baseSalary } }, rate);
  return { ...p, salaryHistory: p.salaryHistory.map((r) => (r === latest ? updated : r)) };
}

// ───────── 배정 ─────────

/** 과제 전체 기간 (연차 기간의 처음~끝). 연차가 없으면 undefined */
export function projectSpan(p: Project): { start: YearMonth; end: YearMonth } | undefined {
  // 연차 기간은 YYYY-MM 또는 YYYY-MM-DD (D37). 일 단위로 비교하고 입력값 그대로 돌려준다
  const ok = p.periods.filter((x) => isYmOrDate(x.start) && isYmOrDate(x.end));
  if (ok.length === 0) return undefined;
  return {
    start: ok.map((x) => x.start).sort((a, b) => (startDateOf(a) < startDateOf(b) ? -1 : startDateOf(a) > startDateOf(b) ? 1 : 0))[0]!,
    end: ok.map((x) => x.end).sort((a, b) => (endDateOf(a) < endDateOf(b) ? -1 : endDateOf(a) > endDateOf(b) ? 1 : 0)).at(-1)!,
  };
}

/** 과제 전체 기간 · 참여 역할인 배정 (과제 기간을 바꾸면 따라감). 재원은 보지 않음 */
export function isDefaultAssignment(a: Assignment, p: Project): boolean {
  const span = projectSpan(p);
  return !!span && a.start === span.start && a.end === span.end && a.role === 'member';
}

/**
 * 새 배정 초안 (D35): 참여 기간은 비워 두고 사용자가 정한다(과제 기간으로 짐작하지 않음).
 * 재원은 제안 규칙(engine/suggest.ts)의 값으로 시작하고, 사용자가 바꾸면 그 값을 따른다.
 */
export function draftAssignment(id: string, person: Person, project: Project, company: CompanySettings): Assignment {
  return { id, personId: person.id, projectId: project.id, role: 'member', start: '', end: '', rate: 0, fundSource: suggestFundSource(person, project, company).source };
}

export interface QuickPick {
  label: string;
  value: YearMonth;
}

/** 참여 시작 빠른 선택: [과제 시작부터] [입사월부터] [이번 달부터] (+ 직접 입력은 화면에서) */
export function quickStarts(person: Person, project: Project, now = new Date()): QuickPick[] {
  const span = projectSpan(project);
  const hire = hireYmOf(person);
  return [
    ...(span ? [{ label: '과제 시작부터', value: span.start }] : []),
    ...(hire ? [{ label: '입사월부터', value: hire }] : []),
    { label: '이번 달부터', value: thisMonth(now) },
  ];
}

/** 참여 종료 빠른 선택: [과제 종료까지] [퇴사월까지] (+ 직접 입력) */
export function quickEnds(person: Person, project: Project): QuickPick[] {
  const span = projectSpan(project);
  const resign = person.resignDate?.slice(0, 7);
  return [
    ...(span ? [{ label: '과제 종료까지', value: span.end }] : []),
    ...(resign && isYearMonth(resign) ? [{ label: '퇴사월까지', value: resign }] : []),
  ];
}

/** 참여율 입력 해석: 빈칸 = null, 0~100·소수 둘째 자리까지 = 숫자, 그 외 = undefined(잘못된 값) */
export function parseRate(text: string): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  if (!/^\d{1,3}(\.\d{0,2})?$/.test(t)) return undefined;
  const v = Number(t);
  return v >= 0 && v <= 100 ? v : undefined;
}

// ───────── 날짜 입력 ─────────

const lastDay = (ym: YearMonth) => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return new Date(y, m, 0).getDate();
};

/**
 * 입사·퇴사일 입력: 날짜면 YYYY-MM-DD로, 연월이면 입사 = 1일, 퇴사 = 말일 (받는 형식은 domain/dateInput.ts).
 * 형식이 맞지 않으면 입력값을 그대로 돌려 스키마 검증이 오류로 보고하게 한다.
 */
export function normalizeDateInput(text: string, kind: 'start' | 'end'): string {
  const r = readDate(text);
  const t = r.ok ? r.value : text.trim();
  if (isYearMonth(t)) return `${t}-${kind === 'start' ? '01' : String(lastDay(t)).padStart(2, '0')}`;
  return t;
}

export const addMonths = (ym: YearMonth, n: number) => indexToYm(ymToIndex(ym) + n);

// ───────── 계산기 표 ─────────

const LEVEL_RANK: Record<IssueLevel, number> = { info: 0, warning: 1, error: 2 };
/** 칸·행 색은 오류·경고만 (참고는 표시하지 않음) */
const worst = (issues: readonly Issue[]): 'error' | 'warning' | undefined => {
  let w: IssueLevel | undefined;
  for (const i of issues) if (!w || LEVEL_RANK[i.level] > LEVEL_RANK[w]) w = i.level;
  return w === 'info' ? undefined : w;
};

export interface GridCell {
  projectId: string;
  assignments: Assignment[];
  /** 배정이 1건이고 기본값이면 true (0건도 true) */
  isDefault: boolean;
  level?: 'error' | 'warning';
  issues: Issue[];
}

export interface GridRow {
  person: Person;
  latest?: SalaryRecord;
  /** 이름 옆 '추정' 표시 */
  estimated: boolean;
  cells: GridCell[];
  /** 그 사람의 월 참여율 합계 최댓값(외부 과제 포함, bp). 참여가 없으면 undefined */
  maxRateBp?: number;
  /** 최댓값인 달 (첫 달) */
  maxRateMonth?: YearMonth;
  rateOver: Issue[];
  total: CostSummary;
  /** 행 전체 오류·경고 (칸 + 인력·월 + 인력 단위) */
  level?: 'error' | 'warning';
  issues: Issue[];
}

export interface GridColumn {
  project: Project;
  total: CostSummary;
  level?: 'error' | 'warning';
  issues: Issue[];
}

export interface Grid {
  columns: GridColumn[];
  rows: GridRow[];
  total: CostSummary;
  isComplete: boolean;
}

export function buildGrid(d: Dataset, r: CostReport): Grid {
  const projectTotal = new Map(r.projects.map((p) => [p.projectId, p.total]));
  const personTotal = new Map(r.persons.map((p) => [p.personId, p.total]));
  const assignmentById = new Map(d.assignments.map((a) => [a.id, a]));

  const issuesByAssignment = new Map<string, Issue[]>();
  const issuesByPerson = new Map<string, Issue[]>();
  const issuesByProject = new Map<string, Issue[]>();
  const push = (m: Map<string, Issue[]>, k: string, i: Issue) => m.set(k, [...(m.get(k) ?? []), i]);
  for (const i of r.issues) {
    if (i.assignmentId) push(issuesByAssignment, i.assignmentId, i);
    const personId = i.personId ?? (i.assignmentId ? assignmentById.get(i.assignmentId)?.personId : undefined);
    if (personId) push(issuesByPerson, personId, i);
    else if (i.projectId) push(issuesByProject, i.projectId, i);
  }

  const maxRate = new Map<string, { bp: number; month: YearMonth }>();
  for (const m of r.personMonths) {
    const cur = maxRate.get(m.personId);
    if (!cur || m.totalBp > cur.bp) maxRate.set(m.personId, { bp: m.totalBp, month: m.month });
  }

  const columns: GridColumn[] = d.projects.map((project) => {
    const issues = issuesByProject.get(project.id) ?? [];
    return { project, total: projectTotal.get(project.id) ?? EMPTY_SUMMARY, issues, level: worst(issues) };
  });

  const rows: GridRow[] = d.persons.map((person) => {
    const mine = d.assignments.filter((a) => a.personId === person.id);
    const cells: GridCell[] = d.projects.map((project) => {
      const assignments = mine.filter((a) => a.projectId === project.id);
      const issues = assignments.flatMap((a) => issuesByAssignment.get(a.id) ?? []);
      return {
        projectId: project.id,
        assignments,
        isDefault: assignments.length === 0 || (assignments.length === 1 && isDefaultAssignment(assignments[0]!, project)),
        issues,
        level: worst(issues),
      };
    });
    const issues = issuesByPerson.get(person.id) ?? [];
    const m = maxRate.get(person.id);
    return {
      person,
      latest: latestRecord(person),
      estimated: !!person.hireDateEstimated || person.salaryHistory.some((s) => (s.estimated?.length ?? 0) > 0),
      cells,
      maxRateBp: m?.bp,
      maxRateMonth: m?.month,
      rateOver: issues.filter((i) => i.code === 'RATE_OVER'),
      total: personTotal.get(person.id) ?? EMPTY_SUMMARY,
      issues,
      level: worst(issues),
    };
  });

  return { columns, rows, total: r.total, isComplete: r.isComplete };
}

/** 마우스오버 사유 (오류·경고 먼저, 최대 n건) */
export function issueTitle(issues: readonly Issue[], n = 8): string {
  const sorted = [...issues].sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);
  const label = { error: '[오류]', warning: '[경고]', info: '[참고]' } as const;
  const lines = sorted.slice(0, n).map((i) => `${label[i.level]} ${i.message}`);
  if (sorted.length > n) lines.push(`… 외 ${sorted.length - n}건`);
  return lines.join('\n');
}
