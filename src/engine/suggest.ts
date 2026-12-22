/**
 * 배정 재원 제안 (순수 함수, 고시 제65조④). 자동 확정이 아니라 제안만 한다 (D35).
 * 화면은 제안값을 미리 골라 두고 근거를 보여 주며, 저장되는 값은 사용자가 확인·변경한 값이다.
 *
 * 제안 규칙
 * - 대기업: 신규채용 현금을 제안하지 않음 → 현물
 * - 공고일 미입력(인정 시작도 없음): 판정 불가 → 현물 + 'ANNOUNCE_DATE_MISSING' 안내
 * - 중소·중견기업이고 입사일이 신규채용 인정 기간 안: 현금-신규채용 (제65조④제1호)
 * - 그 밖: 현물
 * - 전문연구사업자 신고가 켜져 있으면 현금-전문연구사업자를 고를 수 있게만 함 (기본값은 현물)
 */
import type { CompanySettings, FundSource, Person, Project } from '../domain/types';
import { DATE_RE, compareYm, isYearMonth } from '../domain/yearMonth';

export const FUND_SOURCE_LABEL: Record<FundSource, string> = {
  inKind: '현물',
  cashNewHire: '현금-신규채용',
  cashSpecialist: '현금-전문연구사업자',
  cashMinistry: '현금-중앙행정기관 인정',
};

/** 근거 조항 */
export const FUND_SOURCE_BASIS: Record<FundSource, string> = {
  inKind: '',
  cashNewHire: '제65조④제1호',
  cashSpecialist: '제65조④제2호',
  cashMinistry: '제65조④제3~6호',
};

export const COMPANY_SIZE_LABEL = { sme: '중소기업', midsize: '중견기업', large: '대기업' } as const;

const lastDayOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** YYYY-MM-DD에 n개월 더하기 (말일 넘침은 그 달 말일로) */
export function addMonthsToDate(date: string, n: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  const idx = y * 12 + (m - 1) + n;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  const nd = Math.min(d, lastDayOf(ny, nm));
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}

/** 기간 끝(YYYY-MM 또는 YYYY-MM-DD) → 그날(월만 있으면 말일) */
export function endDateOf(value: string): string | undefined {
  if (DATE_RE.test(value)) return value;
  if (!isYearMonth(value)) return undefined;
  const y = Number(value.slice(0, 4));
  const m = Number(value.slice(5, 7));
  return `${value}-${String(lastDayOf(y, m)).padStart(2, '0')}`;
}

export interface NewHireWindow {
  from: string;
  until?: string;
  /** 인정 시작이 공고일 6개월 전 기본값인지 */
  fromIsDefault: boolean;
}

/** 신규채용 인정 기간. 공고일과 인정 시작이 모두 없으면 undefined (판정 불가) */
export function newHireWindow(project: Project): NewHireWindow | undefined {
  const from = project.newHireFrom ?? (project.announceDate ? addMonthsToDate(project.announceDate, -6) : undefined);
  if (!from) return undefined;
  const periods = [...project.periods].filter((p) => isYearMonth(p.end.slice(0, 7))).sort((a, b) => a.year - b.year);
  let until: string | undefined;
  switch (project.newHireUntilMode ?? 'projectEnd') {
    case 'projectEnd': {
      const last = [...periods].sort((a, b) => compareYm(a.end.slice(0, 7), b.end.slice(0, 7))).at(-1);
      until = last ? endDateOf(last.end) : undefined;
      break;
    }
    case 'year1End':
      until = periods[0] ? endDateOf(periods[0].end) : undefined;
      break;
    case 'custom':
      until = project.newHireUntil;
      break;
  }
  return { from, ...(until ? { until } : {}), fromIsDefault: project.newHireFrom === undefined };
}

/** 입사일이 인정 기간 안인지 (from ≤ 입사일 ≤ until) */
export function hiredInWindow(person: Person, w: NewHireWindow): boolean {
  return person.hireDate >= w.from && (w.until === undefined || person.hireDate <= w.until);
}

export interface FundSuggestion {
  source: FundSource;
  /** 제안 근거 (현금-신규채용을 제안할 때) */
  reason?: string;
  /** 판정 불가·제외 사유 등 안내 */
  notes: string[];
}

export const NEW_HIRE_NOTICE = '공고문의 신규채용 기준을 확인하세요';
export const SPECIALIST_NOTICE = '공고 조건과 기관부담금 현금·현물 비율 확인 필요';

export function suggestFundSource(person: Person, project: Project, company: CompanySettings): FundSuggestion {
  if (company.size === 'large') return { source: 'inKind', notes: ['대기업: 신규채용 현금은 제안하지 않음'] };
  const w = newHireWindow(project);
  if (!w) return { source: 'inKind', notes: ['공고일 미입력: 신규채용 판정 불가'] };
  if (hiredInWindow(person, w)) {
    const base = w.fromIsDefault ? `공고일 ${project.announceDate} 기준 6개월 전(${w.from})` : `신규채용 인정 시작 ${w.from}`;
    return { source: 'cashNewHire', reason: `${base} 이후 입사 · ${FUND_SOURCE_BASIS.cashNewHire}`, notes: [] };
  }
  return { source: 'inKind', notes: [] };
}

/** 고를 수 있는 재원. 전문연구사업자는 신고했을 때만 (이미 저장된 값은 유지할 수 있게 current 포함) */
export function selectableFundSources(company: CompanySettings, current?: FundSource): FundSource[] {
  const all: FundSource[] = ['inKind', 'cashNewHire', 'cashSpecialist', 'cashMinistry'];
  return all.filter((s) => s !== 'cashSpecialist' || company.specialistRegistered || current === 'cashSpecialist');
}
