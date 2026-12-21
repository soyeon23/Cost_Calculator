/**
 * 계산기 화면용 순수 함수. 값은 모두 computeReport 결과(issues·personMonths·excluded·persons·projects)에서 옮긴다.
 * 화면은 두 질문에만 답한다: 전체 기간 총 인건비는 얼마인가 / 확인이 필요한 사람은 누구인가.
 */
import type { Dataset, Issue, IssueCode, Person, YearMonth } from '../../domain/types';
import { compareYm, dateToYm, ymToIndex } from '../../domain/yearMonth';
import type { ExcludedMonth } from '../../engine/cost';
import type { CostReport } from '../../engine/report';
import type { PersonMonthRate, RateItem } from '../../engine/validate';
import { resolvePreset } from '../../rules';
import { ISSUE_LABEL } from '../util';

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
  if (r.start === r.end) return r.start;
  return r.start.slice(0, 4) === r.end.slice(0, 4) ? `${r.start}~${r.end.slice(5)}` : `${r.start}~${r.end}`;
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

const ORDER: IssueCode[] = ['RATE_OVER', 'AFTER_RESIGN', 'ON_LEAVE', 'BEFORE_HIRE', 'OUT_OF_PERIOD', 'NO_SALARY', 'PI_OVER', 'CONCURRENT_OVER'];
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

/** 사람의 오류·경고(엔진 결과)를 사유 문장으로. 오류 > 경고, 같은 수준 안에서는 ORDER 순 */
export function personStatus(d: Dataset, r: CostReport, person: Person, s: RateSummary): PersonStatus {
  const issues = r.issues.filter((i) => i.personId === person.id && i.level !== 'info');
  const levelOf = (code: IssueCode): 'error' | 'warning' => (issues.some((i) => i.code === code && i.level === 'error') ? 'error' : 'warning');
  const codes = [...new Set(issues.map((i) => i.code))].sort((a, b) =>
    levelOf(a) === levelOf(b) ? reasonRank(a) - reasonRank(b) : levelOf(a) === 'error' ? -1 : 1,
  );
  const reasons = codes.map((code) => reasonFor(d, r, person, s, code, levelOf(code), issues));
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
  BEFORE_HIRE: '입사 전 배정',
  OUT_OF_PERIOD: '과제 기간 밖 배정',
  NO_SALARY: '급여 없음',
};

function reasonFor(d: Dataset, r: CostReport, p: Person, s: RateSummary, code: IssueCode, level: 'error' | 'warning', issues: Issue[]): Reason {
  const fallback = issues.find((i) => i.code === code)!.message;

  if (code === 'RATE_OVER') {
    const text = `참여율 초과${s.overWithExternal ? '(외부 과제 포함)' : ''} · ${fmtRanges(s.overRanges, 1)}`;
    const g = worstExceed(r, p.id);
    if (!g) return { code, level, text, hint: fallback };
    const items = g.items.filter((i) => i.rateBp > 0);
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
          text: `책임자 과제 초과 ${max}/${limit} · ${range}`,
          hint: `${range} 책임자 과제가 ${max}개예요(상한 ${limit}개). 책임자로 맡은 과제를 ${max - limit}개 줄이거나 기간을 조정하세요.`,
        }
      : {
          code,
          level,
          text: `동시수행 과제 초과 ${max}/${limit} · ${range}`,
          hint: `${range} 동시수행 과제가 ${max}개예요(상한 ${limit}개, 외부 과제 포함). 과제를 ${max - limit}개 줄이거나 기간을 조정하세요.`,
        };
  }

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
    case 'BEFORE_HIRE':
      return { code, level, text, hint: `${subject} 입사(${p.hireDate}) 전이라 계상에서 빠졌어요. 배정 시작월을 ${euroRo(dateToYm(p.hireDate))} 바꾸세요.` };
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
  /** 사람이 아닌 과제 단위 경고·오류(인건비 한도·현금 비율) 건수 */
  projectWarnings: number;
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
    projects: d.projects
      .map((p) => ({ projectId: p.id, name: p.name || '(과제명 없음)', total: r.projects.find((x) => x.projectId === p.id)?.total.total ?? 0 }))
      .sort((a, b) => b.total - a.total),
  };
}

// ───────── 기타 ─────────

/** 비참여: 내부 배정도 외부 참여 과제도 없는 인원 */
export const isIdle = (d: Dataset, personId: string) =>
  !d.assignments.some((a) => a.personId === personId) && !d.externalParticipations.some((x) => x.personId === personId);

/** 계상 제외 달 (배정별) */
export function excludedByAssignment(r: CostReport): Map<string, ExcludedMonth[]> {
  const m = new Map<string, ExcludedMonth[]>();
  for (const e of r.excluded) m.set(e.assignmentId, [...(m.get(e.assignmentId) ?? []), e]);
  return m;
}

/** 인력·과제의 전체 기간 계상액 (엔진 값, 없으면 0) */
export function personProjectTotal(r: CostReport, personId: string, projectId: string) {
  return r.persons.find((p) => p.personId === personId)?.byProject.find((x) => x.projectId === projectId)?.total ?? { cash: 0, inKind: 0, total: 0 };
}
