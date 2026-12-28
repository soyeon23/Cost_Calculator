/**
 * 엑셀 내보내기의 기본 시트 (개편 4차, D69): '참여율 현황'(기준 시점, 화면과 같은 열)과 저장한 검토안마다 '신규 과제 검토'.
 * 급여 정산 시트(excel.ts)는 급여 정산 기능을 켰을 때만 뒤에 붙인다. 값은 모두 화면과 같은 엔진 결과 그대로.
 * 연봉 포함 여부는 내려받기 직전에 고른다. 연봉을 빼도 금액과 참여율로 역산할 수 있어 사람별 금액까지 빼는 선택을 따로 둔다.
 */
import type { CapacityScenario, Dataset } from '../domain/types';
import { monthRange, ymOf } from '../domain/yearMonth';
import { assumedScenarios, withAssumptions } from '../engine/assumptions';
import { pairRate } from '../engine/pairRate';
import { computeReview, type ReviewPerson, type ReviewResult } from '../engine/projectReview';
import { computeRateStatus, summarizeRates, type Presence, type RateStatus } from '../engine/rateStatus';
import { computeReport } from '../engine/report';
import { fmtBp } from '../ui/capacity/model';
import { AMEND_PLAN, AMEND_TAG, amendParts,ANNOUNCE_LABEL, afterLeftText, assumedText, canCashText, fixedErrorText, FIXED_ERROR_TEXT, fundLines, fundLineText, fundNote, fundWhy, headcount, judgeText, KIND_LABEL, LATER_TITLE, laterText, LIMIT_LAST_LABEL, limitText, MARGIN_TITLE, maxCostHint, RESERVE_LABEL, METHOD_LABEL, ORDER_LABEL, pickRate, picksText, PLAN_NOTICE, proposalText, reserveText, REVIEW_NOTICE, sortReview, SPECIALIST_CAUTION, staffingText, tallyText, targetTexts, verdictText, YEAR_COST_TITLE, yearCostNote } from '../ui/capacity/review';
import { fullRange } from '../ui/calculator/tags';
import { assumedColumns, fundKindText, visibleColumns, type RateColumn } from '../ui/sheet/model';
import { fmtWon, todayDate } from '../ui/util';
import { buildExcelSheets, uniqueSheetName, type CellValue, type ExcelExport, type SheetData } from './excel';
import { fileStamp } from './fileName';

/** 연봉 포함(기본) / 연봉 뺌 / 연봉과 사람별 금액 뺌 */
export type SalaryChoice = 'all' | 'noSalary' | 'noAmounts';

export interface ExportOptions {
  /** 기준 시점 YYYY-MM-DD */
  date: string;
  /** 기준 시점에 끝난 과제도 넣음 */
  showEnded?: boolean;
  /** '가정 포함 보기'를 켠 상태: 참여율 현황 시트에 가정 열을 넣고 합계에 더함 (D80) */
  assumed?: boolean;
  /** 급여 정산 기능을 켰는지 */
  settlement: boolean;
  salary: SalaryChoice;
}

export const RATE_SHEET = '참여율 현황';
export const REVIEW_SHEET = '신규 과제 검토';
const WON = '#,##0';
const PRESENCE: Record<Presence, string> = { active: '', beforeHire: '입사 전', afterResign: '퇴사', leave: '휴직' };
const STATE = { active: '', before: ' · 시작 전', ended: ' · 종료', none: '' } as const;
const pct = (bp: number) => bp / 100;
/** 참여율 합 칸의 형식: 천 단위 쉼표, 소수는 있을 때만 */
const pctFormat = (bp: number) => (bp % 100 === 0 ? WON : bp % 10 === 0 ? '#,##0.0' : '#,##0.00');

/** 한 사람의 금액만 들어 있는 합계는 곧 그 사람의 금액이라, 사람별 금액을 뺄 때는 함께 뺀다 */
const sumText = (value: number, people: number, choice: SalaryChoice): CellValue => (choice === 'noAmounts' && people < 2 ? '제외' : value);

export function rateStatusSheet(real: Dataset, o: ExportOptions): SheetData {
  const assumed = o.assumed ? assumedScenarios(real) : [];
  const d = assumed.length > 0 ? withAssumptions(real) : real;
  const cols = [
    ...visibleColumns(real, { date: o.date, showEnded: o.showEnded ?? false }).filter((c): c is RateColumn => c.kind === 'rate'),
    ...(assumed.length > 0 ? assumedColumns(d, o.date) : []),
  ];
  const status = computeRateStatus(d, o.date);
  const position = d.persons.some((p) => p.position.trim() !== '');
  const external = [...status.values()].some((s) => s.externalBp > 0);
  const salary = o.salary === 'all';
  const amount = o.salary !== 'noAmounts';

  const lead = ['이름', ...(position ? ['직급'] : [])];
  const tail = [...(external ? ['외부 과제(%)'] : []), '합계(%)', '잔여(%)', '3책5공', ...(salary ? ['연봉'] : []), ...(amount ? ['연간 추가 가능 인건비'] : []), '비고'];
  const at = (label: string) => lead.length + cols.length * 2 + tail.indexOf(label);
  const width = lead.length + cols.length * 2 + tail.length;

  const rows: CellValue[][] = [
    [`기준 시점 ${o.date}`],
    ['합계 = 기준 시점에 진행 중인 과제의 참여율 합 · 잔여 = 상한 − 합계 · 추가 가능 인건비 = 연봉 × 잔여, 12개월 기준'],
    assumed.length > 0 ? [`가정 포함: ${assumedText(assumed)} · 실제 배정이 아님`] : [],
    [...lead.map(() => null), ...cols.flatMap((c) => [c.span ? `${fullRange(c.span)}${STATE[c.state]}` : '사업기간 없음', null])],
    [...lead, ...cols.flatMap((c) => [c.label, null]), ...tail],
    [...lead.map(() => null), ...cols.flatMap(() => ['지급구분', '참여율(%)']), ...tail.map(() => null)],
  ];
  const first = rows.length;
  for (const p of d.persons) {
    const s = status.get(p.id)!;
    const absent = s.presence !== 'active';
    const byYear: string[] = [];
    const cells = cols.flatMap((c): CellValue[] => {
      const pair = pairRate(d, { personId: p.id, projectId: c.projectId });
      if (pair.kind === 'none') return [null, null];
      if (pair.kind === 'byYear') byYear.push(c.label);
      const rate = pair.kind === 'single' ? pair.rate : pair.averageBp === null ? null : pct(pair.averageBp);
      return [fundKindText(pair.assignments), rate ?? '미정'];
    });
    rows.push([
      p.name,
      ...(position ? [p.position] : []),
      ...cells,
      ...(external ? [s.externalBp > 0 ? pct(s.externalBp) : null] : []),
      pct(s.totalBp),
      absent ? null : pct(s.remainingBp),
      limitText(s),
      ...(salary ? [s.annual ?? null] : []),
      ...(amount ? [absent ? null : (s.amount ?? '연봉 미입력')] : []),
      noteOf(s, byYear),
    ]);
  }
  const last = rows.length;
  const sum = summarizeRates(status.values());
  const total: CellValue[] = Array.from({ length: width }, () => null);
  total[0] = '합계';
  total[at('잔여(%)')] = pct(sum.remainingBp);
  if (salary) total[at('연봉')] = `연봉 있음 ${sum.withSalary}명`;
  if (amount) total[at('연간 추가 가능 인건비')] = sum.amount;
  total[at('비고')] = [
    `잔여 ${headcount(sum.remainingBp)}`,
    ...(sum.left > 0 ? [`입사 전·퇴사·휴직 ${sum.left}명 제외`] : []),
    ...(sum.noSalary > 0 ? [`연봉 없는 ${sum.noSalary}명의 잔여 ${fmtBp(sum.noSalaryBp)}는 금액에서 제외`] : []),
    ...(sum.limited.people > 0 ? [`동시수행 상한 ${sum.limited.people}명의 잔여 ${fmtBp(sum.limited.remainingBp)} 포함`] : []),
  ].join(' · ');
  rows.push(total);
  if (!amount) rows.push(['추가 가능 인건비 합계', ...Array.from({ length: at('잔여(%)') - 1 }, () => null), sumText(sum.amount, sum.withSalary, o.salary)]);

  const money = [...(salary ? [at('연봉')] : []), ...(amount ? [at('연간 추가 가능 인건비')] : [])];
  const formats = money.flatMap((c) => Array.from({ length: last + 1 - first }, (_, i) => ({ r: first + i, c, z: WON })));
  formats.push({ r: last, c: at('잔여(%)'), z: pctFormat(sum.remainingBp) });
  if (!amount) formats.push({ r: rows.length - 1, c: at('잔여(%)'), z: WON });
  const merge = (r1: number, c1: number, r2: number, c2: number) => ({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } });
  return {
    name: RATE_SHEET,
    headerRow: first - 1,
    rows,
    amountCols: [],
    formats,
    colWidths: [12, ...(position ? [12] : []), ...cols.flatMap(() => [16, 16]), ...tail.map((t) => (t === '비고' ? 60 : t === '3책5공' ? 24 : t.includes('인건비') ? 20 : t === '연봉' ? 15 : 11))],
    merges: [
      ...cols.flatMap((_, i) => [3, 4].map((r) => merge(r, lead.length + i * 2, r, lead.length + i * 2 + 1))),
      ...[...lead.keys(), ...tail.map((_, i) => lead.length + cols.length * 2 + i)].map((c) => merge(4, c, 5, c)),
    ],
  };
}

function noteOf(s: RateStatus, byYear: string[]): string {
  return [
    PRESENCE[s.presence],
    s.remainingBp < 0 ? '100% 초과' : '',
    s.undecided ? '미정 포함(0%로 보고 합산)' : '',
    s.limit?.concurrent !== undefined ? '동시수행 상한' : '',
    s.limit?.pi !== undefined ? '책임 상한' : '',
    byYear.length > 0 ? `연차별로 다름(기간 평균): ${byYear.join(', ')}` : '',
    s.checkYears ? '연차별 참여율 확인 권장' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** today = 공고일이 비었을 때의 신청 기준일 (D92) */
export function reviewSheet(d: Dataset, s: CapacityScenario, o: Pick<ExportOptions, 'salary'>, name: string, today: string): SheetData {
  const others = assumedScenarios(d, s.id);
  const r = computeReview(withAssumptions(d, s.id), s, today);
  const amended = r.plan?.amended;
  const amount = o.salary !== 'noAmounts';
  const nameOf = (id: string) => d.persons.find((p) => p.id === id)?.name ?? id;
  const formats: NonNullable<SheetData['formats']> = [];
  const fit = r.persons.filter((p) => !p.reason && p.amount !== undefined);
  const fundSum = (fund: ReviewPerson['fund'], value: number) => sumText(value, fit.filter((p) => p.fund === fund).length, value === 0 ? 'all' : o.salary);
  const chosen = s.personIds ? `${r.persons.length}명 / 전체 ${d.persons.length}명` : `전체 ${d.persons.length}명`;
  const rows: CellValue[][] = [
    [`${REVIEW_SHEET} · ${s.name}`],
    ['사업기간', `${s.start}~${s.end}`],
    ['3책5공', s.countsTowardLimit ? '산입' : '미산입'],
    ['필요 인력', staffingText(s.staffing)],
    ['대상 인원', chosen],
    [ANNOUNCE_LABEL, s.announceDate ?? `입력 안 함 · 오늘 ${today} 기준`],
    ...(others.length > 0 ? [['가정 포함', assumedText(others)]] : []),
    ...(s.assumed ? [['가정으로 포함한 값', picksText(s.assumed, nameOf)]] : []),
    [],
    ...(r.fixedErrors ? [['판정', `${FIXED_ERROR_TEXT}: ${r.fixedErrors.map((e) => `${nameOf(e.personId)} ${fmtBp(e.rateBp)} (${fixedErrorText(e)})`).join(', ')}`]] : r.verdict ? [['판정', verdictText(r.verdict)]] : []),
    ...(r.proposal ? [['배정 제안', proposalText(r.proposal, s, nameOf)]] : []),
    ...planRows(s, r, nameOf, o.salary),
    ['투입 가능 참여율 합(%)', pct(r.summary.usableBp), headcount(r.summary.usableBp)],
    ['참여할 수 있는 인원', r.summary.people],
  ];
  formats.push({ r: rows.length - 2, c: 1, z: pctFormat(r.summary.usableBp) });
  for (const [label, value] of [
    ['최대 인건비 · 현물', fundSum('inKind', r.summary.inKind)],
    ['최대 인건비 · 현금', fundSum('cash', r.summary.cash)],
  ] as const) {
    formats.push({ r: rows.length, c: 1, z: WON });
    rows.push([label, value, maxCostHint(monthRange(ymOf(s.start), ymOf(s.end)).length)]);
  }
  rows.push(['연봉 미입력 인원', r.summary.noSalary]);
  if (r.summary.undecided > 0) rows.push(['참여율 미정 인원', r.summary.undecided, '미정은 0%로 보고 계산']);
  const years = r.plan?.years ?? [];
  if (r.plan) {
    // 연차마다 참여율이 다르면 연차 합계 여러 개로 사람별 연봉을 풀 수 있어, 사람별 금액을 뺄 때는 이 표도 뺌
    if (!amount) rows.push([], [YEAR_COST_TITLE, '사람별 금액을 짐작할 수 있어 제외']);
    else {
      rows.push([], [YEAR_COST_TITLE, '기간', '개월 수', '현금', '현물', '합계', ...(amended ? [`${AMEND_PLAN} 현금`, `${AMEND_PLAN} 현물`, `${AMEND_PLAN} 합계`, '비고'] : [])]);
      const money = (label: string, span: string, months: number, x: { cash: number; inKind: number }, next?: { cash: number; inKind: number }, note = '') => {
        formats.push(...[3, 4, 5, ...(next ? [6, 7, 8] : [])].map((c) => ({ r: rows.length, c, z: WON })));
        rows.push([label, span, months, x.cash, x.inKind, x.cash + x.inKind, ...(next ? [next.cash, next.inKind, next.cash + next.inKind, note] : [])]);
      };
      years.forEach((y, i) => money(`${y.year}차`, `${y.start}~${y.end}`, y.months, y, amended?.years[i], amended?.changed.some((x) => x.year === y.year) ? AMEND_TAG : ''));
      money('총합', `${s.start}~${s.end}`, r.months, r.plan, amended);
      rows.push([yearCostNote(r)]);
    }
  }
  rows.push([]);
  const headerRow = rows.length;
  const position = r.persons.some((p) => p.position.trim() !== '');
  rows.push(['이름', ...(position ? ['직급'] : []), '투입 가능(%)', LATER_TITLE, '3책5공', ...(amount ? ['최대 인건비'] : []), '지급구분', '현금 가능 여부', '지급구분 제안', '판정', '배정 참여율(%) · 직접', '이번 배정 최대(%)', '이번 배정', '배정 후 합계(%)', '배정 후 잔여(%)', ...(amount ? ['이번 배정 금액', ...years.map((y) => `${y.year}차 금액`)] : []), ...(amended ? [`${AMEND_PLAN} 참여율 (${AMEND_TAG})`] : [])]);
  for (const p of sortReview(r.persons)) {
    if (amount) formats.push({ r: rows.length, c: position ? 5 : 4, z: WON }, ...[0, ...years.map((_, i) => i + 1)].map((i) => ({ r: rows.length, c: (position ? 15 : 14) + i, z: WON })));
    const pick = r.proposal?.find((x) => x.personId === p.personId);
    const after = r.plan?.people[p.personId];
    rows.push([
      p.name,
      ...(position ? [p.position] : []),
      pct(p.usableBp),
      [laterText(p), p.span ? `참여 ${p.span.start}~${p.span.end}` : ''].filter(Boolean).join('\n'),
      limitText(p),
      ...(amount ? [p.amount ?? '연봉 미입력'] : []),
      KIND_LABEL[p.fund],
      canCashText(p),
      fundWhy(p),
      judgeText(p, s, pick !== undefined) + (p.undecided ? ' · 미정 포함' : ''),
      s.fixedRates?.[p.personId] ?? null,
      pct(p.assignBp),
      pick ? (pick.years ? pickRate(pick) : pick.rate) : null,
      after ? pct(after.totalBp) : null,
      after ? pct(after.leftBp) : null,
      ...(amount ? [after?.amount ?? (pick ? '연봉 미입력' : null), ...years.map((y) => (pick ? (y.people[p.personId]?.amount ?? '연봉 미입력') : null))] : []),
      ...(amended ? [amendParts(r.plan, p.personId).join(' · ') || null] : []),
    ]);
  }
  const specialist = r.persons.some((p) => p.specialist);
  rows.push([], [PLAN_NOTICE], [REVIEW_NOTICE], [fundNote(d.company)], ...(specialist ? [[SPECIALIST_CAUTION]] : []));
  return { name, headerRow, rows, amountCols: [], formats, colWidths: [28, ...(position ? [16] : []), 16, 56, 26, ...(amount ? [18] : []), 10, 26, 44, 52, 15, 18, 22, 16, 16, ...(amount ? [18, ...years.map(() => 16)] : []), ...(amended ? [32] : [])] };
}

/** 배정 방식·목표 결과·배정 후 상태 (D81). 사람별 금액을 뺄 때는 한 사람의 금액이 드러나는 줄도 뺌 */
function planRows(s: CapacityScenario, r: ReviewResult, nameOf: (id: string) => string, choice: SalaryChoice): CellValue[][] {
  const method = s.plan?.method ?? 'min';
  const head: CellValue[][] = [['배정 방식', METHOD_LABEL[method] + (method === 'target' ? ` · ${ORDER_LABEL[s.plan?.order ?? 'room']}${s.plan?.noExtra && s.staffing ? ' · 인원 추가 안 함' : ''}` : '') + (s.plan?.raisePI && method !== 'min' ? ' · 책임자도 올리기' : '')]];
  if (s.margin) head.push([MARGIN_TITLE, [`1인 상한 ${s.margin.personCap ?? 100}%`, `${RESERVE_LABEL} ${s.margin.reserve ?? 0}%`, ...(s.margin.limitLast ? [LIMIT_LAST_LABEL] : [])].join(' · ')]);
  const plan = r.plan;
  if (!plan) return head;
  const payers = (kind: ReviewPerson['fund'], direct?: boolean) =>
    r.persons.filter((p) => p.fund === kind && plan.people[p.personId]?.amount !== undefined && (direct === undefined || direct === (s.fixedRates?.[p.personId] !== undefined))).length;
  const shown = (kind: ReviewPerson['fund']) => choice !== 'noAmounts' || payers(kind) !== 1;
  /** 직접·자동으로 나눈 금액: 어느 한쪽이라도 한 사람뿐이면 그 사람 금액이 드러남 */
  const split = (kind: ReviewPerson['fund']) => choice !== 'noAmounts' || (payers(kind, true) !== 1 && payers(kind, false) !== 1);
  const cash = plan.toCash;
  return [
    ...head,
    ...fundLines(plan).map((x): CellValue[] => ['배정 요약', `${KIND_LABEL[x.kind]} · ${split(x.kind) ? fundLineText(x) + (x.over ? ' · 목표 초과' : '') : '한 사람의 금액이 드러나 제외'}`]),
    ...plan.targets.map((t): CellValue[] => {
      const x = targetTexts(t);
      return ['목표 결과', shown(t.kind) ? [x.text, x.why].filter(Boolean).join(' — ') : `${KIND_LABEL[t.kind]} 목표: 한 사람의 금액이라 제외`];
    }),
    ...(cash && choice !== 'noAmounts' ? [['현물 → 현금 참고', `${cash.personIds.map(nameOf).join(', ')}을(를) 현금으로 바꾸면 현금 ${fmtWon(cash.gain)} 더 채움${cash.short > 0 ? ` · 그래도 ${fmtWon(cash.short)} 부족` : ''}`]] : []),
    ['배정 금액', (['cash', 'inKind'] as const).map((k) => `${KIND_LABEL[k]} ${shown(k) ? fmtWon(plan[k]) : '제외'}`).join(' · ') + (plan.noSalary > 0 ? ` · 연봉 미입력 ${plan.noSalary}명 제외` : '')],
    ['배정 후 회사 전체 잔여', [afterLeftText(plan.after), reserveText(plan.after)].filter(Boolean).join(' · ')],
    ['배정 후 95% 이상', tallyText(plan.after.busy)],
    ['배정 후 동시수행 상한', tallyText(plan.after.full)],
  ];
}

/** 급여 정산 시트가 들어가는지: 기능을 켰고, 사람별 금액을 빼지 않을 때 */
export const includesSettlement = (o: Pick<ExportOptions, 'settlement' | 'salary'>) => o.settlement && o.salary !== 'noAmounts';

export function buildExport(d: Dataset, now: Date, o: ExportOptions): ExcelExport {
  const used = new Set<string>([RATE_SHEET]);
  const base = [rateStatusSheet(d, o), ...(d.capacityScenarios ?? []).map((s) => reviewSheet(d, s, o, uniqueSheetName(`${REVIEW_SHEET}_${s.name}`, used), todayDate(now)))];
  if (!includesSettlement(o)) return { fileName: `rnd-rate-${fileStamp(now)}.xlsx`, sheets: base };
  const cost = buildExcelSheets(d, computeReport(d), now, { hideSalary: o.salary !== 'all' });
  return { fileName: cost.fileName, sheets: [...base, ...cost.sheets] };
}
