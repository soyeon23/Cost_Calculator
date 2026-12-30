/**
 * 엑셀 내보내기. 시트 내용은 순수 함수(buildExcelSheets)로 만들고, SheetJS 변환(toWorkbook)은 분리한다.
 * 금액은 모두 computeReport가 돌려준 값 그대로 (반올림된 셀과 그 단순 합). 화면의 과제 필터와 무관하게 전체 과제.
 */
import type { WorkBook } from 'xlsx';
import type { CapacityScenario, Dataset, Issue, IssueLevel } from '../domain/types';
import type { CostSummary } from '../engine/aggregate';
import { CAPACITY_NOTICE, CAPACITY_REASON_LABEL, computeCapacity, type CapacityResult } from '../engine/capacity';
import { computeCapacityOptions, RAISE_TARGET_LABEL, RATE_READJUST_NOTICE, type CapacityOptions } from '../engine/capacityOptions';
import { computeNeededRaise, type NeededRaise } from '../engine/raiseNeeded';
import { fundAdjustList } from '../engine/fundAdjust';
import { FUND_SOURCE_LABEL } from '../engine/suggest';
import { DECIDED_ONLY_LABEL, excludedText, FUND_LABEL, impactYearTexts, NO_RAISE_TEXT, UNDECIDED_NOTE, UNDECIDED_TAG } from '../ui/capacity/model';
import { effectiveRounding, partialMonthOf } from '../engine/cost';
import type { CostReport } from '../engine/report';
import { DEFAULT_PRESET, resolvePreset } from '../rules';
import { ISSUE_LABEL } from '../ui/util';
import { buildComparison, buildForm3, COMPANY_NAME_MISSING, FORM3_COLUMNS, FORM3_NOTES, FORM3_TITLE, hasCash, type CompareRow, type Comparison, type Form3, type Form3Row } from './agreementForms';
import { fileStamp } from './fileName';

export type CellValue = string | number | null;
export interface SheetData {
  name: string;
  /** 0부터 센 행 번호: 열 머리글 행 */
  headerRow: number;
  rows: CellValue[][];
  /** 금액 열 번호 (숫자 형식 #,##0) */
  amountCols: number[];
  colWidths: number[];
  /** 칸마다 정하는 숫자 형식 (비율과 금액이 같은 열에 있을 때) */
  formats?: { r: number; c: number; z: string }[];
  /** 병합 칸 (0부터 센 행·열, 미완성 안내 줄을 포함한 최종 위치) */
  merges?: { s: { r: number; c: number }; e: { r: number; c: number } }[];
}
export interface ExcelExport {
  fileName: string;
  sheets: SheetData[];
}

const LEVEL_LABEL: Record<IssueLevel, string> = { error: '오류', warning: '경고', info: '참고' };
const LEVEL_ORDER: Record<IssueLevel, number> = { error: 0, warning: 1, info: 2 };
const ROUNDING_MODE = { floor: '절사', round: '반올림', ceil: '올림' } as const;
const ROUNDING_POSITION = { month: '월별', row: '구간 행별', cell: '사람·연차 셀별' } as const;
const PARTIAL_MONTH = { daily: '일할', half: '반월 (기관 관행 — 전문기관 지침 확인)', full: '한 달' } as const;
const amounts = (s: CostSummary): number[] => [s.cash, s.inKind, s.total];

export function incompleteNotice(r: CostReport): string | undefined {
  return r.isComplete ? undefined : `오류 ${r.errorCount}건이 있어 확정값이 아닙니다`;
}

export function excelFileName(r: CostReport, now: Date): string {
  return `rnd-rate-cost-${fileStamp(now)}${r.isComplete ? '' : '_미완성'}.xlsx`;
}

/** 미완성이면 맨 위에 안내 한 줄 + 빈 줄을 붙인다 */
function sheet(r: CostReport, name: string, header: string[], body: CellValue[][], amountCols: number[], colWidths: number[]): SheetData {
  const notice = incompleteNotice(r);
  const top: CellValue[][] = notice ? [[notice], []] : [];
  return { name, headerRow: top.length, rows: [...top, header, ...body], amountCols, colWidths };
}

/** 급여 정산 시트. hideSalary = 연봉 칸(당초·변경 비교, 필요 인상률)을 비움. 월 금액은 그대로 (D69) */
export function buildExcelSheets(d: Dataset, r: CostReport, now: Date, opt: { hideSalary?: boolean } = {}): ExcelExport {
  const person = new Map(d.persons.map((p) => [p.id, p]));
  const project = new Map(d.projects.map((p) => [p.id, p]));
  const pName = (id?: string) => (id ? (person.get(id)?.name ?? id) : '');
  const prName = (id?: string) => (id ? (project.get(id)?.name ?? id) : '');

  // 계상 제외 개월 수: 과제 × 연차 × 인원
  const excludedNote = (projectId: string, year: number, personId: string) => {
    const n = r.excluded.filter((e) => e.projectId === projectId && e.projectYear === year && e.personId === personId).length;
    return n > 0 ? `계상 제외 ${n}개월` : '';
  };

  // 1) 계상표: 과제 → 연차 → 인원
  const table: CellValue[][] = [];
  for (const pr of r.projects) {
    const pj = project.get(pr.projectId);
    const code = pj?.code ?? '';
    const name = pj?.name ?? pr.projectId;
    for (const y of pr.byYear) {
      const period = pj?.periods.find((p) => p.year === y.projectYear);
      const span = period ? `${period.start}~${period.end}` : '';
      for (const bp of y.byPerson) {
        const p = person.get(bp.personId);
        table.push(['인원', code, name, y.projectYear, span, p?.name ?? bp.personId, p?.position ?? '', ...amounts(bp.total), excludedNote(pr.projectId, y.projectYear, bp.personId)]);
      }
      table.push(['연차 소계', code, name, y.projectYear, span, '', '', ...amounts(y.total), '']);
    }
    table.push(['과제 합계', code, name, null, '', '', '', ...amounts(pr.total), '']);
  }
  table.push(['전체 합계', '', '', null, '', '', '', ...amounts(r.total), '']);

  // 2) 인원별: 인원 → 과제 → 연차 (같은 엔진 값을 다시 묶음)
  const byPerson: CellValue[][] = [];
  const order = new Map(d.persons.map((p, i) => [p.id, i]));
  for (const ps of [...r.persons].sort((a, b) => (order.get(a.personId) ?? 0) - (order.get(b.personId) ?? 0))) {
    const p = person.get(ps.personId);
    const nm = p?.name ?? ps.personId;
    const pos = p?.position ?? '';
    for (const bpj of ps.byProject) {
      const pr = r.projects.find((x) => x.projectId === bpj.projectId);
      const pj = project.get(bpj.projectId);
      for (const y of pr?.byYear ?? []) {
        const cell = y.byPerson.find((x) => x.personId === ps.personId);
        if (cell) byPerson.push(['연차', nm, pos, pj?.code ?? '', pj?.name ?? bpj.projectId, y.projectYear, ...amounts(cell.total)]);
      }
      byPerson.push(['과제 소계', nm, pos, pj?.code ?? '', pj?.name ?? bpj.projectId, null, ...amounts(bpj.total)]);
    }
    byPerson.push(['인원 합계', nm, pos, '', '', null, ...amounts(ps.total)]);
  }
  byPerson.push(['전체 합계', '', '', '', '', null, ...amounts(r.total)]);

  // 3) 검증결과: 오류 → 경고 → 참고
  const issues = [...r.issues].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
  const period = (i: Issue) => (i.month ? (i.monthEnd && i.monthEnd !== i.month ? `${i.month}~${i.monthEnd}` : i.month) : '');
  const issueRows: CellValue[][] = issues.map((i) => [
    LEVEL_LABEL[i.level],
    i.code,
    ISSUE_LABEL[i.code],
    i.message,
    pName(i.personId),
    prName(i.projectId),
    i.projectYear ?? null,
    period(i),
  ]);

  // 4) 정보
  const info: CellValue[][] = [
    ['생성 일시', fmtDateTime(now)],
    ['데이터 버전', d.version],
    ['완성 여부', r.isComplete ? '확정' : `미완성 · 오류 ${r.errorCount}건`],
    ['오류 · 경고 · 참고', `${r.errorCount} · ${r.warningCount} · ${r.infoCount}`],
    ['인력 · 과제 · 배정', `${d.persons.length}명 · ${d.projects.length}개 · ${d.assignments.length}건`],
    ['금액 기준', '과제별 반올림 위치(아래 과제별 계산 방식)에서 1회 반올림, 셀(과제 × 인원 × 연차 × 재원) 위 합계는 단순 합 (계산기·계상표와 같은 값)'],
    [],
    ['적용 프리셋', '수치는 해당 연도 연구개발비 사용 기준·전문기관 지침으로 확인 필요'],
  ];
  for (const p of d.presets) {
    const used = d.projects.filter((x) => x.rulePresetId === p.id).map((x) => x.name);
    info.push(
      ['프리셋', `${p.label} (${p.id})`],
      ['  적용 과제', used.length ? used.join(', ') : '없음'],
      ['  월 참여율 합계 상한', `${p.maxTotalRate}%`],
      ['  동시수행 과제 수 상한', `${p.maxConcurrentProjects}개`],
      ['  책임자 과제 수 상한', `${p.maxPIProjects}개`],
      ['  금액 처리', `${p.rounding.unit.toLocaleString('ko-KR')}원 미만 ${ROUNDING_MODE[p.rounding.mode]}`],
      ['  최종 참여율 자릿수', `소수 ${(p.finalRateRounding ?? DEFAULT_PRESET.finalRateRounding!).decimals}자리 ${ROUNDING_MODE[(p.finalRateRounding ?? DEFAULT_PRESET.finalRateRounding!).mode]}`],
      ['  연구수당 계상 한도', `연차 인건비 × ${Math.round((p.researchAllowanceRate ?? DEFAULT_PRESET.researchAllowanceRate!) * 1000) / 10}% (고시 제26조①)`],
      ['  급여 갱신 알림 기준', `${p.salaryStaleMonths}개월`],
      ['  4대보험 기관부담 추정 요율', `${Math.round(p.insuranceEmployerRate * 10000) / 100}%`],
    );
  }
  info.push([], ['과제별 계산 방식', '월 중 시작·종료 달 계산과 금액 반올림 (D37·D38)']);
  for (const pj of d.projects) {
    const rule = effectiveRounding(pj, resolvePreset(d.presets, pj.rulePresetId));
    info.push(
      ['과제', pj.name || pj.code || pj.id],
      ...(pj.ministry ? [['  중앙행정기관', pj.ministry]] : []),
      ...(pj.agency ? [['  전문기관', pj.agency]] : []),
      ['  월 중 계산', PARTIAL_MONTH[partialMonthOf(pj)]],
      ['  표기 방식', pj.costMethod === 'finalRate' ? `최종 참여율${Object.keys(pj.finalRateAdjust ?? {}).length ? ' · 끝자리 조정 ' + Object.entries(pj.finalRateAdjust!).map(([y, a]) => `${y}차년도 목표 ${a.target.toLocaleString('ko-KR')}원 · ${d.persons.find((x) => x.id === a.personId)?.name ?? a.personId}`).join(', ') : ''}` : '구간별 분리'],
      ...(pj.costMethod === 'finalRate' ? fundAdjustList(pj.fundAdjust).map((a) => ['  끝자리 조정', `${a.year}차년도 ${a.kind === 'cash' ? '현금' : '현물'} 목표 ${a.target.toLocaleString('ko-KR')}원 · ${d.persons.find((x) => x.id === a.personId)?.name ?? a.personId}`]) : []),
      ['  반올림', `${rule.unit.toLocaleString('ko-KR')}원 미만 ${ROUNDING_MODE[rule.mode]} · ${ROUNDING_POSITION[rule.position]}${pj.roundingOverride ? '' : ' (프리셋)'}`],
    );
  }

  // 5) 협약 양식 (B4, D43): 당초·변경 비교(협약 기준이 있는 과제), 별지 제3호서식(현금이 있는 과제마다)
  const forms: SheetData[] = [];
  const comparisons = d.projects.flatMap((p) => buildComparison(d, r, p.id) ?? []);
  if (comparisons.length) forms.push(comparisonSheet(r, d, comparisons, opt.hideSalary));
  const used = new Set(['계상표', '인원별', '검증결과', '정보', COMPARISON_SHEET]);
  const today = isoDate(now);
  const inKindOnly: string[] = [];
  for (const p of d.projects) {
    if (!hasCash(r, p)) {
      if (r.cells.some((c) => c.projectId === p.id && c.amount > 0)) inKindOnly.push(p.name || p.code || p.id);
      continue;
    }
    forms.push(form3Sheet(r, buildForm3(d, r, p.id, today), uniqueSheetName(`별지3_${p.code || p.name || p.id}`, used)));
  }
  info.push([], ['별지 제3호서식', '현금 계상 인건비가 있는 과제마다 시트 1개 (천 원 미만 절사, 원래계획 = 가장 최근 협약 기준). 인쇄용 테두리는 상세 결과 › 협약 비교 › A4 인쇄용 보기']);
  if (inKindOnly.length) info.push(['  서식에서 뺀 과제 (현물만)', inKindOnly.join(', ')]);

  // 6) 추가 과제 여력 (fix-batch-2, D44): 저장한 가상 과제마다 시트 1개. 시뮬레이션이라 위 시트의 금액에는 들어가지 않음
  for (const s of d.capacityScenarios ?? []) {
    const cap = computeCapacity(d, s);
    forms.push(capacitySheet(r, s, cap, computeCapacityOptions(d, s, cap), computeNeededRaise(d, s, cap), uniqueSheetName(`${CAPACITY_SHEET}_${s.name}`, used), opt.hideSalary));
  }
  if (d.capacityScenarios?.length) info.push([], ['추가 과제 여력', '저장한 가상 과제마다 시트 1개 (시뮬레이션, 계상표·인원별·서식 금액에는 들어가지 않음)']);

  return {
    fileName: excelFileName(r, now),
    sheets: [
      sheet(r, '계상표', ['구분', '과제번호', '과제명', '연차', '연차 기간', '이름', '직급', '현금', '현물', '합계', '비고'], table, [7, 8, 9], [10, 16, 30, 6, 16, 10, 12, 15, 15, 15, 16]),
      sheet(r, '인원별', ['구분', '이름', '직급', '과제번호', '과제명', '연차', '현금', '현물', '합계'], byPerson, [6, 7, 8], [10, 10, 12, 16, 30, 6, 15, 15, 15]),
      sheet(r, '검증결과', ['수준', '코드', '항목', '내용', '인력', '과제', '연차', '기간'], issueRows, [], [6, 18, 20, 70, 10, 30, 6, 18]),
      ...forms,
      sheet(r, '정보', ['항목', '값'], info, [], [26, 90]),
    ],
  };
}

// ───────── 협약 양식 시트 (B4, D43) ─────────

export const COMPARISON_SHEET = '당초·변경 비교';
const SALARY_LEFT_OUT = '연봉(뺌)';
type Merge = NonNullable<SheetData['merges']>[number];
const mg = (r1: number, c1: number, r2: number, c2: number): Merge => ({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } });

/** 미완성 안내 줄을 붙이고 병합 위치를 그만큼 내린다 */
function layoutSheet(r: CostReport, name: string, rows: CellValue[][], headerRow: number, merges: Merge[], amountCols: number[], colWidths: number[]): SheetData {
  const notice = incompleteNotice(r);
  const top: CellValue[][] = notice ? [[notice], []] : [];
  const k = top.length;
  return {
    name,
    headerRow: headerRow + k,
    rows: [...top, ...rows],
    amountCols,
    colWidths,
    merges: merges.map((m) => mg(m.s.r + k, m.s.c, m.e.r + k, m.e.c)),
  };
}

/** 엑셀 시트 이름: 31자, \ / ? * [ ] : 금지, 겹치면 (2)… */
export function uniqueSheetName(raw: string, used: Set<string>): string {
  const base = raw.replace(/[\\/?*[\]:]/g, '_').slice(0, 31);
  let name = base;
  for (let i = 2; used.has(name); i++) name = `${base.slice(0, 31 - `(${i})`.length)}(${i})`;
  used.add(name);
  return name;
}

function isoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 별지 제3호서식: 구분 2열(단계 · 연차) + A·B·C·합계 × 원래계획·변경 후 */
export function form3Sheet(r: CostReport, f: Form3, name: string): SheetData {
  const W = 10;
  const rows: CellValue[][] = [];
  const merges: Merge[] = [];
  const line = (cells: CellValue[], ...ms: Merge[]) => {
    rows.push(cells);
    merges.push(...ms);
    return rows.length - 1;
  };
  const labelValue = (label: string, value: string) => {
    const i = rows.length;
    line([label, null, value], mg(i, 0, i, 1), mg(i, 2, i, W - 1));
  };
  let i = rows.length;
  line([FORM3_TITLE], mg(i, 0, i, W - 1));
  if (!f.orgName) line([`※ ${COMPANY_NAME_MISSING}`]);
  line([]);
  line(['1. 연구개발과제 현황']);
  labelValue('사업명', f.businessName);
  labelValue('연구개발과제명', f.projectName);
  labelValue('연구개발기관명', f.orgName);
  i = rows.length;
  line(['연구책임자', null, '소속', f.piAffiliation, null, null, '성명', f.piName], mg(i, 0, i, 1), mg(i, 3, i, 5), mg(i, 7, i, W - 1));
  const periodRows: [string, string][] = [['전체', f.periodText], ...f.stagePeriods.map((s): [string, string] => [s.name, s.text])];
  const p0 = rows.length;
  for (const [k, v] of periodRows) {
    i = rows.length;
    line([i === p0 ? '연구개발기간' : null, k, v], mg(i, 2, i, W - 1));
  }
  if (periodRows.length > 1) merges.push(mg(p0, 0, rows.length - 1, 0));
  line([]);
  line([`2. 영리기관의 연구자 인건비 현금 계상 내역 (단위: 천 원)${f.agreement ? ` · 원래계획 = 협약 기준 '${f.agreement.label}' (${f.agreement.savedAt.replace('T', ' ')})` : ' · 협약 기준 미저장 (원래계획 빈칸)'}`]);
  const h = rows.length;
  line(['구분', null, ...FORM3_COLUMNS.flatMap((c) => [c.label, null]), '합계 (A + B + C)', null], mg(h, 0, h + 1, 1), mg(h, 2, h, 3), mg(h, 4, h, 5), mg(h, 6, h, 7), mg(h, 8, h, 9));
  line([null, null, ...Array.from({ length: 4 }, () => ['원래계획 금액', '변경 후 금액']).flat()]);
  const vals = (x: Form3Row): CellValue[] =>
    (['A', 'B', 'C', 'sum'] as const).flatMap((k) => [x.original ? x.original[k] : null, x.changed[k]]);
  let stageStart = -1;
  let stageName: string | undefined;
  const closeStage = () => {
    if (stageStart >= 0 && rows.length - 1 > stageStart) merges.push(mg(stageStart, 0, rows.length - 1, 0));
    stageStart = -1;
  };
  for (const x of f.rows) {
    if (x.kind === 'total') {
      i = rows.length;
      line(['전체기간', null, ...vals(x)], mg(i, 0, i, 1));
    } else if (x.kind === 'stage') {
      closeStage();
      stageStart = rows.length;
      stageName = x.stage;
      line([x.stage ?? '', '계', ...vals(x)]);
    } else {
      if (x.stage !== stageName || !x.stage) closeStage();
      line([x.stage && stageStart >= 0 ? null : '', x.label, ...vals(x)]);
    }
  }
  closeStage();
  line([]);
  for (const n of FORM3_NOTES) {
    i = rows.length;
    line([n], mg(i, 0, i, W - 1));
  }
  line([]);
  i = rows.length;
  line([null, null, null, null, null, null, '년', '월', '일']);
  line(['연구책임자:', null, null, '(성명)', null, null, null, '(인)']);
  line(['연구개발기관:', null, null, '(기관장 직위·성명)', null, null, null, '(직인)']);
  i = rows.length;
  line([null, null, null, null, null, `${f.recipient}의 장 귀하`], mg(i, 5, i, W - 1));
  return layoutSheet(r, name, rows, h + 1, merges, [2, 3, 4, 5, 6, 7, 8, 9], [10, 8, 13, 13, 13, 13, 13, 13, 13, 13]);
}

/** 당초·변경 비교: 과제 → 연차, 왼쪽 당초(협약 기준) · 오른쪽 변경(지금), 천 원 */
export function comparisonSheet(r: CostReport, d: Dataset, list: Comparison[], hideSalary = false): SheetData {
  const HEAD = ['인력구분', '직급', '성명', hideSalary ? SALARY_LEFT_OUT : '연봉', '참여기간', '참여율(%)', '지급액'];
  const rows: CellValue[][] = [['단위: 천 원 · 당초 = 가장 최근 협약 기준, 변경 = 지금 계산']];
  const merges: Merge[] = [];
  const cells = (x: CompareRow | undefined): CellValue[] => (x ? [x.fund, x.position, x.name, hideSalary ? null : x.salary, x.period, x.rate, x.amount] : [null, null, null, null, null, null, null]);
  for (const c of list) {
    const p = d.projects.find((x) => x.id === c.projectId);
    rows.push([]);
    rows.push([`${p?.name ?? c.projectId}${p?.code ? ` (${p.code})` : ''} · 협약 기준 '${c.agreement.label}' (${c.agreement.savedAt.replace('T', ' ')})`]);
    if (c.note) rows.push([c.note]);
    for (const y of c.years) {
      rows.push([`${y.projectYear}차년도`]);
      const h = rows.length;
      rows.push(['당초', null, null, null, null, null, null, null, '변경']);
      merges.push(mg(h, 0, h, 6), mg(h, 8, h, 14));
      rows.push([...HEAD, null, ...HEAD]);
      for (let k = 0; k < Math.max(y.before.length, y.after.length); k++) rows.push([...cells(y.before[k]), null, ...cells(y.after[k])]);
      rows.push(['합계', null, null, null, null, null, y.beforeTotal, null, '합계', null, null, null, null, null, y.afterTotal]);
    }
  }
  return layoutSheet(r, COMPARISON_SHEET, rows, 0, merges, [3, 6, 11, 14], [14, 8, 8, 10, 22, 9, 10, 2, 14, 8, 8, 10, 22, 9, 10]);
}

// ───────── 추가 과제 여력 시트 (fix-batch-2 F5, D44) ─────────

export const CAPACITY_SHEET = '추가 과제 여력';
const pct = (bp: number) => `${Number((bp / 100).toFixed(2))}%`;
const diffLabel = (diff: number) => (diff < 0 ? '부족' : diff > 0 ? '남음' : '같음');

/**
 * 요약 · 사람별 월별 표 · 제외 사유 · 선택지. 금액은 숫자(#,##0), 참여율·제외 사유는 글자.
 * 모든 값은 computeCapacity·computeCapacityOptions·computeNeededRaise(추가 가능 금액이 있는 사람 모두 대상) 결과 그대로(다시 계산하지 않음).
 */
export function capacitySheet(r: CostReport, s: CapacityScenario, cap: CapacityResult, o: CapacityOptions, need: NeededRaise | undefined, name: string, hideSalary = false): SheetData {
  const rows: CellValue[][] = [];
  const amountCols = new Set<number>();
  const money = (...cols: number[]) => cols.forEach((c) => amountCols.add(c));
  rows.push([`${CAPACITY_SHEET} (시뮬레이션) · ${s.name}`]);
  rows.push([CAPACITY_NOTICE]);
  rows.push(['가상 과제 기간', `${s.start}~${s.end}`]);
  rows.push(['3책5공 산입', s.countsTowardLimit ? '산입' : '미산입']);
  rows.push(['월 중 계산', PARTIAL_MONTH[cap.project.partialMonth ?? 'full']]);
  const rule = cap.project.roundingOverride!;
  rows.push(['반올림', `${rule.unit.toLocaleString('ko-KR')}원 미만 ${ROUNDING_MODE[rule.mode ?? 'floor']} · ${ROUNDING_POSITION[rule.position]}`]);
  if (s.announceDate) rows.push(['공고일', s.announceDate]);
  if (s.minRate !== undefined) rows.push(['최소 참여율', `${s.minRate}%`]);

  rows.push([], ['요약', '현금 가능', '현물', '전체']);
  money(1, 2, 3);
  rows.push(['최대 인건비', ...amounts(cap.total)]);
  rows.push([DECIDED_ONLY_LABEL, ...amounts(cap.decidedOnly), ...(cap.undecidedCount > 0 ? [`위 금액은 ${UNDECIDED_TAG} ${cap.undecidedCount}명 · ${UNDECIDED_NOTE}`] : [])]);
  if (cap.byYear.length > 1) for (const y of cap.byYear) rows.push([`  ${y.year}차년도 (${y.start}~${y.end})`, ...amounts(y.total)]);
  if (cap.targets) {
    rows.push([], ['목표 대비', '목표', '가능', '차이', '']);
    for (const [k, t] of [
      ['현금', cap.targets.cash],
      ['현물', cap.targets.inKind],
    ] as const)
      if (t) rows.push([k, t.target, t.available, Math.abs(t.diff), diffLabel(t.diff)]);
  }
  if (o.assumed) {
    const parts = [s.newHire ? `신규 채용 ${s.newHire.count}명` : '', s.raise ? `연봉 인상 ${s.raise.rate}%` : ''].filter(Boolean).join(' · ');
    rows.push([], [`가정 반영 (${parts})`, ...amounts(o.assumed.total)]);
  }

  // 사람별 월별 표
  const W = 3 + cap.months.length;
  rows.push([], ['성명', '직급', '동시수행 과제', ...cap.months, '합계', '재원']);
  money(W);
  for (const p of cap.persons) {
    rows.push([
      p.name,
      p.position + (p.pi ? ' · 연구책임자' : '') + (p.undecided ? ` · ${UNDECIDED_TAG}` : ''),
      p.concurrent,
      ...p.months.map((m) => (m.reason && m.reason !== 'noSalary' ? `[${CAPACITY_REASON_LABEL[m.reason]}]` : pct(m.usableBp) + (m.reason ? ` [${CAPACITY_REASON_LABEL[m.reason]}]` : ''))),
      p.amount,
      p.amount > 0 ? FUND_SOURCE_LABEL[p.fundSource] : '',
    ]);
  }
  rows.push(['월별 여력', null, null, ...cap.monthly.map((m) => m.amount), cap.total.total]);
  for (let c = 3; c < W; c++) amountCols.add(c);
  rows.push(['※ 월별 여력은 달마다 원 미만을 버린 참고치 · 합계는 가상 과제의 반올림 기준']);

  rows.push([], ['제외 사유', '인원', '이름 (해당 개월)']);
  if (cap.excluded.length === 0) rows.push(['없음']);
  for (const g of cap.excluded) rows.push([CAPACITY_REASON_LABEL[g.reason], `${g.persons.length}명`, g.persons.map((p) => `${p.name}(${p.months.length}개월)`).join(', ')]);

  if (need) {
    for (const side of need.sides) {
      rows.push([], [`필요 인상률 · ${FUND_LABEL[side.fund]} (참고치)`, '부족', '인상 후 가능액', '인상률']);
      rows.push(side.rate !== undefined ? ['목표를 채우는 최소 인상률', side.shortage, side.after!, `${side.rate.toFixed(2)}%`] : [NO_RAISE_TEXT, side.shortage]);
      if (side.undecided > 0) rows.push([`  참여율 ${UNDECIDED_TAG} ${side.undecided}명 (0%로 보고 계산)`]);
      if (side.persons.length > 0 && hideSalary) rows.push([`인상 대상 (연봉은 뺌): ${side.persons.map((p) => p.name).join(', ')}`]);
      else if (side.persons.length > 0) {
        rows.push(['인상 대상', '현재 연봉', '인상 후 연봉', '인상액']);
        for (const p of side.persons) rows.push([`  ${p.name}`, p.salaryBefore, p.salaryAfter, p.salaryAfter - p.salaryBefore]);
      }
    }
    if (need.noEffect.length) rows.push([`인상해도 추가 가능 금액 없음: ${need.noEffect.map((p) => p.name).join(', ')}`]);
    const out = excludedText(need.excluded);
    if (out) rows.push([`계산에서 뺀 인원: ${out}`]);
    if (need.existing.length) {
      rows.push([`기존 과제 영향 (${cap.months[0]}부터 인상)`, '인상 전', '인상 후', '증가분', '협약 인건비']);
      for (const e of need.existing) rows.push([`  ${e.name}`, e.before, e.after, e.after - e.before, impactYearTexts(e).map((t) => t.text).join(' · ')]);
    }
  }

  rows.push([], ['선택지 (참고치 · 자동으로 반영하지 않음)', '현금', '현물', '전체']);
  if (o.newHire) {
    rows.push([
      `신규 채용 1인당 (월급여 ${o.newHire.monthlyPay.toLocaleString('ko-KR')}원 × 100%, ${o.newHire.hireDate} 입사)`,
      ...(o.newHire.cash ? [o.newHire.perPerson, 0] : [0, o.newHire.perPerson]),
      o.newHire.perPerson,
    ]);
    rows.push([
      o.newHire.needed !== undefined
        ? `  현금 부족을 메우는 필요 인원: ${o.newHire.needed}명 (올림)`
        : o.newHire.cash
          ? '  현금 부족 없음'
          : '  신규채용 인정 기간 밖 또는 공고일 미입력: 현물로 계상',
    ]);
  }
  if (o.raise) {
    rows.push([`연봉 인상 ${o.raise.rate}% (${RAISE_TARGET_LABEL[o.raise.target]}) 늘어나는 금액`, ...amounts(o.raise.delta)]);
    const none = o.raise.persons.filter((p) => p.noEffect).map((p) => p.name);
    if (none.length) rows.push([`  효과 없음: ${none.join(', ')}`]);
  }
  for (const d of o.delays) rows.push([`시작 ${d.months}개월 늦춤 (${d.start}~${d.end})`, ...amounts(d.total)]);
  if (o.specialist) rows.push(['전문연구사업자 신고 시 현금 가능으로 바뀌는 금액', o.specialist.cashIfRegistered, null, null]);
  rows.push([RATE_READJUST_NOTICE]);

  return layoutSheet(r, name, rows, 0, [], [...amountCols].sort((a, b) => a - b), [34, 14, 14, ...cap.months.map(() => 12), 15, 14]);
}

function fmtDateTime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 여러 줄 칸에만 쓰는 형식 '텍스트'와 엑셀 기본 번호. 파일을 쓴 뒤 이 형식에 줄바꿈을 더함 */
const WRAP_FORMAT = '@';
const WRAP_FORMAT_ID = 49;
const LINE_PT = 16.5;

/** SheetJS 모듈을 받아 통합문서를 만든다 (앱은 눌렀을 때만 불러옴) */
export function toWorkbook(XLSX: typeof import('xlsx'), ex: ExcelExport): WorkBook {
  const wb = XLSX.utils.book_new();
  for (const s of ex.sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    for (let r = s.headerRow + 1; r < s.rows.length; r++) {
      for (const c of s.amountCols) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.t === 'n') cell.z = '#,##0';
      }
    }
    for (const f of s.formats ?? []) {
      const cell = ws[XLSX.utils.encode_cell({ r: f.r, c: f.c })];
      if (cell && cell.t === 'n') cell.z = f.z;
    }
    // 여러 줄 글자: 줄바꿈 서식을 붙일 칸 표시(WRAP_FORMAT)와 줄 수만큼의 행 높이
    s.rows.forEach((row, r) =>
      row.forEach((v, c) => {
        if (typeof v !== 'string' || !v.includes('\n')) return;
        ws[XLSX.utils.encode_cell({ r, c })].z = WRAP_FORMAT;
        const hpt = v.split('\n').length * LINE_PT;
        const heights = (ws['!rows'] ??= []);
        heights[r] = { hpt: Math.max(hpt, heights[r]?.hpt ?? 0) };
      }),
    );
    ws['!cols'] = s.colWidths.map((wch) => ({ wch }));
    if (s.merges?.length) ws['!merges'] = s.merges;
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  }
  return wb;
}

/** 내려받을 파일 내용 (xlsx 바이트) */
export function writeXlsx(XLSX: typeof import('xlsx'), ex: ExcelExport): ArrayBuffer {
  const bytes = XLSX.write(toWorkbook(XLSX, ex), { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer;
  return ex.sheets.some((s) => s.rows.some((row) => row.some((v) => typeof v === 'string' && v.includes('\n')))) ? wrapLines(XLSX, bytes) : bytes;
}

/** SheetJS는 맞춤 서식을 쓰지 못하므로, 표시해 둔 칸 서식(텍스트)에 '셀 안 줄바꿈'을 직접 더함 (D88) */
function wrapLines(XLSX: typeof import('xlsx'), bytes: ArrayBuffer): ArrayBuffer {
  const zip = XLSX.CFB.read(new Uint8Array(bytes), { type: 'array' });
  const styles = XLSX.CFB.find(zip, '/xl/styles.xml');
  const xml = new TextDecoder().decode(new Uint8Array(styles.content));
  const next = xml.replace(new RegExp(`<xf (numFmtId="${WRAP_FORMAT_ID}"[^>]*?)/>`, 'g'), '<xf $1 applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>');
  XLSX.CFB.utils.cfb_add(zip, '/xl/styles.xml', new TextEncoder().encode(next));
  return new Uint8Array(XLSX.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true })).buffer;
}
