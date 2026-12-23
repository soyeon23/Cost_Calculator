/**
 * 계산기 화면용 순수 함수. 값은 모두 computeReport 결과(issues·personMonths·excluded·persons·projects)에서 옮긴다.
 * 화면은 두 질문에만 답한다: 전체 기간 총 인건비는 얼마인가 / 확인이 필요한 사람은 누구인가.
 */
import type { Dataset, Issue, IssueCode, Person, YearMonth } from '../../domain/types';
import { compareYm, dateToYm, ymToIndex } from '../../domain/yearMonth';
import { annualTotal, salaryForMonth, type ExcludedMonth } from '../../engine/cost';
import { missingInputs, type CostReport, type MissingInputs } from '../../engine/report';
import type { PersonMonthRate, RateItem } from '../../engine/validate';
import type { Remaining } from '../../engine/yearView';
import { resolvePreset } from '../../rules';
import { fmtNum, ISSUE_LABEL } from '../util';

// ───────── 기간·숫자 표기 ─────────

/** 연속된 월을 구간으로 묶음: ['2027-01','2027-02','2027-04'] → [{2027-01~2027-02}, {2027-04~2027-04}] */
export function monthRanges(months: readonly YearMonth[]): { start: YearMonth; end: YearMonth; months: YearMonth[] }[] {
  const sorted = [...new Set(months)].sort(compareYm);
  const out: { start: YearMonth; end: YearMonth; months: YearMonth[] }[] = [];
  for (const m of sorted) {
    const last = out.at(-1);
    if (last && ymToIndex(m) === ymToIndex(last.end) + 1) {
      last.end = m;
      last.months.push(m);
    } else out.push({ start: m, end: m, months: [m] });
  }
  return out;
}

/** 구간 표기: 같은 해면 '2027-01~03', 한 달이면 '2027-01', 해가 다르면 '2026-11~2027-02' */
export function fmtRange(r: { start: YearMonth; end: YearMonth }): string {
  // 줄이지 않음 (단계 C): 2027-01~2027-06
  return r.start === r.end ? r.start : `${r.start}~${r.end}`;
}

export const fmtRanges = (rs: readonly { start: YearMonth; end: YearMonth }[], max = 2) =>
  rs.slice(0, max).map(fmtRange).join(', ') + (rs.length > max ? ` 외 ${rs.length - max}구간` : '');

export const bpToPct = (bp: number) => `${bp / 100}%`;

/** 숫자로 끝나는 말 뒤의 조사: '2027-12는', '2027-06은', '2027-06으로', '2027-12로' */
const BATCHIM = [true, true, false, true, false, false, true, true, true, false]; // 영·일·이·삼·사·오·육·칠·팔·구
const RIEUL = [false, true, false, false, false, false, false, true, true, false]; // 일·칠·팔 (ㄹ 받침)
function lastSound(text: string): { batchim: boolean; rieul: boolean } {
  const m = /(\d+)\D*$/.exec(text);
  if (!m) return { batchim: false, rieul: false };
  const n = Number(m[1]);
  if (n % 10 === 0 && n > 0) return { batchim: true, rieul: false }; // 십·백 등
  const d = n % 10;
  return { batchim: BATCHIM[d]!, rieul: RIEUL[d]! };
}
export const eunNeun = (text: string) => `${text}${lastSound(text).batchim ? '은' : '는'}`;
export const euroRo = (text: string) => {
  const s = lastSound(text);
  return `${text}${s.batchim && !s.rieul ? '으로' : '로'}`;
};
const COUNT_WORD = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
const countWord = (n: number) => COUNT_WORD[n] ?? `${n}개`;

// ───────── 월 최대 참여율 ─────────

export interface RateSummary {
  /** 월 참여율 합계 최댓값(bp, 외부 과제 포함). 참여가 없으면 0 */
  maxBp: number;
  /** 참여율 상한(bp): 배정된 과제 프리셋 중 가장 엄격한 값 */
  limitBp: number;
  /** RATE_OVER(엔진 판정)인 달의 구간 */
  overRanges: { start: YearMonth; end: YearMonth; months: YearMonth[] }[];
  /** 초과한 달에 외부 과제가 포함되는지 */
  overWithExternal: boolean;
  projectLimit: number;
  piLimit: number;
}

export function rateSummary(d: Dataset, r: CostReport, personId: string): RateSummary {
  const months = r.personMonths.filter((m) => m.personId === personId);
  const over = new Set(r.issues.filter((i) => i.code === 'RATE_OVER' && i.personId === personId && i.month).map((i) => i.month!));
  const limits = personPresets(d, personId);
  return {
    maxBp: months.reduce((s, m) => Math.max(s, m.totalBp), 0),
    limitBp: Math.round(Math.min(...limits.map((p) => p.maxTotalRate)) * 100),
    overRanges: monthRanges([...over]),
    overWithExternal: months.some((m) => over.has(m.month) && m.items.some((i) => i.kind === 'external' && i.rateBp > 0)),
    projectLimit: Math.min(...limits.map((p) => p.maxConcurrentProjects)),
    piLimit: Math.min(...limits.map((p) => p.maxPIProjects)),
  };
}

/** 그 사람이 배정된 과제들의 프리셋 (없으면 기본 프리셋) */
function personPresets(d: Dataset, personId: string) {
  const ids = new Set(d.assignments.filter((a) => a.personId === personId).map((a) => a.projectId));
  const presets = d.projects.filter((p) => ids.has(p.id)).map((p) => resolvePreset(d.presets, p.rulePresetId));
  return presets.length > 0 ? presets : [resolvePreset(d.presets, undefined)];
}

/** 막대: 전체 폭 = 상한의 120%, 상한 위치에 세로선, 상한을 넘을 때만 빨강 */
export const BAR_SCALE = 1.2;
export function barGeometry(maxBp: number, limitBp: number): { fillPct: number; tickPct: number; over: boolean } {
  const full = Math.max(limitBp, 1) * BAR_SCALE;
  return { fillPct: Math.min(maxBp / full, 1) * 100, tickPct: 100 / BAR_SCALE, over: maxBp > limitBp };
}

// ───────── 상태 한 문장 + 고칠 방법 ─────────

const ORDER: IssueCode[] = ['RATE_OVER', 'AFTER_RESIGN', 'ON_LEAVE', 'LEAVE_PAY_MISSING', 'BEFORE_HIRE', 'OUT_OF_PERIOD', 'NO_SALARY', 'PI_OVER', 'CONCURRENT_OVER'];
/** 사유 순서 (같은 수준 안에서 목록 정렬에도 사용) */
export const reasonRank = (code: IssueCode) => {
  const i = ORDER.indexOf(code);
  return i < 0 ? ORDER.length : i;
};

export interface Reason {
  code: IssueCode;
  level: 'error' | 'warning';
  /** 상태 칸 한 문장 */
  text: string;
  /** 펼친 행의 고칠 방법 한 문장 */
  hint: string;
}

export interface PersonStatus {
  /** 가장 심각한 수준. 없으면 정상 */
  level?: 'error' | 'warning';
  /** 상태 칸: 가장 심각한 사유 + '외 N건' */
  text: string;
  /** 마우스를 올리면 보이는 전체 목록 */
  title: string;
  reasons: Reason[];
}

/** 연봉 미입력: 급여 이력이 하나도 없는 인원. 금액은 계산하지 않고 '확인 필요'로 세며, 참여율·과제 수 점검은 그대로 (D52) */
export const hasNoSalary = (p: Person) => p.salaryHistory.length === 0;

/** 내부 과제 배정이 없는 인원: 계산할 금액이 없으므로 연봉 미입력은 문제가 아니라 참고(회색) */
export const isUnassigned = (d: Pick<Dataset, 'assignments'>, personId: string) => !d.assignments.some((a) => a.personId === personId);

/** 사람의 오류·경고(엔진 결과)를 사유 문장으로. 오류 > 경고, 같은 수준 안에서는 ORDER 순 */
export function personStatus(d: Dataset, r: CostReport, person: Person, s: RateSummary): PersonStatus {
  const issues = r.issues.filter((i) => i.personId === person.id && i.level !== 'info');
  const levelOf = (code: IssueCode): 'error' | 'warning' => (issues.some((i) => i.code === code && i.level === 'error') ? 'error' : 'warning');
  const codes = [...new Set(issues.map((i) => i.code))].sort((a, b) =>
    levelOf(a) === levelOf(b) ? reasonRank(a) - reasonRank(b) : levelOf(a) === 'error' ? -1 : 1,
  );
  const reasons = codes.map((code) => reasonFor(d, r, person, s, code, levelOf(code), issues));
  if (reasons.length === 0 && hasNoSalary(person) && isUnassigned(d, person.id))
    return { text: '배정 없음 · 연봉 미입력(참고)', title: '과제 배정이 없어 계산할 금액이 없음 · 배정하면 연봉이 필요함', reasons };
  if (reasons.length === 0) return { text: '정상', title: '오류·경고 없음', reasons };
  return {
    level: reasons[0]!.level,
    text: reasons[0]!.text + (reasons.length > 1 ? ` 외 ${reasons.length - 1}건` : ''),
    title: reasons.map((x) => `${x.level === 'error' ? '오류' : '경고'} · ${x.text}`).join('\n'),
    reasons,
  };
}

const EXCLUDED_LABEL: Partial<Record<IssueCode, string>> = {
  AFTER_RESIGN: '퇴사 후 배정',
  ON_LEAVE: '휴직 중 배정',
  LEAVE_PAY_MISSING: '출산휴가 지급액 미입력',
  BEFORE_HIRE: '입사 전 배정',
  OUT_OF_PERIOD: '과제 기간 밖 배정',
  NO_SALARY: '연봉 미입력',
};

function reasonFor(d: Dataset, r: CostReport, p: Person, s: RateSummary, code: IssueCode, level: 'error' | 'warning', issues: Issue[]): Reason {
  const fallback = issues.find((i) => i.code === code)!.message;

  if (code === 'RATE_OVER') {
    const text = `참여율 초과${s.overWithExternal ? '(외부 과제 포함)' : ''} · ${fmtRanges(s.overRanges, 1)}`;
    const g = worstExceed(r, p.id);
    if (!g) return { code, level, text, hint: fallback };
    const items = g.items.filter((i) => i.rateBp > 0); // 0%·미정은 합계에 영향 없음
    const ext = items.filter((i) => i.kind === 'external').length;
    const what = `${countWord(items.length)} 과제${ext > 0 ? `(외부 과제 ${ext}개 포함)` : ''}`;
    const others = r.personMonths.some(
      (m) => m.personId === p.id && m.totalBp > s.limitBp && (compareYm(m.month, g.start) < 0 || compareYm(g.end, m.month) < 0),
    );
    return {
      code,
      level,
      text,
      hint: `${fmtRange(g)} ${what} 합계가 ${bpToPct(g.totalBp)}예요. 한 과제를 ${(g.totalBp - s.limitBp) / 100}%p 줄이거나 기간을 조정하세요.${others ? ' 다른 초과 구간도 확인하세요.' : ''}`,
    };
  }

  if (code === 'PI_OVER' || code === 'CONCURRENT_OVER') {
    const ms = new Set(issues.filter((i) => i.code === code && i.month).map((i) => i.month!));
    const count = (m: PersonMonthRate) =>
      new Set(m.items.filter((i) => i.counted && (code === 'CONCURRENT_OVER' || i.role === 'PI')).map((i) => `${i.kind}:${i.id}`)).size;
    const max = r.personMonths.filter((m) => m.personId === p.id && ms.has(m.month)).reduce((n, m) => Math.max(n, count(m)), 0);
    const limit = code === 'PI_OVER' ? s.piLimit : s.projectLimit;
    const range = fmtRanges(monthRanges([...ms]), 1);
    return code === 'PI_OVER'
      ? {
          code,
          level,
          text: `책임자 과제 ${max}개 (상한 ${limit}개) · ${range}`,
          hint: `${range} 책임자 과제가 ${max}개예요(상한 ${limit}개). 책임자로 맡은 과제를 ${max - limit}개 줄이거나 기간을 조정하세요.`,
        }
      : {
          code,
          level,
          text: `동시수행 과제 ${max}개 (상한 ${limit}개) · ${range}`,
          hint: `${range} 동시수행 과제가 ${max}개예요(상한 ${limit}개, 외부 과제 포함). 과제를 ${max - limit}개 줄이거나 기간을 조정하세요.`,
        };
  }

  if (code === 'NO_SALARY' && hasNoSalary(p))
    return {
      code,
      level,
      text: '연봉 미입력 · 금액 계산 안 함',
      hint: '연봉이 비어 있어 인건비를 계산하지 않았어요. 인력 상세에서 연봉을 입력하세요.',
    };

  const label = EXCLUDED_LABEL[code];
  if (!label) return { code, level, text: ISSUE_LABEL[code], hint: fallback };
  // 계상 제외 달은 사람 기준으로 센다 (배정이 여러 건이어도 같은 달은 1개월)
  const ex = r.excluded.filter((e) => e.personId === p.id && e.reason === code);
  const distinct = monthRanges(ex.map((e) => e.month));
  const n = distinct.reduce((k, g) => k + g.months.length, 0);
  const text = n > 0 ? `${label} ${n}개월 (계상 제외)` : `${label} (계상 제외)`;
  if (n === 0) return { code, level, text, hint: fallback };

  const subject = eunNeun(fmtRanges(distinct, 2));
  switch (code) {
    case 'AFTER_RESIGN':
      return { code, level, text, hint: `${subject} 퇴사(${p.resignDate}) 후라 계상에서 빠졌어요. 배정 종료월을 ${euroRo(dateToYm(p.resignDate!))} 바꾸세요.` };
    case 'ON_LEAVE': {
      const set = new Set(ex.map((e) => e.month));
      const leaves = p.leaves.filter((l) => [...set].some((m) => compareYm(l.start, m) <= 0 && compareYm(m, l.end) <= 0));
      const desc = leaves.map((l) => `${l.type}(${fmtRange(l)})`).join(', ') || '휴직';
      return { code, level, text, hint: `${subject} ${desc} 기간이라 계상에서 빠졌어요. 배정 기간을 휴직 전후로 나누세요.` };
    }
    case 'LEAVE_PAY_MISSING':
      return { code, level, text, hint: `${subject} 출산전후휴가 월 지급액이 없어 계상에서 빠졌어요. 인력 상세에서 회사가 지급할 월 금액을 입력하세요.` };
    case 'BEFORE_HIRE':
      return { code, level, text, hint: `${subject} 입사(${p.hireDate}) 전이라 계상에서 빠졌어요. 배정 시작월을 ${euroRo(dateToYm(p.hireDate!))} 바꾸세요.` };
    case 'OUT_OF_PERIOD': {
      const names = [...new Set(ex.map((e) => d.projects.find((x) => x.id === e.projectId)?.name ?? e.projectId))].join(', ');
      return { code, level, text, hint: `${subject} '${names}' 과제 기간 밖이라 계상에서 빠졌어요. 배정 기간을 과제 기간 안으로 맞추세요.` };
    }
    default:
      return { code, level, text, hint: `${subject} 적용할 급여가 없어 계상에서 빠졌어요. 인력 상세에서 그 달부터 적용되는 급여 이력을 추가하세요.` };
  }
}

/** 초과 달 중 합계가 가장 큰 구간 (연속되고 구성이 같은 달끼리 묶음, 같으면 긴 구간) */
export function worstExceed(r: CostReport, personId: string): { start: YearMonth; end: YearMonth; totalBp: number; items: RateItem[] } | undefined {
  const over = new Set(r.issues.filter((i) => i.code === 'RATE_OVER' && i.personId === personId).map((i) => i.month));
  const months = r.personMonths.filter((m) => m.personId === personId && over.has(m.month)).sort((a, b) => compareYm(a.month, b.month));
  const key = (m: PersonMonthRate) => `${m.totalBp}|${m.items.map((i) => `${i.kind}:${i.id}:${i.assignmentId ?? ''}:${i.rateBp}`).join(',')}`;
  const groups: { key: string; start: YearMonth; end: YearMonth; totalBp: number; items: RateItem[] }[] = [];
  for (const m of months) {
    const last = groups.at(-1);
    if (last && last.key === key(m) && ymToIndex(m.month) === ymToIndex(last.end) + 1) last.end = m.month;
    else groups.push({ key: key(m), start: m.month, end: m.month, totalBp: m.totalBp, items: m.items });
  }
  const len = (g: { start: YearMonth; end: YearMonth }) => ymToIndex(g.end) - ymToIndex(g.start);
  const best = [...groups].sort((a, b) => b.totalBp - a.totalBp || len(b) - len(a))[0];
  return best && { start: best.start, end: best.end, totalBp: best.totalBp, items: best.items };
}

// ───────── 요약 3칸 ─────────

export interface Summary {
  errorPersons: number;
  warningPersons: number;
  /** 사람이 아닌 과제 단위 경고·오류(협약 인건비·현금 비율) 건수 */
  projectWarnings: number;
  /** 금액에서 빠진 연봉 미입력 인원 수·참여율 미정 배정 건수 (전체 기간) */
  missing: MissingInputs;
  /** 사람이 아닌 대상의 오류 건수 */
  projectErrors: number;
  /** 과제별 전체 기간 인건비 (엔진 값), 금액 큰 순 */
  projects: { projectId: string; name: string; total: number }[];
}

export function summarize(d: Dataset, r: CostReport): Summary {
  const worst = new Map<string, 'error' | 'warning'>();
  for (const i of r.issues) {
    if (!i.personId || i.level === 'info') continue;
    if (i.level === 'error' || !worst.has(i.personId)) worst.set(i.personId, i.level);
  }
  return {
    errorPersons: [...worst.values()].filter((x) => x === 'error').length,
    warningPersons: [...worst.values()].filter((x) => x === 'warning').length,
    projectWarnings: r.issues.filter((i) => !i.personId && i.level !== 'info').length,
    missing: missingInputs(d, r),
    projectErrors: r.issues.filter((i) => !i.personId && i.level === 'error').length,
    projects: d.projects
      .map((p) => ({ projectId: p.id, name: p.name || '(과제명 없음)', total: r.projects.find((x) => x.projectId === p.id)?.total.total ?? 0 }))
      .sort((a, b) => b.total - a.total),
  };
}

// ───────── 기타 ─────────

/** 배정 없음: 내부 배정도 외부 참여 과제도 없는 인원 (목록에서 기본 숨김) */
export const isIdle = (d: Dataset, personId: string) =>
  !d.assignments.some((a) => a.personId === personId) && !d.externalParticipations.some((x) => x.personId === personId);

/**
 * 잔여 칸의 글자 (D64). 달마다 같으면 '23%', 다르면 범위 '0~50%' + 처음 바뀌는 시점 '7월부터 50%'(줄어들면 '6월까지 50%').
 * 두 번 넘게 바뀌면 시점 뒤에 '등'. months = 월별 목록 '1~6월 0%, 7~12월 50%'. 구간이 해를 넘으면 '2027-07'처럼 연도까지.
 */
export function remainingText(v: Pick<Remaining, 'runs' | 'minBp' | 'varies'>): { range: string; since?: string; months?: string; label: string } {
  const min = v.minBp / 100;
  if (!v.varies) return { range: `${min}%`, label: `잔여 ${min}퍼센트` };
  const max = Math.max(...v.runs.map((r) => r.bp)) / 100;
  const sameYear = v.runs[0]!.start.slice(0, 4) === v.runs.at(-1)!.end.slice(0, 4);
  const at = (ym: YearMonth) => (sameYear ? `${Number(ym.slice(5))}월` : ym);
  const span = (r: { start: YearMonth; end: YearMonth }) => (r.start === r.end ? at(r.start) : sameYear ? `${Number(r.start.slice(5))}~${at(r.end)}` : fmtRange(r));
  // 휴직으로 끊긴 같은 값의 구간은 바뀐 것으로 세지 않음
  const steps = v.runs.filter((r, i) => i === 0 || r.bp !== v.runs[i - 1]!.bp);
  const next = steps[1]!;
  const before = v.runs[v.runs.indexOf(next) - 1]!;
  const first = next.bp > before.bp ? { when: `${at(next.start)}부터`, bp: next.bp } : { when: `${at(before.end)}까지`, bp: before.bp };
  const more = steps.length > 2;
  return {
    range: `${min}~${max}%`,
    since: `${first.when} ${bpToPct(first.bp)}${more ? ' 등' : ''}`,
    months: v.runs.map((r) => `${span(r)} ${bpToPct(r.bp)}`).join(', '),
    label: `잔여 ${min}에서 ${max}퍼센트, ${first.when} ${first.bp / 100}퍼센트${more ? ' 등' : ''}`,
  };
}

/** 잔여의 [3책5공 상한] 이유 (D58). 책임 과제 상한에만 닿았으면 참여연구원으로는 참여할 수 있음 */
export function limitHint(l: NonNullable<Remaining['limit']>): string {
  const parts = [
    ...(l.concurrent !== undefined ? [`새 과제에 추가 참여 불가(동시수행 ${l.concurrent}개)`] : []),
    ...(l.pi !== undefined ? [`새 과제의 연구책임자 불가(책임 과제 ${l.pi}개)${l.concurrent === undefined ? ' · 참여연구원은 가능' : ''}`] : []),
    ...(l.all ? [] : [`해당 달 ${fmtRanges(monthRanges(l.months))}`]),
  ];
  return parts.join(' · ');
}

/**
 * 펼친 행의 월 단가 내역 (A1, D51): '월 단가 4,000,000 = 연봉 48,000,000 ÷ 12'. 기준월에 적용되는 급여(없으면 가장 가까운 다음 이력).
 * 연봉 = 기본급 + 포함 항목. 급여가 없으면 undefined. mask를 주면 금액 자리에 그 글자 (D60)
 */
export function unitPriceText(p: Person, ym: YearMonth, mask?: string): string | undefined {
  const won = (n: number) => mask ?? fmtNum(n);
  const next = [...p.salaryHistory].sort((a, b) => compareYm(a.effectiveFrom, b.effectiveFrom))[0];
  const r = salaryForMonth(p, ym) ?? next;
  if (!r) return undefined;
  const annual = annualTotal(r.components);
  const monthly = Math.floor(annual / 12);
  const parts = [
    ...(annual !== r.components.baseSalary ? [`기본급 ${won(r.components.baseSalary)} + 포함 항목 ${won(annual - r.components.baseSalary)}`] : []),
    ...(p.salaryHistory.length > 1 && !r.openStart ? [`${r.effectiveFrom}부터 적용`] : []),
  ];
  return `월 단가 ${annual % 12 === 0 || mask ? '' : '약 '}${won(monthly)} = 연봉 ${won(annual)} ÷ 12${parts.length ? ` (${parts.join(' · ')})` : ''}`;
}

/** 계상 제외 달 (배정별) */
export function excludedByAssignment(r: CostReport): Map<string, ExcludedMonth[]> {
  const m = new Map<string, ExcludedMonth[]>();
  for (const e of r.excluded) m.set(e.assignmentId, [...(m.get(e.assignmentId) ?? []), e]);
  return m;
}