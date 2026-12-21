/**
 * 카드 화면용 순수 함수. 값은 모두 computeReport 결과(personMonths·issues·persons·projects)에서 옮긴다.
 * 금액은 전체 기간 엔진 값만 쓴다.
 */
import type { Assignment, Dataset, ExternalParticipation, Issue, IssueCode, Project, YearMonth } from '../../domain/types';
import { compareYm, ymToIndex } from '../../domain/yearMonth';
import type { ExcludedMonth } from '../../engine/cost';
import type { CostReport } from '../../engine/report';
import type { PersonMonthRate, RateItem } from '../../engine/validate';
import { resolvePreset } from '../../rules';

/** 과제 색: 오류(빨강)·경고(주황)와 헷갈리지 않는 녹색·청록·올리브·청회색 계열 */
export const PROJECT_COLORS = ['#1c6b3c', '#4b6b57', '#2a7f86', '#7a8a2e', '#55708c', '#8a6a4a', '#76688a', '#3f8f6f'];
export const projectColor = (d: Pick<Dataset, 'projects'>, projectId: string) => {
  const i = d.projects.findIndex((p) => p.id === projectId);
  return PROJECT_COLORS[(i < 0 ? 0 : i) % PROJECT_COLORS.length]!;
};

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

export interface RateSummary {
  /** 월 참여율 합계 최댓값(bp). 참여가 없으면 0 */
  maxBp: number;
  /** 최댓값인 달의 구간 */
  maxRanges: { start: YearMonth; end: YearMonth }[];
  /** 최댓값인 첫 달의 구성 (막대) */
  maxItems: RateItem[];
  /** 달마다 합계가 다른지 */
  varies: boolean;
  /** RATE_OVER(엔진 판정)인 달의 구간 */
  overRanges: { start: YearMonth; end: YearMonth; months: YearMonth[] }[];
  /** 과제 수(외부 포함, 미산입·0% 제외) 최댓값과 그 사람에게 적용되는 상한(가장 엄격한 값) */
  maxProjects: number;
  projectLimit: number;
  piLimit: number;
  /** 막대 전체 폭 = 참여율 상한(bp) */
  limitBp: number;
  /** 과제 수 산입 / 제외 (배정·외부 과제 기간 전체, 엔진의 counted 값) */
  countedNames: string[];
  excludedNames: string[];
  /** 과제 수가 최대인 달의 구간 */
  maxProjectRanges: { start: YearMonth; end: YearMonth }[];
}

export function rateSummary(d: Dataset, r: CostReport, personId: string): RateSummary {
  const months = r.personMonths.filter((m) => m.personId === personId);
  const maxBp = months.reduce((s, m) => Math.max(s, m.totalBp), 0);
  const maxMonths = months.filter((m) => m.totalBp === maxBp && maxBp > 0);
  const overMonths = r.issues.filter((i) => i.code === 'RATE_OVER' && i.personId === personId && i.month).map((i) => i.month!);
  const counted = (m: PersonMonthRate) => new Set(m.items.filter((i) => i.counted).map((i) => `${i.kind}:${i.id}`)).size;
  const limits = personPresets(d, personId);
  const maxProjects = months.reduce((s, m) => Math.max(s, counted(m)), 0);
  const counted_ = new Map<string, string>();
  const excluded = new Map<string, string>();
  for (const m of months) {
    for (const i of m.items) {
      const key = `${i.kind}:${i.id}`;
      const name = itemName(d, i);
      if (i.counted) counted_.set(key, name);
      else if (!excluded.has(key)) {
        const p = i.kind === 'project' ? d.projects.find((x) => x.id === i.id) : undefined;
        excluded.set(key, `${name}(${p && !p.countsTowardLimit ? '3책5공 미산입' : '0%'})`);
      }
    }
  }
  // 같은 과제가 다른 배정에서는 산입되면 제외 목록에서 뺀다
  for (const k of counted_.keys()) excluded.delete(k);
  return {
    countedNames: [...counted_.values()],
    excludedNames: [...excluded.values()],
    maxProjectRanges: maxProjects > 0 ? monthRanges(months.filter((m) => counted(m) === maxProjects).map((m) => m.month)) : [],
    maxBp,
    maxRanges: monthRanges(maxMonths.map((m) => m.month)),
    maxItems: maxMonths[0]?.items ?? [],
    varies: new Set(months.map((m) => m.totalBp)).size > 1,
    overRanges: monthRanges(overMonths),
    maxProjects,
    projectLimit: Math.min(...limits.map((p) => p.maxConcurrentProjects)),
    piLimit: Math.min(...limits.map((p) => p.maxPIProjects)),
    limitBp: Math.round(Math.min(...limits.map((p) => p.maxTotalRate)) * 100),
  };
}

/** 그 사람이 배정된 과제들의 프리셋 (없으면 기본 프리셋) */
function personPresets(d: Dataset, personId: string) {
  const ids = new Set(d.assignments.filter((a) => a.personId === personId).map((a) => a.projectId));
  const presets = d.projects.filter((p) => ids.has(p.id)).map((p) => resolvePreset(d.presets, p.rulePresetId));
  return presets.length > 0 ? presets : [resolvePreset(d.presets, undefined)];
}

/** 상태 배지 문구: 사실만 (목표처럼 표현하지 않음) */
export function statusLabel(s: RateSummary): { text: string; over: boolean } {
  if (s.overRanges.length > 0) {
    return { text: `상한 초과 ${bpToPct(s.maxBp)}${s.varies ? ` (${fmtRanges(s.maxRanges, 1)})` : ''}`, over: true };
  }
  if (s.maxBp === 0) return { text: '참여 없음', over: false };
  return { text: s.varies ? `최대 ${bpToPct(s.maxBp)} (${fmtRanges(s.maxRanges, 1)})` : `합계 ${bpToPct(s.maxBp)}`, over: false };
}

/** 초과 구간: 연속된 초과 달 중 겹친 배정 구성이 같은 달끼리 묶음 */
export interface ExceedGroup {
  start: YearMonth;
  end: YearMonth;
  totalBp: number;
  items: { item: RateItem; assignment?: Assignment; external?: ExternalParticipation; project?: Project }[];
}

export function exceedGroups(d: Dataset, r: CostReport, personId: string): ExceedGroup[] {
  const over = new Set(r.issues.filter((i) => i.code === 'RATE_OVER' && i.personId === personId).map((i) => i.month));
  const months = r.personMonths.filter((m) => m.personId === personId && over.has(m.month)).sort((a, b) => compareYm(a.month, b.month));
  const key = (m: PersonMonthRate) => `${m.totalBp}|${m.items.map((i) => `${i.kind}:${i.id}:${i.assignmentId ?? ''}:${i.rateBp}`).join(',')}`;
  const groups: (ExceedGroup & { key: string })[] = [];
  for (const m of months) {
    const last = groups.at(-1);
    const k = key(m);
    if (last && last.key === k && ymToIndex(m.month) === ymToIndex(last.end) + 1) {
      last.end = m.month;
      continue;
    }
    groups.push({
      key: k,
      start: m.month,
      end: m.month,
      totalBp: m.totalBp,
      items: m.items.map((item) =>
        item.kind === 'project'
          ? { item, assignment: d.assignments.find((a) => a.id === item.assignmentId), project: d.projects.find((p) => p.id === item.id) }
          : { item, external: d.externalParticipations.find((x) => x.id === item.id) },
      ),
    });
  }
  return groups.map(({ key: _k, ...g }) => g);
}

/** 계상 제외 달 요약 (배정별) */
export function excludedByAssignment(r: CostReport): Map<string, ExcludedMonth[]> {
  const m = new Map<string, ExcludedMonth[]>();
  for (const e of r.excluded) m.set(e.assignmentId, [...(m.get(e.assignmentId) ?? []), e]);
  return m;
}

/** 이니셜 원 글자: 성(첫 글자) 한 글자. 영문은 대문자 */
export function initials(name: string): string {
  const t = name.trim();
  return t === '' ? '?' : t[0]!.toUpperCase();
}

/** 인력·과제의 전체 기간 계상액 (엔진 값, 없으면 0) */
export function personProjectTotal(r: CostReport, personId: string, projectId: string) {
  return r.persons.find((p) => p.personId === personId)?.byProject.find((x) => x.projectId === projectId)?.total ?? { cash: 0, inKind: 0, total: 0 };
}


function itemName(d: Dataset, i: RateItem): string {
  if (i.kind === 'external') return `[외부] ${d.externalParticipations.find((x) => x.id === i.id)?.title || '외부 과제'}`;
  return d.projects.find((x) => x.id === i.id)?.name || '(과제명 없음)';
}

/** 과제 수 배지 말풍선: '산입: 과제 A / 제외: 과제 C(3책5공 미산입)' */
export function countTitle(s: RateSummary): string {
  const lines = [`산입: ${s.countedNames.join(', ') || '없음'}${s.excludedNames.length ? ` / 제외: ${s.excludedNames.join(', ')}` : ''}`];
  if (s.maxProjects > 0) lines.push(`같은 달 최대 ${s.maxProjects}개 (${fmtRanges(s.maxProjectRanges)}) · 상한 ${s.projectLimit}개`);
  lines.push('외부 과제 포함 · 3책5공 미산입 과제·0% 배정 제외');
  return lines.join('\n');
}

/**
 * 상태 배지 사유: 그 사람의 오류·경고(엔진 검증 결과)를 우선 표시. 오류 > 경고 > 참여율.
 * 계상 제외 오류의 개월 수는 엔진의 excluded(배정·월 단위, 사유 1개)에서 센다.
 */
const BADGE_ORDER: IssueCode[] = ['RATE_OVER', 'AFTER_RESIGN', 'ON_LEAVE', 'BEFORE_HIRE', 'OUT_OF_PERIOD', 'NO_SALARY', 'PI_OVER', 'CONCURRENT_OVER'];
const EXCLUDED_TEXT: Partial<Record<IssueCode, string>> = {
  AFTER_RESIGN: '퇴사 후 배정',
  ON_LEAVE: '휴직 중 배정',
  BEFORE_HIRE: '입사 전 배정',
  OUT_OF_PERIOD: '과제 기간 밖 배정',
  NO_SALARY: '급여 없음',
};

export interface BadgeInfo {
  /** 배지·카드 테두리 색 (같은 이유를 가리킴) */
  level?: 'error' | 'warning';
  text: string;
  /** 마우스를 올리면 보이는 전체 목록 */
  title: string;
  reasons: string[];
}

export function badgeInfo(d: Dataset, r: CostReport, personId: string, s: RateSummary, personIssues: readonly Issue[]): BadgeInfo {
  const issues = personIssues.filter((i) => i.level !== 'info');
  const months = r.personMonths.filter((m) => m.personId === personId);
  const codeMonths = (code: IssueCode) => issues.filter((i) => i.code === code && i.month).map((i) => i.month!);
  const reasons: { level: 'error' | 'warning'; text: string }[] = [];
  const codes = [...new Set(issues.map((i) => i.code))].sort((a, b) => rank(a) - rank(b));
  for (const code of codes) {
    const level = issues.find((i) => i.code === code)!.level as 'error' | 'warning';
    let text: string;
    if (code === 'RATE_OVER') {
      text = `상한 초과 ${bpToPct(s.maxBp)} (${fmtRanges(s.overRanges, 1)})`;
    } else if (code === 'PI_OVER' || code === 'CONCURRENT_OVER') {
      const ms = new Set(codeMonths(code));
      const count = (m: PersonMonthRate) =>
        new Set(m.items.filter((i) => i.counted && (code === 'CONCURRENT_OVER' || i.role === 'PI')).map((i) => `${i.kind}:${i.id}`)).size;
      const max = months.filter((m) => ms.has(m.month)).reduce((n, m) => Math.max(n, count(m)), 0);
      const limit = code === 'PI_OVER' ? s.piLimit : s.projectLimit;
      text = `${code === 'PI_OVER' ? '책임자' : '동시수행'} ${max}/${limit} (${fmtRanges(monthRanges([...ms]), 1)})`;
    } else if (EXCLUDED_TEXT[code]) {
      const n = r.excluded.filter((e) => e.personId === personId && e.reason === code).length;
      text = n > 0 ? `${EXCLUDED_TEXT[code]} ${n}개월` : EXCLUDED_TEXT[code]!;
    } else {
      text = issues.find((i) => i.code === code)!.message;
    }
    reasons.push({ level, text });
  }
  if (reasons.length === 0) {
    const st = statusLabel(s);
    return { text: st.text, title: '월 참여율 합계 (외부 과제 포함)', reasons: [] };
  }
  const level = reasons.some((x) => x.level === 'error') ? 'error' : 'warning';
  return {
    level,
    text: reasons[0]!.text + (reasons.length > 1 ? ` 외 ${reasons.length - 1}건` : ''),
    title: reasons.map((x) => `${x.level === 'error' ? '오류' : '경고'} ${x.text}`).join('\n'),
    reasons: reasons.map((x) => x.text),
  };
}

const rank = (code: IssueCode) => {
  const i = BADGE_ORDER.indexOf(code);
  return i < 0 ? BADGE_ORDER.length : i;
};

/** 비참여: 내부 배정도 외부 참여 과제도 없는 인원 */
export const isIdle = (d: Dataset, personId: string) =>
  !d.assignments.some((a) => a.personId === personId) && !d.externalParticipations.some((x) => x.personId === personId);
