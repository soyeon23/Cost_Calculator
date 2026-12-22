/**
 * 엑셀 내보내기. 시트 내용은 순수 함수(buildExcelSheets)로 만들고, SheetJS 변환(toWorkbook)은 분리한다.
 * 금액은 모두 computeReport가 돌려준 값 그대로 (반올림된 셀과 그 단순 합). 화면의 과제 필터와 무관하게 전체 과제.
 */
import type { WorkBook } from 'xlsx';
import type { Dataset, Issue, IssueLevel } from '../domain/types';
import type { CostSummary } from '../engine/aggregate';
import { effectiveRounding, partialMonthOf } from '../engine/cost';
import type { CostReport } from '../engine/report';
import { DEFAULT_PRESET, resolvePreset } from '../rules';
import { ISSUE_LABEL } from '../ui/util';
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
  return `rnd-cost-${fileStamp(now)}${r.isComplete ? '' : '_미완성'}.xlsx`;
}

/** 미완성이면 맨 위에 안내 한 줄 + 빈 줄을 붙인다 */
function sheet(r: CostReport, name: string, header: string[], body: CellValue[][], amountCols: number[], colWidths: number[]): SheetData {
  const notice = incompleteNotice(r);
  const top: CellValue[][] = notice ? [[notice], []] : [];
  return { name, headerRow: top.length, rows: [...top, header, ...body], amountCols, colWidths };
}

export function buildExcelSheets(d: Dataset, r: CostReport, now: Date): ExcelExport {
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
    ['적용 프리셋', '수치는 해당 연도 연구개발비 사용 기준·전담기관 지침으로 확인 필요'],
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
      ['  월 중 계산', PARTIAL_MONTH[partialMonthOf(pj)]],
      ['  표기 방식', pj.costMethod === 'finalRate' ? `최종 참여율${Object.keys(pj.finalRateAdjust ?? {}).length ? ' · 끝자리 조정 ' + Object.entries(pj.finalRateAdjust!).map(([y, a]) => `${y}차년도 목표 ${a.target.toLocaleString('ko-KR')}원 · ${d.persons.find((x) => x.id === a.personId)?.name ?? a.personId}`).join(', ') : ''}` : '구간별 분리'],
      ['  반올림', `${rule.unit.toLocaleString('ko-KR')}원 미만 ${ROUNDING_MODE[rule.mode]} · ${ROUNDING_POSITION[rule.position]}${pj.roundingOverride ? '' : ' (프리셋)'}`],
    );
  }

  return {
    fileName: excelFileName(r, now),
    sheets: [
      sheet(r, '계상표', ['구분', '과제번호', '과제명', '연차', '연차 기간', '이름', '직급', '현금', '현물', '합계', '비고'], table, [7, 8, 9], [10, 16, 30, 6, 16, 10, 12, 15, 15, 15, 16]),
      sheet(r, '인원별', ['구분', '이름', '직급', '과제번호', '과제명', '연차', '현금', '현물', '합계'], byPerson, [6, 7, 8], [10, 10, 12, 16, 30, 6, 15, 15, 15]),
      sheet(r, '검증결과', ['수준', '코드', '항목', '내용', '인력', '과제', '연차', '기간'], issueRows, [], [6, 18, 20, 70, 10, 30, 6, 18]),
      sheet(r, '정보', ['항목', '값'], info, [], [26, 90]),
    ],
  };
}

function fmtDateTime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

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
    ws['!cols'] = s.colWidths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  }
  return wb;
}

/** 내려받을 파일 내용 (xlsx 바이트) */
export function writeXlsx(XLSX: typeof import('xlsx'), ex: ExcelExport): ArrayBuffer {
  return XLSX.write(toWorkbook(XLSX, ex), { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer;
}
