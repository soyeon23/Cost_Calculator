/** A3: 월 중 시작·종료 달 계산 방식 (일할 · 반월 · 한 달), 일 단위 기간, 금액 기준 참여율 (D37) */
import { describe, expect, it } from 'vitest';
import type { Assignment, Dataset, PartialMonthMode, Project } from '../../src/domain/types';
import { datasetSchema } from '../../src/domain/schema';
import { computeCostLines, FINE_SCALE, monthFraction, RAW_DENOMINATOR, rawToWonExact } from '../../src/engine/cost';
import { computeReport } from '../../src/engine/report';
import { DEFAULT_PRESET } from '../../src/rules';
import { assignment, dataset, person, project, salary } from './fixtures';
import { randomDataset } from './random';

const pj = (mode: PartialMonthMode | undefined, over: Partial<Project> = {}) =>
  project({
    id: 'pj',
    announceDate: '2026-03-02',
    periods: [{ year: 1, start: '2026-07-16', end: '2026-12-31' }],
    laborCostCapByYear: { 1: 1e12 },
    ...(mode ? { partialMonth: mode } : {}),
    ...over,
  });

describe('그 달 계상 비율 (monthFraction)', () => {
  it('반월: 계상 시작일 1~15일이고 종료일 16일~말일이면 1개월, 아니면 0.5개월 (같은 달 시작·종료도 같은 규칙)', () => {
    const half = (s: number, e: number) => Number(monthFraction('half', s, e, 31)) / Number(FINE_SCALE);
    expect([half(1, 31), half(16, 31), half(3, 20), half(3, 10), half(1, 15), half(15, 16)]).toEqual([1, 0.5, 1, 0.5, 0.5, 1]);
  });
  it('일할: 일수 ÷ 그 달 일수 (2월·윤년 포함), 정확한 정수 분자', () => {
    expect(monthFraction('daily', 16, 31, 31)).toBe((16n * FINE_SCALE) / 31n);
    expect(monthFraction('daily', 1, 28, 28)).toBe(FINE_SCALE);
    expect(monthFraction('daily', 15, 29, 29)).toBe((15n * FINE_SCALE) / 29n);
    for (const dim of [28, 29, 30, 31]) for (let d = 1; d <= dim; d++) expect((BigInt(d) * FINE_SCALE) % BigInt(dim)).toBe(0n);
  });
  it('한 달: 항상 1개월', () => {
    expect(monthFraction('full', 20, 25, 31)).toBe(FINE_SCALE);
  });
});

describe('부록 예시 1: 반월, 과제 기간 2026-07-16~12-31 (천 원 미만 절사)', () => {
  const people = [
    person({ id: 'A', name: '가상A', salaryByYear: { 2026: salary(60_000_000) } }),
    person({ id: 'B', name: '가상B', salaryByYear: { 2026: salary(48_000_000) } }),
    person({ id: 'C', name: '가상C', salaryByYear: { 2026: salary(53_000_000) } }),
  ];
  const a = (id: string, personId: string, start: string, end: string, rate: number): Assignment =>
    assignment({ id, personId, projectId: 'pj', start, end, rate, fundSource: 'cashNewHire' });
  const before = dataset({
    persons: people,
    projects: [pj('half')],
    assignments: [a('a1', 'A', '2026-07-16', '2026-12-31', 30), a('b1', 'B', '2026-07-16', '2026-12-31', 40), a('c1', 'C', '2026-08-01', '2026-12-31', 35)],
  });
  const after: Dataset = {
    ...before,
    assignments: [
      a('a1', 'A', '2026-07-16', '2026-09-30', 30),
      a('a2', 'A', '2026-10-01', '2026-12-31', 50),
      a('b1', 'B', '2026-07-16', '2026-12-31', 40),
      a('c1', 'C', '2026-08-01', '2026-12-31', 35),
    ],
  };
  const byPerson = (d: Dataset) => Object.fromEntries(computeReport(d).persons.map((p) => [p.personId, p.total.total]));

  it('당초: 8,250 + 8,800 + 7,729 = 24,779 (가상C 7,729.17 → 7,729)', () => {
    expect(byPerson(before)).toEqual({ A: 8_250_000, B: 8_800_000, C: 7_729_000 });
    expect(computeReport(before).total.total).toBe(24_779_000);
  });
  it('변경: 가상A 3,750 + 7,500, 합계 27,779 (차이 +3,000)', () => {
    expect(byPerson(after).A).toBe(11_250_000);
    expect(computeReport(after).total.total).toBe(27_779_000);
    expect(computeReport(after).total.total - computeReport(before).total.total).toBe(3_000_000);
  });
  it('7/16~7/31 = 0.5개월: 가상B 7월 계상액 = 연봉 ÷ 12 × 0.5 × 40%', () => {
    const july = computeCostLines(before).find((l) => l.personId === 'B' && l.month === '2026-07')!;
    expect(rawToWonExact(july.raw)).toBe((48_000_000 / 12) * 0.5 * 0.4);
  });
  it('같은 데이터를 일할로: 7월 = 16/31', () => {
    const d = { ...before, projects: [pj('daily')] };
    const july = computeCostLines(d).find((l) => l.personId === 'B' && l.month === '2026-07')!;
    expect(july.raw).toBe((48_000_000n * 4000n * 16n * FINE_SCALE) / 31n);
  });
  it('같은 데이터를 한 달로: 7월 전체', () => {
    const d = { ...before, projects: [pj('full')] };
    expect(computeReport(d).persons.find((p) => p.personId === 'B')!.total.total).toBe(9_600_000);
  });
});

describe('입사·퇴사일에도 적용 (일할·반월), 한 달은 입사월·퇴사월 전체', () => {
  const d = (mode: PartialMonthMode) =>
    dataset({
      persons: [person({ id: 'p', hireDate: '2026-07-16', resignDate: '2026-09-10', salaryByYear: { 2026: salary(31_000_000) } })],
      projects: [project({ id: 'pj', partialMonth: mode, periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e12 } })],
      assignments: [assignment({ personId: 'p', projectId: 'pj', start: '2026-07', end: '2026-09', rate: 100 })],
    });
  const months = (mode: PartialMonthMode) => computeCostLines(d(mode)).map((l) => [l.month, Number((l.raw * 1000n) / RAW_DENOMINATOR) / 1000]);
  const m = 31_000_000 / 12;
  it('일할: 7월 16/31, 8월 1, 9월 10/30', () => {
    expect(months('daily')).toEqual([
      ['2026-07', Math.floor(((m * 16) / 31) * 1000) / 1000],
      ['2026-08', Math.floor(m * 1000) / 1000],
      ['2026-09', Math.floor(((m * 10) / 30) * 1000) / 1000],
    ]);
  });
  it('반월: 7월 0.5(16일 시작), 9월 0.5(15일 이전 종료)', () => {
    expect(computeCostLines(d('half')).map((l) => Number(l.raw) / Number(RAW_DENOMINATOR) / m)).toEqual([0.5, 1, 0.5]);
  });
  it('한 달: 입사월·퇴사월 전체 (지금과 같음)', () => {
    expect(computeCostLines(d('full')).map((l) => Number(l.raw) / Number(RAW_DENOMINATOR) / m)).toEqual([1, 1, 1]);
  });
});

describe('참여율 합계는 금액 기준 (고시 제65조①): Σ 참여율 × 그 달 계상 비율', () => {
  const two = (mode: PartialMonthMode, a1: Partial<Assignment>, a2: Partial<Assignment>) =>
    dataset({
      persons: [person({ id: 'p', salaryByYear: { 2026: salary(31_000_000) } })],
      projects: [
        project({ id: 'A', partialMonth: mode, announceDate: '2026-01-01', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e12 } }),
        project({ id: 'B', partialMonth: mode, announceDate: '2026-01-01', periods: [{ year: 1, start: '2026-01', end: '2026-12' }], laborCostCapByYear: { 1: 1e12 } }),
      ],
      assignments: [assignment({ id: 'a1', personId: 'p', projectId: 'A', ...a1 }), assignment({ id: 'a2', personId: 'p', projectId: 'B', ...a2 })],
    });
  const codesOf = (d: Dataset) => computeReport(d).issues.map((i) => [i.code, i.month]);

  it('7/1~15 A 100% + 7/16~31 B 100% (일할) → 48.4% + 51.6% = 100%, 통과·경고 없음', () => {
    const d = two('daily', { start: '2026-07-01', end: '2026-07-15', rate: 100 }, { start: '2026-07-16', end: '2026-07-31', rate: 100 });
    expect(codesOf(d)).toEqual([]);
    const m = computeReport(d).personMonths.find((x) => x.month === '2026-07')!;
    expect(m.totalBp).toBe(10000);
  });

  it('7/1~15 A 60% + 7월 B 50% (일할) → 금액 기준 통과(79.04%), 같은 날 110% → RATE_OVERLAP_DAY(warning)', () => {
    const d = two('daily', { start: '2026-07-01', end: '2026-07-15', rate: 60 }, { start: '2026-07', end: '2026-07', rate: 50 });
    const r = computeReport(d);
    expect(r.issues.filter((i) => i.code === 'RATE_OVER')).toEqual([]);
    expect(r.issues.filter((i) => i.code === 'RATE_OVERLAP_DAY')).toMatchObject([{ level: 'warning', personId: 'p', month: '2026-07' }]);
    expect(r.issues.find((i) => i.code === 'RATE_OVERLAP_DAY')!.message).toContain('특정 기간 참여율 겹침 100% 초과');
    // 6000 × 15/31 + 5000 = 7903.2… → 화면 값은 올림(0.01%p 단위)
    expect(r.personMonths.find((x) => x.month === '2026-07')!.totalBp).toBe(7904);
    expect(r.isComplete).toBe(true);
  });

  it('금액 기준으로도 넘으면 RATE_OVER(error)만 (겹침 경고는 중복 보고 안 함)', () => {
    const d = two('daily', { start: '2026-07-01', end: '2026-07-20', rate: 100 }, { start: '2026-07', end: '2026-07', rate: 50 });
    expect(codesOf(d)).toEqual([['RATE_OVER', '2026-07']]);
  });

  it('한 달 방식에서는 일 단위로 나눠도 그 달 전체: 7/1~15 100% + 7/16~31 100% = 200% → RATE_OVER', () => {
    const d = two('full', { start: '2026-07-01', end: '2026-07-15', rate: 100 }, { start: '2026-07-16', end: '2026-07-31', rate: 100 });
    expect(codesOf(d)).toEqual([['RATE_OVER', '2026-07']]);
  });

  it('반월: 7/1~15 A 100%(0.5) + 7/16~31 B 100%(0.5) = 100% 통과', () => {
    const d = two('half', { start: '2026-07-01', end: '2026-07-15', rate: 100 }, { start: '2026-07-16', end: '2026-07-31', rate: 100 });
    expect(codesOf(d)).toEqual([]);
  });

  it('3책5공(과제 수) 점검은 그대로: 그 달에 배정이 있으면 1개', () => {
    const d = two('daily', { start: '2026-07-01', end: '2026-07-15', rate: 10 }, { start: '2026-07-16', end: '2026-07-31', rate: 10 });
    expect(computeReport(d).personMonths.find((x) => x.month === '2026-07')!.items.filter((i) => i.counted)).toHaveLength(2);
  });
});

describe('일 단위 입력이 없으면 지금과 같은 결과 (일할 = 반월 = 한 달)', () => {
  it.each(Array.from({ length: 60 }, (_, i) => i + 1))('무작위 데이터 seed %i: 세 방식의 셀 정확값·검증 결과가 같음', (seed) => {
    const base = randomDataset(seed);
    // 입사·퇴사일을 월 단위(1일·말일)로 맞춤 — 월 중 입사는 일할·반월에서 달라지는 것이 정상
    const last = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
    const monthOnly: Dataset = {
      ...base,
      persons: base.persons.map((p) => ({
        ...p,
        hireDate: `${p.hireDate!.slice(0, 7)}-01`,
        ...(p.resignDate ? { resignDate: `${p.resignDate.slice(0, 7)}-${last(p.resignDate.slice(0, 7))}` } : {}),
      })),
    };
    const as = (mode: PartialMonthMode) => ({ ...monthOnly, projects: monthOnly.projects.map((p) => ({ ...p, partialMonth: mode })) });
    const full = computeReport(as('full'));
    for (const mode of ['daily', 'half'] as const) {
      const r = computeReport(as(mode));
      expect(r.cells.map((c) => c.raw)).toEqual(full.cells.map((c) => c.raw));
      expect(r.issues).toEqual(full.issues);
    }
  });

  it('세밀한 단위로 바꿔도 한 달 셀은 기존 정확값(1/120000원) × 377,580 그대로', () => {
    const d = randomDataset(7);
    for (const c of computeReport(d).cells) expect(c.raw % FINE_SCALE).toBe(0n);
    expect(FINE_SCALE).toBe(377_580n); // 28·29·30·31의 최소공배수
    expect(RAW_DENOMINATOR).toBe(120_000n * 377_580n);
  });
});

describe('정수 단위 넘침 없음 (BigInt): 월급 5,000만 원 × 12개월 × 31일 일할 조합', () => {
  const annual = 600_000_000; // 월급 5,000만 원
  const unitOne = { ...DEFAULT_PRESET, rounding: { unit: 1, mode: 'floor' as const } };
  const dim = (m: number) => new Date(Date.UTC(2027, m, 0)).getUTCDate();

  it('중간 계산은 Number 안전 범위를 넘는 크기 (BigInt가 필요한 이유)', () => {
    expect(BigInt(annual) * 10000n * FINE_SCALE).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
  });

  it('시작 월 1~12 × 시작일 1~말일, 종료 2027-12-31, 참여율 33.33%: 원 단위까지 정확, 결과 ≤ MAX_SAFE_INTEGER', () => {
    let cases = 0;
    for (let sm = 1; sm <= 12; sm++) {
      for (let sd = 1; sd <= dim(sm); sd++) {
        const start = `2027-${String(sm).padStart(2, '0')}-${String(sd).padStart(2, '0')}`;
        const d = dataset({
          persons: [person({ id: 'p', salaryByYear: { 2027: salary(annual) } })],
          projects: [project({ id: 'pj', partialMonth: 'daily', periods: [{ year: 1, start: '2027-01', end: '2027-12' }] })],
          assignments: [assignment({ personId: 'p', projectId: 'pj', start, end: '2027-12-31', rate: 33.33 })],
          presets: [unitOne],
        });
        const got = computeReport(d).total.total;
        // 독립 계산: Σ 월 (월급 × 33.33% × 일수/말일) 을 분수로 합산한 뒤 원 미만 절사
        let num = 0n;
        let den = 1n;
        for (let m = sm; m <= 12; m++) {
          const days = BigInt(m === sm ? dim(m) - sd + 1 : dim(m));
          const n = 50_000_000n * 3333n * days;
          const dd = 10000n * BigInt(dim(m));
          num = num * dd + n * den;
          den = den * dd;
        }
        expect(got).toBe(Number(num / den));
        expect(Number.isSafeInteger(got)).toBe(true);
        cases++;
      }
    }
    expect(cases).toBe(365);
  });
});

describe('스키마: 과제·배정 기간은 YYYY-MM 또는 YYYY-MM-DD', () => {
  const base = () =>
    dataset({
      persons: [person({ id: 'p' })],
      projects: [project({ id: 'pj', partialMonth: 'daily', periods: [{ year: 1, start: '2026-07-16', end: '2026-12-31' }] })],
      assignments: [assignment({ personId: 'p', projectId: 'pj', start: '2026-07-16', end: '2026-12' })],
    });
  it('섞어 써도 통과, 시작 > 종료면 거부 (같은 달 안의 일도 비교)', () => {
    expect(datasetSchema.safeParse(base()).success).toBe(true);
    const bad = base();
    bad.assignments[0] = { ...bad.assignments[0]!, start: '2026-07-20', end: '2026-07-10' };
    expect(datasetSchema.safeParse(bad).success).toBe(false);
    const ok = base();
    ok.assignments[0] = { ...ok.assignments[0]!, start: '2026-07', end: '2026-07-10' };
    expect(datasetSchema.safeParse(ok).success).toBe(true);
  });
  it('월 중 계산 방식은 daily · half · full', () => {
    const d = base();
    expect(datasetSchema.safeParse({ ...d, projects: [{ ...d.projects[0], partialMonth: 'weekly' }] }).success).toBe(false);
  });
});
