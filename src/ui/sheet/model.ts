/** '인원·참여율' 표의 화면용 순수 함수 (수정 묶음 3, D61): 보이는 열, 열 이름, 참여율 칸 글자 */
import type { Dataset } from '../../domain/types';
import { sheetColumns, type SheetColumn } from '../../engine/rateSheet';
import type { YearCell } from '../../engine/yearRates';
import { COLUMN_LABEL, type Column } from '../people/model';
import { parseRate } from '../calculator/model';

/** [열 설정]으로 켜고 끄는 열 (기본 꺼짐) */
export const OPTIONAL_COLUMNS = ['position', 'hireDate', 'resignDate'] as const;
export type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number];

export interface RateColumn extends SheetColumn {
  kind: 'rate';
  /** '제조안전 3차' */
  label: string;
}
export type SheetCol = { kind: Column; key: string; label: string } | RateColumn;

/** 입력할 수 있는 열을 왼쪽부터: 이름 · (직급) · (입사일) · 연봉 · (퇴사일) · 과제 연차 */
export function visibleColumns(d: Pick<Dataset, 'projects'>, year: number | undefined, projectId: string | undefined, shown: ReadonlySet<OptionalColumn>): SheetCol[] {
  const field = (kind: Column): SheetCol => ({ kind, key: kind, label: COLUMN_LABEL[kind] });
  const name = new Map(d.projects.map((p) => [p.id, p.name || p.code || '(과제명 없음)']));
  return [
    field('name'),
    ...(['position', 'hireDate'] as const).filter((c) => shown.has(c)).map(field),
    field('annual'),
    ...(shown.has('resignDate') ? [field('resignDate')] : []),
    ...(year === undefined ? [] : sheetColumns(d, year, projectId)).map((c): RateColumn => ({ ...c, kind: 'rate', label: `${name.get(c.projectId)} ${c.projectYear}차` })),
  ];
}

export const ROLE_LABEL = { member: '참여연구원', PI: '연구책임자' } as const;

export const rateLabel = (rate: number | null) => (rate === null ? '미정' : `${rate}%`);

/** 칸 글자: 빈칸(미참여) '' · '51%' · '미정' · '30→50%' · '30+20%' */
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
