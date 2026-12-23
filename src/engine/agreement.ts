/**
 * 협약 기준 스냅샷과 변경 비교 (B1, D41). 순수 함수.
 * - 스냅샷 = 저장 시점의 계산 결과(연차 × 재원 금액, 구간 행)를 고정한 것. 원래계획(별지 제3호서식) = 가장 최근 스냅샷
 * - 비교는 연차별: 현금 합계가 바뀌거나 신규채용 현금이 줄면 '사전 승인 필요(제73조①제4호)' 경고
 */
import type { AgreementRow, AgreementSnapshot, Dataset, FundSource, Issue, Person, Project } from '../domain/types';
import { daysInMonth, endDayOf, startDayOf, ymOf } from '../domain/yearMonth';
import { computeRows, type CostCell } from './aggregate';
import { computeCostLines, findPeriod, partialMonthOf } from './cost';
import type { CostReport } from './report';

export const latestAgreement = (p: Pick<Project, 'agreements'>): AgreementSnapshot | undefined => p.agreements?.at(-1);

const isCash = (s: FundSource) => s !== 'inKind';

/** 구간 행의 표시용 시작·종료: 그 달의 계상 시작·종료일이 1일·말일이면 YYYY-MM, 아니면 YYYY-MM-DD */
function rowBounds(month: string, kind: 'start' | 'end', a: { start: string; end: string }, period: { start: string; end: string }, person: Person | undefined, dayBased: boolean): string {
  const dim = daysInMonth(month);
  let day: number;
  if (kind === 'start') {
    day = Math.max(ymOf(a.start) === month ? startDayOf(a.start) : 1, ymOf(period.start) === month ? startDayOf(period.start) : 1);
    if (dayBased && person?.hireDate && ymOf(person.hireDate) === month) day = Math.max(day, startDayOf(person.hireDate));
    return day === 1 ? month : `${month}-${String(day).padStart(2, '0')}`;
  }
  day = Math.min(ymOf(a.end) === month ? endDayOf(a.end) : dim, ymOf(period.end) === month ? endDayOf(period.end) : dim);
  if (dayBased && person?.resignDate && ymOf(person.resignDate) === month) day = Math.min(day, endDayOf(person.resignDate));
  return day === dim ? month : `${month}-${String(day).padStart(2, '0')}`;
}

/** 저장 시점의 계산 결과로 스냅샷을 만든다 (report = computeReport(data)) */
export function createAgreementSnapshot(
  data: Dataset,
  report: Pick<CostReport, 'cells' | 'issues'>,
  projectId: string,
  meta: { id: string; label: string; savedAt: string },
): AgreementSnapshot {
  const project = data.projects.find((p) => p.id === projectId);
  if (!project) throw new Error(`과제를 찾을 수 없음: ${projectId}`);
  const persons = new Map(data.persons.map((p) => [p.id, p]));
  const assignments = new Map(data.assignments.map((a) => [a.id, a]));

  const sums = new Map<string, { projectYear: number; fundSource: FundSource; amount: number }>();
  for (const c of report.cells) {
    if (c.projectId !== projectId) continue;
    const k = `${c.projectYear}|${c.fundSource}`;
    const s = sums.get(k) ?? { projectYear: c.projectYear, fundSource: c.fundSource, amount: 0 };
    s.amount += c.amount;
    sums.set(k, s);
  }
  const cells = [...sums.values()].sort((x, y) => x.projectYear - y.projectYear || x.fundSource.localeCompare(y.fundSource));

  const lines = computeCostLines(data).filter((l) => l.projectId === projectId);
  const dayBased = partialMonthOf(project) !== 'full';
  const rows: AgreementRow[] = computeRows(data, lines).map((r) => {
    const a = assignments.get(r.assignmentId)!;
    const person = persons.get(r.personId);
    const first = lines.find((l) => l.assignmentId === r.assignmentId && l.month === r.start && l.projectYear === r.projectYear)!;
    const period = findPeriod(project, r.start) ?? { start: r.start, end: r.end };
    const periodEnd = findPeriod(project, r.end) ?? period;
    return {
      personId: r.personId,
      name: person?.name ?? r.personId,
      position: person?.position ?? '',
      projectYear: r.projectYear,
      fundSource: r.fundSource,
      annualSalary: Number(first.base),
      start: rowBounds(r.start, 'start', a, period, person, dayBased),
      end: rowBounds(r.end, 'end', a, periodEnd, person, dayBased),
      months: r.months,
      rate: first.rateBp / 100,
      amount: r.amount,
    };
  });

  const errorCount = report.issues.filter((i) => i.level === 'error' && i.projectId === projectId).length;
  return {
    id: meta.id,
    savedAt: meta.savedAt,
    label: meta.label,
    periods: project.periods.map((p) => ({ ...p })),
    cells,
    rows,
    ...(errorCount > 0 ? { errorCount } : {}),
  };
}

export interface AgreementAmounts {
  /** 현금 3종 합 */
  cash: number;
  /** 현금-신규채용 */
  newHire: number;
  /** 현금 + 현물 */
  total: number;
}

export interface AgreementYearDiff {
  projectYear: number;
  base: AgreementAmounts;
  current: AgreementAmounts;
}

function amountsByYear(cells: readonly { projectYear: number; fundSource: FundSource; amount: number }[]): Map<number, AgreementAmounts> {
  const m = new Map<number, AgreementAmounts>();
  for (const c of cells) {
    const s = m.get(c.projectYear) ?? { cash: 0, newHire: 0, total: 0 };
    s.total += c.amount;
    if (isCash(c.fundSource)) s.cash += c.amount;
    if (c.fundSource === 'cashNewHire') s.newHire += c.amount;
    m.set(c.projectYear, s);
  }
  return m;
}

/** 최신 협약 기준과 지금 계산 결과의 연차별 금액 (기준·지금 중 한쪽에만 있는 연차는 0원). 스냅샷이 없으면 undefined */
export function compareAgreement(project: Project, cells: readonly CostCell[]): AgreementYearDiff[] | undefined {
  const snap = latestAgreement(project);
  if (!snap) return undefined;
  const base = amountsByYear(snap.cells);
  const current = amountsByYear(cells.filter((c) => c.projectId === project.id));
  const years = [...new Set([...base.keys(), ...current.keys(), ...project.periods.map((p) => p.year), ...snap.periods.map((p) => p.year)])].sort((x, y) => x - y);
  const zero = { cash: 0, newHire: 0, total: 0 };
  return years.map((projectYear) => ({ projectYear, base: base.get(projectYear) ?? zero, current: current.get(projectYear) ?? zero }));
}

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${won(Math.abs(n))}`;
export const PRIOR_APPROVAL = '사전 승인 필요(제73조①제4호)';

/**
 * AGREEMENT_CASH_CHANGED (warning, 과제 × 연차 1건): 협약 기준 대비 그 연차 현금 계상 인건비 합계가 바뀜
 * AGREEMENT_NEW_HIRE_DECREASED (warning, 과제 × 연차 1건): 그 연차 현금-신규채용 인건비가 줄어듦
 * 금액은 계상표와 같은 셀 합. 과제 경고(사람 없음)로 집계된다.
 */
export function validateAgreements(data: Dataset, cells: readonly CostCell[]): Issue[] {
  const out: Issue[] = [];
  for (const p of data.projects) {
    for (const d of compareAgreement(p, cells) ?? []) {
      if (d.base.cash !== d.current.cash) {
        out.push({
          level: 'warning',
          code: 'AGREEMENT_CASH_CHANGED',
          message: `[${p.name}] ${d.projectYear}차년도 현금 인건비 변경 — ${PRIOR_APPROVAL} (협약 기준 ${won(d.base.cash)} → 현재 ${won(d.current.cash)}, ${signed(d.current.cash - d.base.cash)})`,
          projectId: p.id,
          projectYear: d.projectYear,
        });
      }
      if (d.current.newHire < d.base.newHire) {
        out.push({
          level: 'warning',
          code: 'AGREEMENT_NEW_HIRE_DECREASED',
          message: `[${p.name}] ${d.projectYear}차년도 신규채용 현금 인건비 감액 — ${PRIOR_APPROVAL} (협약 기준 ${won(d.base.newHire)} → 현재 ${won(d.current.newHire)}, ${signed(d.current.newHire - d.base.newHire)})`,
          projectId: p.id,
          projectYear: d.projectYear,
        });
      }
    }
  }
  return out;
}
