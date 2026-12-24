/** A1: 재직과 참여 분리, 배정별 재원 (고시 제65조④, D35) */
import { describe, expect, it } from 'vitest';
import type { CompanySettings } from '../../src/domain/types';
import { datasetSchema } from '../../src/domain/schema';
import { toSpecialist } from '../../src/engine/fundKind';
import { computeReport } from '../../src/engine/report';
import {
  addMonthsToDate,
  newHireWindow,
  selectableFundSources,
  suggestFundSource,
} from '../../src/engine/suggest';
import { validate } from '../../src/engine/validate';
import { assignment, dataset, person, project, salary } from './fixtures';

const sme: CompanySettings = { size: 'sme', specialistRegistered: false };
const mid: CompanySettings = { size: 'midsize', specialistRegistered: false };
const large: CompanySettings = { size: 'large', specialistRegistered: false };
const pj = project({ id: 'pj', announceDate: '2026-03-02', periods: [{ year: 1, start: '2026-04', end: '2026-12' }, { year: 2, start: '2027-01', end: '2027-12' }] });

describe('신규채용 인정 기간', () => {
  it('시작 기본값 = 공고일 6개월 전, 끝은 없음 (D49)', () => {
    expect(newHireWindow(pj)).toEqual({ from: '2025-09-02', fromIsDefault: true });
  });
  it('이전 데이터에 저장된 인정 끝은 읽을 때 무시', () => {
    const d = dataset({ projects: [{ ...pj, newHireUntilMode: 'custom', newHireUntil: '2026-06-30' } as typeof pj] });
    const r = datasetSchema.safeParse(d);
    expect(r.success && r.data.projects[0]).toEqual(pj);
  });
  it('시작을 직접 입력하면 그 값 (공고일 없이도 판정 가능)', () => {
    const w = newHireWindow({ ...pj, announceDate: undefined, newHireFrom: '2026-01-01' });
    expect(w).toMatchObject({ from: '2026-01-01', fromIsDefault: false });
  });
  it('공고일·인정 시작이 모두 없으면 판정 불가', () => {
    expect(newHireWindow({ ...pj, announceDate: undefined })).toBeUndefined();
  });
  it('개월 빼기: 말일 넘침은 그 달 말일', () => {
    expect(addMonthsToDate('2026-08-31', -6)).toBe('2026-02-28');
    expect(addMonthsToDate('2028-08-31', -6)).toBe('2028-02-29');
    expect(addMonthsToDate('2026-03-02', -6)).toBe('2025-09-02');
  });
});

describe('재원 제안 (제안만, 확정 아님)', () => {
  it('중소·중견기업이고 입사일이 인정 기간 안이면 현금-신규채용 (제안) + 근거', () => {
    for (const c of [sme, mid]) {
      expect(suggestFundSource(person({ id: 'n', hireDate: '2025-12-22' }), pj, c)).toEqual({
        source: 'cashNewHire',
        reason: '공고일 2026-03-02 기준 6개월 전(2025-09-02) 이후 입사 · 제65조④제1호',
        notes: [],
      });
    }
  });
  it('경계: 인정 시작일 당일 입사는 포함, 하루 전은 제외', () => {
    expect(suggestFundSource(person({ id: 'a', hireDate: '2025-09-02' }), pj, sme).source).toBe('cashNewHire');
    expect(suggestFundSource(person({ id: 'b', hireDate: '2025-09-01' }), pj, sme).source).toBe('inKind');
  });
  it('끝을 두지 않음: 2차년도 입사도 제안', () => {
    expect(suggestFundSource(person({ id: 'b', hireDate: '2027-06-01' }), pj, sme).source).toBe('cashNewHire');
  });
  it('인정 시작을 직접 넣으면 근거 문장도 그 기준', () => {
    expect(suggestFundSource(person({ id: 'n', hireDate: '2026-02-01' }), { ...pj, newHireFrom: '2026-01-01' }, sme).reason).toBe(
      '신규채용 인정 시작 2026-01-01 이후 입사 · 제65조④제1호',
    );
  });
  it('대기업이면 신규채용 현금을 제안하지 않음', () => {
    expect(suggestFundSource(person({ id: 'n', hireDate: '2026-01-01' }), pj, large)).toEqual({ source: 'inKind', notes: ['대기업: 신규채용 현금은 제안하지 않음'] });
  });
  it('공고일 미입력이면 제안하지 않고 현물 + 안내', () => {
    expect(suggestFundSource(person({ id: 'n', hireDate: '2026-01-01' }), { ...pj, announceDate: undefined }, sme)).toEqual({
      source: 'inKind',
      notes: ['공고일 미입력: 신규채용 판정 불가'],
    });
  });
  it('전문연구사업자는 신고했을 때만 고를 수 있음 (이미 저장된 값은 유지)', () => {
    expect(selectableFundSources(sme)).toEqual(['inKind', 'cashNewHire', 'cashMinistry']);
    expect(selectableFundSources({ ...sme, specialistRegistered: true })).toEqual(['inKind', 'cashNewHire', 'cashSpecialist', 'cashMinistry']);
    expect(selectableFundSources(sme, 'cashSpecialist')).toContain('cashSpecialist');
    // 기본 제안은 신고해도 현물
    expect(suggestFundSource(person({ id: 'x', hireDate: '2010-01-01' }), pj, { ...sme, specialistRegistered: true }).source).toBe('inKind');
  });
});

describe('재원 검증 코드', () => {
  const base = (over: { company?: CompanySettings; announceDate?: string; hireDate?: string; fundSource?: 'inKind' | 'cashNewHire' | 'cashSpecialist' | 'cashMinistry' } = {}) =>
    dataset({
      company: over.company ?? sme,
      persons: [person({ id: 'p', hireDate: over.hireDate ?? '2026-01-05', salaryByYear: { 2026: salary(12_000_000) } })],
      projects: [{ ...pj, announceDate: 'announceDate' in over ? over.announceDate : pj.announceDate }],
      assignments: [assignment({ id: 'a', personId: 'p', projectId: 'pj', start: '2026-04', end: '2026-12', fundSource: over.fundSource ?? 'cashNewHire' })],
    });
  const of = (d: ReturnType<typeof base>, code: string) => validate(d).filter((i) => i.code === code);

  it('ANNOUNCE_DATE_MISSING(info): 배정이 있는 과제에 공고일 없음 (과제 1건), 대기업은 보고 안 함', () => {
    expect(of(base({ announceDate: undefined }), 'ANNOUNCE_DATE_MISSING')).toMatchObject([{ level: 'info', projectId: 'pj' }]);
    expect(of(base(), 'ANNOUNCE_DATE_MISSING')).toEqual([]);
    expect(of(base({ announceDate: undefined, company: large }), 'ANNOUNCE_DATE_MISSING')).toEqual([]);
    const noAssign = { ...base({ announceDate: undefined }), assignments: [] };
    expect(of(noAssign, 'ANNOUNCE_DATE_MISSING')).toEqual([]);
  });

  it('NEW_HIRE_OUT_OF_WINDOW(warning): 현금-신규채용인데 입사일이 인정 기간 밖 / 대기업', () => {
    expect(of(base(), 'NEW_HIRE_OUT_OF_WINDOW')).toEqual([]);
    expect(of(base({ hireDate: '2025-06-01' }), 'NEW_HIRE_OUT_OF_WINDOW')).toMatchObject([{ level: 'warning', assignmentId: 'a' }]);
    expect(of(base({ company: large }), 'NEW_HIRE_OUT_OF_WINDOW')).toMatchObject([{ level: 'warning', assignmentId: 'a' }]);
    // 공고일이 없으면 판정 불가 → 경고 없음 (info로 안내)
    expect(of(base({ hireDate: '2025-06-01', announceDate: undefined }), 'NEW_HIRE_OUT_OF_WINDOW')).toEqual([]);
    // 현물이면 보지 않음
    expect(of(base({ hireDate: '2025-06-01', fundSource: 'inKind' }), 'NEW_HIRE_OUT_OF_WINDOW')).toEqual([]);
  });

  it('SPECIALIST_NOT_REGISTERED(warning): 현금-전문연구사업자인데 신고 꺼짐', () => {
    expect(of(base({ fundSource: 'cashSpecialist' }), 'SPECIALIST_NOT_REGISTERED')).toMatchObject([{ level: 'warning', assignmentId: 'a' }]);
    expect(of(base({ fundSource: 'cashSpecialist', company: { size: 'sme', specialistRegistered: true } }), 'SPECIALIST_NOT_REGISTERED')).toEqual([]);
  });

  it('SPECIALIST_AVAILABLE(info): 신고 켬 + 현금-중앙행정기관 인정. 자동으로 바꾸지 않고, 일괄 변경은 그 재원만 (D79)', () => {
    const company = { size: 'sme', specialistRegistered: true } as const;
    const d = base({ fundSource: 'cashMinistry', company });
    expect(of(d, 'SPECIALIST_AVAILABLE')).toMatchObject([{ level: 'info', personId: d.persons[0]!.id, projectId: d.projects[0]!.id }]);
    expect(of(d, 'SPECIALIST_AVAILABLE')[0]!.message).toContain('전문연구사업자 신고 상태 — 현금-전문연구사업자로 바꿀 수 있음');
    expect(of(base({ fundSource: 'cashMinistry' }), 'SPECIALIST_AVAILABLE')).toEqual([]);
    for (const fundSource of ['inKind', 'cashNewHire', 'cashSpecialist'] as const) {
      const other = base({ fundSource, company });
      expect(of(other, 'SPECIALIST_AVAILABLE')).toEqual([]);
      expect(toSpecialist(other)).toBe(other.assignments);
    }
    // 같은 사람·과제의 배정이 여러 줄이어도 1건, 일괄 변경은 모두
    const [a] = d.assignments;
    const two = { ...d, assignments: [a!, { ...a!, id: 'a2' }] };
    expect(of(two, 'SPECIALIST_AVAILABLE')).toHaveLength(1);
    expect(toSpecialist(two)).toEqual(two.assignments.map((x) => ({ ...x, fundSource: 'cashSpecialist' })));
  });

  it('재원 경고·참고는 isComplete에 영향 없음, 금액도 그대로 (현금 재원 3가지 = 같은 현금)', () => {
    const amounts = (['cashNewHire', 'cashSpecialist', 'cashMinistry'] as const).map((f) => {
      const r = computeReport(base({ fundSource: f, hireDate: '2025-01-01' }));
      expect(r.isComplete).toBe(true);
      return r.total;
    });
    expect(amounts).toEqual([amounts[0], amounts[0], amounts[0]]);
    expect(amounts[0]).toEqual({ cash: 9_000_000, inKind: 0, total: 9_000_000 });
  });

  it('같은 사람·연차라도 현금 재원이 다르면 셀이 나뉨 (현금 합계는 셀의 합)', () => {
    const d = dataset({
      persons: [person({ id: 'p', salaryByYear: { 2026: salary(12_000_000) } })],
      projects: [project({ id: 'pj' })],
      assignments: [
        assignment({ personId: 'p', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 10, fundSource: 'cashNewHire' }),
        assignment({ personId: 'p', projectId: 'pj', start: '2026-01', end: '2026-12', rate: 20, fundSource: 'cashMinistry' }),
      ],
    });
    const r = computeReport(d);
    expect(r.cells.map((c) => [c.fundType, c.fundSource, c.amount])).toEqual([
      ['cash', 'cashNewHire', 1_200_000],
      ['cash', 'cashMinistry', 2_400_000],
    ]);
    expect(r.total).toEqual({ cash: 3_600_000, inKind: 0, total: 3_600_000 });
  });
});

describe('입사 3개월 이내 미배정 (UNASSIGNED_RECENT_HIRE, info)', () => {
  const d = dataset({
    persons: [
      person({ id: 'recent', hireDate: '2026-10-01' }),
      person({ id: 'old', hireDate: '2026-06-01' }),
      person({ id: 'assigned', hireDate: '2026-10-01' }),
      person({ id: 'future', hireDate: '2027-02-01' }),
      person({ id: 'left', hireDate: '2026-10-01', resignDate: '2026-11-30' }),
    ],
    projects: [project({ id: 'pj' })],
    assignments: [assignment({ personId: 'assigned', projectId: 'pj', start: '2026-10', end: '2026-12' })],
  });
  it('기준일이 있을 때만: 재직 중 · 입사 3개월 이내 · 배정 0건', () => {
    const r = computeReport(d, { asOf: '2026-12-22' });
    expect(r.issues.filter((i) => i.code === 'UNASSIGNED_RECENT_HIRE').map((i) => [i.level, i.personId])).toEqual([['info', 'recent']]);
    expect(computeReport(d).issues.some((i) => i.code === 'UNASSIGNED_RECENT_HIRE')).toBe(false);
  });
  it('경계: 입사일이 기준일 3개월 전 당일이면 포함', () => {
    const r = computeReport(d, { asOf: '2026-09-01' }); // 3개월 전 = 2026-06-01 (old 포함)
    expect(r.issues.filter((i) => i.code === 'UNASSIGNED_RECENT_HIRE').map((i) => i.personId)).toEqual(['old']);
  });
});
