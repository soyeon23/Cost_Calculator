/**
 * 검증 목록 화면용 묶기 (D103). 화면용 순수 함수.
 * 엔진의 검증 결과(달마다 1건)는 그대로 두고, 같은 사람의 같은 문제가 이어지는 달을 한 줄로 묶어 '언제 · 무엇이 · 어떻게 고칠지'로 보인다.
 */
import type { Dataset, Issue, IssueCode, IssueLevel, YearMonth } from '../../domain/types';
import { ymToIndex } from '../../domain/yearMonth';
import { countLimitedProjects, type PersonMonthRate } from '../../engine/validate';
import { reasonRank } from '../cards/model';
import { fmtPct } from '../util';
import { monthKey, monthLimits } from './heatmap';

const LEVELS: IssueLevel[] = ['error', 'warning', 'info'];
/** 사람 × 달마다 1건인 코드 */
const MONTHLY: ReadonlySet<IssueCode> = new Set(['RATE_OVER', 'RATE_OVERLAP_DAY', 'CONCURRENT_OVER', 'PI_OVER']);

export interface IssueLine {
  code: IssueCode;
  level: IssueLevel;
  /** 이 줄이 묶은 검증 항목 (1건 이상, 달 순서) */
  issues: Issue[];
  when: string;
  what: string;
  /** 고칠 방법. 고칠 것이 없는 안내는 없음 */
  fix?: string;
}
export interface IssueGroup {
  key: string;
  personId?: string;
  projectId?: string;
  lines: IssueLine[];
}

/** '2027년 1~6월' · '2027년 4월' · '2026년 11월~2027년 2월' */
export function monthsText(start: YearMonth, end: YearMonth = start): string {
  const [y1, m1] = start.split('-').map(Number);
  const [y2, m2] = end.split('-').map(Number);
  if (y1 !== y2) return `${y1}년 ${m1}월~${y2}년 ${m2}월`;
  return m1 === m2 ? `${y1}년 ${m1}월` : `${y1}년 ${m1}~${m2}월`;
}

const FIX: Partial<Record<IssueCode, string>> = {
  RATE_OVERLAP_DAY: '겹치는 날의 기간 조정',
  OUT_OF_PERIOD: '배정 기간을 과제 기간 안으로',
  ON_LEAVE: '배정을 휴직 전후로 나누기',
  LEAVE_PAY_MISSING: '월 지급액 입력',
  NO_SALARY: '연봉 입력',
  CAP_OVER: '참여율 낮추기 또는 협약 인건비 확인',
  CASH_RATIO: '현금 배정 늘리기',
  FINAL_RATE_MISMATCH: '끝자리 조정 확인',
  FINAL_RATE_ADJUST_FAILED: '끝자리 조정 확인',
  AGREEMENT_CASH_CHANGED: '사전 승인 확인',
  AGREEMENT_NEW_HIRE_DECREASED: '사전 승인 확인',
  CAP_NOT_SET: '협약 인건비 입력',
  LABOR_COST_REVIEW: '값 확인',
  HIRE_DATE_MISSING: '입사일 입력',
  RATE_UNDECIDED: '참여율 입력',
  SALARY_STALE: '연봉이 바뀌었는지 확인',
  ESTIMATED_INPUT: '값 확인',
  ANNOUNCE_DATE_MISSING: '공고일 입력',
  NEW_HIRE_OUT_OF_WINDOW: '재원 확인',
  SPECIALIST_NOT_REGISTERED: '재원 또는 회사 설정 확인',
  FUND_MIXED_IN_PROJECT: '지급구분을 하나로 맞추기',
  UNASSIGNED_RECENT_HIRE: '과제 배정 확인',
};

/** 값이 달마다 다르면 '105~110' */
const span = (ns: number[], f: (n: number) => string) => {
  const lo = Math.min(...ns);
  const hi = Math.max(...ns);
  return lo === hi ? f(hi) : `${f(lo).replace(/%$/, '')}~${f(hi)}`;
};

/** 묶은 달들의 합계·개수와 넘은 만큼 */
function monthly(d: Dataset, code: IssueCode, months: PersonMonthRate[]): { what: string; fix: string } | undefined {
  if (months.length === 0 || code === 'RATE_OVERLAP_DAY') return undefined;
  const ext = months.some((m) => m.items.some((i) => i.kind === 'external')) ? ', 외부 과제 포함' : '';
  const rows = months.map((m) => {
    const l = monthLimits(d, m);
    const n = countLimitedProjects(m.items);
    return code === 'RATE_OVER' ? { value: m.totalBp, limit: l.maxRate * 100 } : code === 'PI_OVER' ? { value: n.pi, limit: l.maxPI } : { value: n.concurrent, limit: l.maxConcurrent };
  });
  const values = rows.map((r) => r.value);
  const over = rows.map((r) => r.value - r.limit);
  const most = new Set(over).size > 1 ? '최대 ' : '';
  const limit = Math.min(...rows.map((r) => r.limit));
  if (code === 'RATE_OVER') return { what: `참여율 합계 ${span(values, fmtPct)} (상한 ${fmtPct(limit)}${ext})`, fix: `${most}${fmtPct(Math.max(...over))}p 줄이기` };
  const count = (n: number) => `${n}`;
  return code === 'PI_OVER'
    ? { what: `책임자 과제 ${span(values, count)}개 (상한 ${limit}개${ext})`, fix: `책임자 과제 ${most}${Math.max(...over)}개 줄이기` }
    : { what: `동시수행 과제 ${span(values, count)}개 (상한 ${limit}개${ext})`, fix: `과제 ${most}${Math.max(...over)}개 줄이기` };
}

/** 한 줄 문구. 사람·과제 이름은 따로 보이므로 앞머리에서 뺌 */
function lineOf(d: Dataset, rates: ReadonlyMap<string, PersonMonthRate>, issues: Issue[]): IssueLine {
  const i = issues[0]!;
  const last = issues.at(-1)!;
  const person = d.persons.find((p) => p.id === i.personId);
  const project = d.projects.find((p) => p.id === i.projectId);
  const strip = (text: string, head: string) => (text.startsWith(head) ? text.slice(head.length) : text);
  const m = MONTHLY.has(i.code) ? monthly(d, i.code, issues.flatMap((x) => rates.get(monthKey(x.personId!, x.month!)) ?? [])) : undefined;
  const day = i.code === 'RATE_OVERLAP_DAY' && issues.length > 1 ? '같은 날 참여율 합계가 상한을 넘는 날이 있음' : undefined;
  const bare = strip(strip(i.message, `${person?.name || i.personId}: `), `[${project?.name}] `);
  const when = !i.month ? (i.projectYear ? `${i.projectYear}차년도` : '') : i.monthEnd ? monthsText(i.month, i.monthEnd) : MONTHLY.has(i.code) ? monthsText(i.month, last.month) : `${monthsText(i.month)}부터`;
  const fix =
    m?.fix ??
    (i.code === 'AFTER_RESIGN' && person?.resignDate
      ? `배정 종료를 퇴사일(${person.resignDate})까지로`
      : i.code === 'BEFORE_HIRE' && person?.hireDate
        ? `배정 시작을 입사일(${person.hireDate})부터로`
        : FIX[i.code]);
  return { code: i.code, level: i.level, issues, when, what: m?.what ?? day ?? strip(bare, i.month && MONTHLY.has(i.code) ? `${i.month} ` : ''), ...(fix ? { fix } : {}) };
}

/** 사람별(사람이 없으면 과제별)로 묶음. 오류가 있는 묶음이 먼저, 같은 수준은 심각한 사유 순(계산기 목록과 같음) → 등록 순. 묶음 안에서도 오류 → 경고 → 참고 */
export function groupIssues(d: Dataset, personMonths: readonly PersonMonthRate[], issues: readonly Issue[]): IssueGroup[] {
  const rates = new Map(personMonths.map((m) => [monthKey(m.personId, m.month), m]));
  const groups = new Map<string, { personId?: string; projectId?: string; issues: Issue[] }>();
  for (const i of issues) {
    const key = i.personId ? `p:${i.personId}` : `j:${i.projectId ?? ''}`;
    const g = groups.get(key) ?? { ...(i.personId ? { personId: i.personId } : i.projectId ? { projectId: i.projectId } : {}), issues: [] };
    g.issues.push(i);
    groups.set(key, g);
  }
  const out = [...groups].map(([key, g]): IssueGroup => {
    const runs: Issue[][] = [];
    for (const i of g.issues.filter((x) => !MONTHLY.has(x.code) || !x.month)) runs.push([i]);
    for (const code of MONTHLY) {
      let run: Issue[] | undefined;
      for (const i of g.issues.filter((x) => x.code === code && x.month).sort((a, b) => ymToIndex(a.month!) - ymToIndex(b.month!))) {
        if (run && ymToIndex(i.month!) === ymToIndex(run.at(-1)!.month!) + 1) run.push(i);
        else runs.push((run = [i]));
      }
    }
    const lines = runs.map((r) => lineOf(d, rates, r)).sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || reasonRank(a.code) - reasonRank(b.code));
    return { key, ...(g.personId ? { personId: g.personId } : {}), ...(g.projectId ? { projectId: g.projectId } : {}), lines };
  });
  const order = new Map(d.persons.map((p, i) => [p.id, i]));
  const place = (g: IssueGroup) => order.get(g.personId ?? '') ?? order.size;
  return out.sort((a, b) => {
    const [x, y] = [a.lines[0]!, b.lines[0]!];
    return LEVELS.indexOf(x.level) - LEVELS.indexOf(y.level) || reasonRank(x.code) - reasonRank(y.code) || place(a) - place(b);
  });
}
