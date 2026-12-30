/** '참여율 현황' 표의 화면용 순수 함수 (D61, 개편 4차 G2 · D66): 보이는 열, 열 이름, 참여율 칸 글자 */
import type { Assignment, Dataset, Project } from '../../domain/types';
import { endDateOf, startDateOf } from '../../domain/yearMonth';
import { assumedProjectId, assumedScenarios } from '../../engine/assumptions';
import type { PairRate } from '../../engine/pairRate';
import { autoSpan, type YearCell } from '../../engine/yearRates';
import { COLUMN_LABEL, type FieldColumn } from '../people/model';
import { parseRate } from '../calculator/model';

/** [열 설정]으로 켜고 끄는 열 (기본 꺼짐). fund = 지급구분(현금/현물, 표시용) */
export const OPTIONAL_COLUMNS = ['position', 'hireDate', 'resignDate', 'fund'] as const;
export type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number];
export const OPTIONAL_LABEL: Record<OptionalColumn, string> = { position: COLUMN_LABEL.position, hireDate: COLUMN_LABEL.hireDate, resignDate: COLUMN_LABEL.resignDate, fund: '지급구분' };

/** 기준일에 그 과제가 진행 중인지. none = 과제 기간이 없음 */
export type ProjectState = 'active' | 'before' | 'ended' | 'none';

export interface RateColumn {
  kind: 'rate';
  key: string;
  projectId: string;
  /** 과제명 */
  label: string;
  /** 사업기간 */
  span?: { start: string; end: string };
  state: ProjectState;
}
export type SheetCol = { kind: FieldColumn; key: string; label: string } | { kind: 'fund'; key: 'fund'; label: string } | RateColumn;

export const projectName = (p: Pick<Project, 'name' | 'code'>) => p.name || p.code || '(과제명 없음)';

export function rateColumn(p: Project, date: string): RateColumn {
  const span = autoSpan(p, {}) ?? undefined;
  const state: ProjectState = !span ? 'none' : date < startDateOf(span.start) ? 'before' : date > endDateOf(span.end) ? 'ended' : 'active';
  return { kind: 'rate', key: p.id, projectId: p.id, label: projectName(p), ...(span ? { span } : {}), state };
}

export interface ColumnOptions {
  date: string;
  /** 고른 과제만 (끝난 과제여도 보임) */
  projectId?: string;
  shown?: Iterable<OptionalColumn>;
  /** 기준일에 끝난 과제도 보임 */
  showEnded?: boolean;
  /** 연봉 열을 뺌 (연봉을 가린 동안, D82) */
  hideAnnual?: boolean;
}

/** 표의 열을 왼쪽부터: 이름 · (직급) · (입사일) · 연봉 · (퇴사일) · (지급구분) · 과제마다 한 열 */
export function visibleColumns(d: Pick<Dataset, 'projects'>, o: ColumnOptions): SheetCol[] {
  const shown = new Set(o.shown);
  const field = (kind: FieldColumn): SheetCol => ({ kind, key: kind, label: COLUMN_LABEL[kind] });
  return [
    field('name'),
    ...(['position', 'hireDate'] as const).filter((c) => shown.has(c)).map(field),
    ...(o.hideAnnual ? [] : [field('annual')]),
    ...(shown.has('resignDate') ? [field('resignDate')] : []),
    ...(shown.has('fund') ? [{ kind: 'fund', key: 'fund', label: OPTIONAL_LABEL.fund } as const] : []),
    ...d.projects
      .filter((p) => o.projectId === undefined || p.id === o.projectId)
      .map((p) => rateColumn(p, o.date))
      .filter((c) => c.state !== 'ended' || o.showEnded || o.projectId !== undefined),
  ];
}

/** '가정 포함 보기'의 열 (읽기 전용, D80). d = withAssumptions를 거친 데이터 */
export const assumedColumns = (d: Pick<Dataset, 'projects' | 'capacityScenarios'>, date: string): RateColumn[] => {
  const ids = new Set(assumedScenarios(d).map((s) => assumedProjectId(s.id)));
  return d.projects.filter((p) => ids.has(p.id)).map((p) => ({ ...rateColumn(p, date), label: `(가정) ${projectName(p)}` }));
};

/** 지급구분 글자: '현금' · '현물' · '현금·현물' · 배정 없음 '' */
export function fundKindText(assignments: readonly Pick<Assignment, 'fundSource'>[]): string {
  const cash = assignments.some((a) => a.fundSource !== 'inKind');
  const inKind = assignments.some((a) => a.fundSource === 'inKind');
  return [cash && '현금', inKind && '현물'].filter(Boolean).join('·');
}

export const ROLE_LABEL = { member: '참여연구원', PI: '연구책임자' } as const;

export const rateLabel = (rate: number | null) => (rate === null ? '미정' : `${rate}%`);

/** 총기간 칸 글자: '' · '51%' · '미정' · '평균 40.9%' */
export function pairText(p: PairRate): string {
  if (p.kind === 'none') return '';
  if (p.kind === 'single') return rateLabel(p.rate);
  return p.averageBp === null ? '미정' : `평균 ${p.averageBp / 100}%`;
}

/** 연차 칸 글자: 빈칸(미참여) '' · '51%' · '미정' · '30→50%' · '30+20%' */
export function cellText(c: YearCell): string {
  if (c.kind === 'none') return '';
  if (c.kind === 'single') return rateLabel(c.rate);
  const plus = c.text.includes(' + ');
  const rates = c.assignments.map((a) => a.rate);
  const parts = rates.map((r) => (r === null ? '미정' : String(r)));
  return parts.join(plus ? '+' : '→') + (rates.at(-1) === null ? '' : '%');
}

/** 참여율 칸 입력: '' = 비우기, 숫자(끝의 % 허용), '?'·'미정' = 미정, 읽을 수 없으면 undefined */
export function readRateText(text: string): number | null | '' | undefined {
  const t = text.trim();
  if (t === '') return '';
  if (/^[?？]$/.test(t) || t === '미정') return null;
  const v = parseRate(t.replace(/\s*%$/, ''));
  return v === null ? undefined : v;
}
export const RATE_HINT = '0~100, 소수 둘째 자리까지 · 모르면 ? 또는 미정';
