/**
 * 출력 양식 (B4, D43). 순수 함수: 엔진 값(계상표 셀 · 협약 기준 스냅샷)을 서식 모양으로 묶기만 한다.
 * - 별지 제3호서식(영리기관의 현금 계상 인건비 관리 계획 및 현황): `docs/form-3-spec.md`
 *   원래계획 = 가장 최근 협약 기준, 변경 후 = 지금 계산. 천 원 미만 절사 후 합계를 다시 냄(합계 = A + B + C).
 * - 당초·변경 비교표(부록 예시 1 형식): 왼쪽 당초(최신 협약 기준의 구간 행), 오른쪽 변경(지금의 구간 행).
 */
import type { AgreementRow, Dataset, FundSource, Project, ProjectPeriod } from '../domain/types';
import { DATE_RE, daysInMonth, endDateOf, startDateOf, ymOf } from '../domain/yearMonth';
import { createAgreementSnapshot, latestAgreement } from '../engine/agreement';
import { effectiveRounding } from '../engine/cost';
import type { CostReport } from '../engine/report';
import { dayAfter } from '../engine/split';
import { FUND_SOURCE_LABEL } from '../engine/suggest';
import { resolvePreset } from '../rules';

// ───────── 공통 ─────────

const dot = (date: string) => date.replaceAll('-', '.');
const toThousand = (won: number) => Math.floor(won / 1000);

/** 기간 길이 'N년 M월' (남는 날이 있으면 ' D일'). 2026.04.01~2028.12.31 → 2년 9월 */
export function durationText(start: string, end: string): string {
  const s = startDateOf(start);
  const e1 = dayAfter(endDateOf(end));
  const [sy, sm, sd] = s.split('-').map(Number) as [number, number, number];
  const [ey, em, ed] = e1.split('-').map(Number) as [number, number, number];
  let months = (ey - sy) * 12 + (em - sm);
  let days = ed - sd;
  if (days < 0) {
    months -= 1;
    const prev = em === 1 ? `${ey - 1}-12` : `${ey}-${String(em - 1).padStart(2, '0')}`;
    days += daysInMonth(prev);
  }
  return `${Math.floor(months / 12)}년 ${months % 12}월${days > 0 ? ` ${days}일` : ''}`;
}

const periodText = (start: string, end: string) => `${dot(startDateOf(start))} ~ ${dot(endDateOf(end))} (${durationText(start, end)})`;

const spanOf = (periods: readonly ProjectPeriod[]) => {
  const sorted = [...periods].sort((a, b) => a.year - b.year);
  return sorted.length ? { start: sorted[0]!.start, end: sorted.at(-1)!.end } : undefined;
};

// ───────── 별지 제3호서식 ─────────

export const FORM3_TITLE = '영리기관의 현금 계상 인건비 관리 계획 및 현황';
/** 회사명이 비어 있을 때 (연구개발기관명·연구책임자 소속이 빈칸) */
export const COMPANY_NAME_MISSING = '설정에서 회사명을 입력하세요 (연구개발기관명·연구책임자 소속이 빈칸)';
export const FORM3_COLUMNS = [
  { key: 'A', label: 'A. 중소·중견기업이 신규로 채용한 참여연구자에 대한 현금지급 인건비', source: 'cashNewHire' },
  { key: 'B', label: 'B. 전문연구사업자로 신고한 연구개발기관에 소속된 참여연구자에 대한 현금지급 인건비', source: 'cashSpecialist' },
  { key: 'C', label: 'C. 중앙행정기관의 장이 인건비의 현금 계상이 필요하다고 인정하는 참여연구자의 현금지급 인건비', source: 'cashMinistry' },
] as const;
/** 서식 각주 (원문 그대로. 원문 A·B의 '제64조제4항'은 본문 제65조④ — 화면 안내에서만 제65조④로 씀) */
export const FORM3_NOTES = [
  "* '원래계획 금액'은 연구개발과제 협약 체결 시 계획한 금액을 입력. 다만, 협약 체결 시 계획한 금액이 변경된 경우라면 현행 계획 금액을 입력",
  "  '변경 후 금액'에 협약 변경으로 변경하고자 하는 금액을 입력",
  '** A는 국가연구개발사업 연구개발비 사용기준 제64조제4항제1호에 따라 신규로 채용한 참여연구자는 채용일부터 연구개발과제 공고일까지의 기간이 6개월 이내인 연구자를 포함',
  '** B는 국가연구개발사업 연구개발비 사용기준 제64조제4항제2호에 따라 전문연구사업자로 신고한 연구개발기관에 소속되어 해당 연구개발과제에 참여하는 연구자를 말함',
  '**** C는 국가연구개발사업 연구개발비 사용 기준 제65조 제4항제3호, 제4호, 제5호, 제6호 따라 중앙행정기관의 장이 인건비의 현금 계상이 필요하다고 인정하는 참여연구자에 대한 인건비',
  '***** 연구개발과제의 단계 구성에 따라 행을 추가·삭제할 수 있음',
];

/** 천 원 단위 */
export interface Form3Amounts {
  A: number;
  B: number;
  C: number;
  /** A + B + C (절사된 값의 합) */
  sum: number;
}
export interface Form3Row {
  kind: 'total' | 'stage' | 'year';
  /** '전체기간' · '1단계 계' · '1년차' */
  label: string;
  /** 연차 행이 속한 단계 이름 (단계 있는 과제) */
  stage?: string;
  /** 연차 행의 과제 연차 번호 */
  projectYear?: number;
  /** 원래계획 (협약 기준 없으면 undefined = 빈칸) */
  original?: Form3Amounts;
  changed: Form3Amounts;
}
export interface Form3 {
  projectId: string;
  businessName: string;
  projectName: string;
  orgName: string;
  piAffiliation: string;
  piName: string;
  /** '전체' 기간 */
  periodText: string;
  /** 단계별 기간 (단계 있는 과제만) */
  stagePeriods: { name: string; text: string }[];
  rows: Form3Row[];
  /** 원래계획의 협약 기준 (없으면 '협약 기준 미저장') */
  agreement?: { label: string; savedAt: string };
  /** 수신 'OOO의 장 귀하'의 OOO */
  recipient: string;
}

const zero = (): Form3Amounts => ({ A: 0, B: 0, C: 0, sum: 0 });
const add = (x: Form3Amounts, y: Form3Amounts): Form3Amounts => ({ A: x.A + y.A, B: x.B + y.B, C: x.C + y.C, sum: x.sum + y.sum });

/** 연차 × 재원 금액(원) → 연차별 천 원 금액 (재원마다 절사 후 합계) */
function byYear(cells: readonly { projectYear: number; fundSource: FundSource; amount: number }[]): Map<number, Form3Amounts> {
  const won = new Map<number, Record<'A' | 'B' | 'C', number>>();
  for (const c of cells) {
    const col = FORM3_COLUMNS.find((x) => x.source === c.fundSource)?.key;
    if (!col) continue; // 현물은 서식에 없음
    const m = won.get(c.projectYear) ?? { A: 0, B: 0, C: 0 };
    m[col] += c.amount;
    won.set(c.projectYear, m);
  }
  const out = new Map<number, Form3Amounts>();
  for (const [y, m] of won) {
    const A = toThousand(m.A);
    const B = toThousand(m.B);
    const C = toThousand(m.C);
    out.set(y, { A, B, C, sum: A + B + C });
  }
  return out;
}

const cellsOf = (r: Pick<CostReport, 'cells'>, projectId: string) =>
  r.cells.filter((c) => c.projectId === projectId).map((c) => ({ projectYear: c.projectYear, fundSource: c.fundSource, amount: c.amount }));

/** 별지 제3호서식에 넣을 과제: 지금 또는 협약 기준에 현금이 있는 과제 */
export function hasCash(r: Pick<CostReport, 'cells'>, p: Project): boolean {
  return r.cells.some((c) => c.projectId === p.id && c.fundSource !== 'inKind' && c.amount > 0) || !!latestAgreement(p)?.cells.some((c) => c.fundSource !== 'inKind' && c.amount > 0);
}

/** asOf: 연구책임자 판단 기준일 YYYY-MM-DD (그날 책임자, 없으면 과제의 모든 책임자) */
export function buildForm3(d: Dataset, r: Pick<CostReport, 'cells'>, projectId: string, asOf: string): Form3 {
  const p = d.projects.find((x) => x.id === projectId);
  if (!p) throw new Error(`과제를 찾을 수 없음: ${projectId}`);
  const snap = latestAgreement(p);
  const cur = byYear(cellsOf(r, projectId));
  const orig = snap ? byYear(snap.cells) : undefined;
  const years = [...new Set([...p.periods.map((x) => x.year), ...(snap?.periods.map((x) => x.year) ?? [])])].sort((a, b) => a - b);
  const row = (kind: Form3Row['kind'], label: string, ys: number[], extra: Partial<Form3Row> = {}): Form3Row => ({
    kind,
    label,
    ...extra,
    ...(orig ? { original: ys.reduce((s, y) => add(s, orig.get(y) ?? zero()), zero()) } : {}),
    changed: ys.reduce((s, y) => add(s, cur.get(y) ?? zero()), zero()),
  });

  const rows: Form3Row[] = [row('total', '전체기간', years)];
  const stages = [...(p.stages ?? [])].sort((a, b) => a.fromYear - b.fromYear);
  if (stages.length === 0) {
    for (const y of years) rows.push(row('year', `${y}년차`, [y], { projectYear: y }));
  } else {
    const covered = new Set<number>();
    for (const s of stages) {
      const ys = years.filter((y) => y >= s.fromYear && y <= s.toYear);
      ys.forEach((y) => covered.add(y));
      rows.push(row('stage', `${s.name} 계`, ys, { stage: s.name }));
      ys.forEach((y, i) => rows.push(row('year', `${i + 1}년차`, [y], { stage: s.name, projectYear: y })));
    }
    for (const y of years.filter((y) => !covered.has(y))) rows.push(row('year', `${y}년차`, [y], { projectYear: y }));
  }

  const people = new Map(d.persons.map((x) => [x.id, x]));
  const pis = d.assignments.filter((a) => a.projectId === p.id && a.role === 'PI');
  const now = pis.filter((a) => startDateOf(a.start) <= asOf && asOf <= endDateOf(a.end));
  const piName = [...new Set((now.length ? now : pis).map((a) => people.get(a.personId)?.name ?? ''))].filter(Boolean).join('·');
  const span = spanOf(p.periods);
  const company = d.company.name?.trim() ?? '';
  return {
    projectId: p.id,
    businessName: p.businessName ?? '',
    projectName: p.name,
    orgName: company,
    piAffiliation: piName ? company : '',
    piName,
    periodText: span ? periodText(span.start, span.end) : '',
    stagePeriods: stages.flatMap((s) => {
      const ps = p.periods.filter((x) => x.year >= s.fromYear && x.year <= s.toYear);
      const sp = spanOf(ps);
      return sp ? [{ name: s.name, text: periodText(sp.start, sp.end) }] : [];
    }),
    rows,
    ...(snap ? { agreement: { label: snap.label, savedAt: snap.savedAt } } : {}),
    recipient: p.agency.trim() || 'OOO',
  };
}

// ───────── 당초·변경 비교표 ─────────

export interface CompareRow {
  /** 인력구분 = 재원 전체 이름 */
  fund: string;
  position: string;
  name: string;
  /** 연봉 (천 원) */
  salary: number;
  /** 참여기간 'M.D~M.D (N개월)' */
  period: string;
  rate: number;
  /** 지급액 (천 원) */
  amount: number;
}
export interface CompareYear {
  projectYear: number;
  before: CompareRow[];
  after: CompareRow[];
  /** 합계 (천 원): 구간 행별 천 원 과제는 행 합계 = 계상액, 그 밖은 계상표 셀 합 */
  beforeTotal: number;
  afterTotal: number;
}
export interface Comparison {
  projectId: string;
  agreement: { label: string; savedAt: string };
  years: CompareYear[];
  /** 행 합계와 계상액이 다를 수 있는 과제의 안내 (구간 행별 천 원이 아닌 과제) */
  note?: string;
}

const fmtMonths = (m: number) => `${Math.round(m * 100) / 100}`;

/** 참여기간: 같은 해면 'M.D~M.D', 해가 다르면 'YYYY.M.D~YYYY.M.D' + (N개월) */
function rowPeriod(r: Pick<AgreementRow, 'start' | 'end' | 'months'>): string {
  const s = DATE_RE.test(r.start) ? r.start : `${r.start}-01`;
  const e = DATE_RE.test(r.end) ? r.end : `${r.end}-${String(daysInMonth(ymOf(r.end))).padStart(2, '0')}`;
  const md = (x: string, withYear: boolean) => {
    const [y, m, dd] = x.split('-').map(Number) as [number, number, number];
    return `${withYear ? `${y}.` : ''}${m}.${dd}`;
  };
  const withYear = s.slice(0, 4) !== e.slice(0, 4);
  return `${md(s, withYear)}~${md(e, withYear)} (${fmtMonths(r.months)}개월)`;
}

const toCompareRow = (r: AgreementRow): CompareRow => ({
  fund: FUND_SOURCE_LABEL[r.fundSource],
  position: r.position,
  name: r.name,
  salary: toThousand(r.annualSalary),
  period: rowPeriod(r),
  rate: r.rate,
  amount: toThousand(r.amount),
});

/** 협약 기준이 있는 과제만 (없으면 undefined) */
export function buildComparison(d: Dataset, r: Pick<CostReport, 'cells' | 'issues'>, projectId: string): Comparison | undefined {
  const p = d.projects.find((x) => x.id === projectId);
  const snap = p && latestAgreement(p);
  if (!p || !snap) return undefined;
  const now = createAgreementSnapshot(d, r, projectId, { id: 'now', label: '', savedAt: '2000-01-01T00:00' });
  const rule = effectiveRounding(p, resolvePreset(d.presets, p.rulePresetId));
  const rowsAreAmounts = rule.unit === 1000 && rule.position === 'row' && p.costMethod !== 'finalRate';
  const years = [...new Set([...snap.rows.map((x) => x.projectYear), ...now.rows.map((x) => x.projectYear), ...snap.cells.map((x) => x.projectYear), ...now.cells.map((x) => x.projectYear)])].sort((a, b) => a - b);
  const total = (rows: AgreementRow[], cells: { projectYear: number; amount: number }[], y: number) =>
    rowsAreAmounts ? rows.filter((x) => x.projectYear === y).reduce((s, x) => s + toThousand(x.amount), 0) : toThousand(cells.filter((c) => c.projectYear === y).reduce((s, c) => s + c.amount, 0));
  return {
    projectId,
    agreement: { label: snap.label, savedAt: snap.savedAt },
    years: years.map((y) => ({
      projectYear: y,
      before: snap.rows.filter((x) => x.projectYear === y).map(toCompareRow),
      after: now.rows.filter((x) => x.projectYear === y).map(toCompareRow),
      beforeTotal: total(snap.rows, snap.cells, y),
      afterTotal: total(now.rows, now.cells, y),
    })),
    ...(rowsAreAmounts ? {} : { note: '합계는 계상표 금액(천 원 미만 절사) — 이 과제의 반올림 위치·표기 방식에서는 행 지급액의 합과 다를 수 있음' }),
  };
}
