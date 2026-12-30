/** 참여율 현황 표 붙여넣기 (D62, 개편 4차 G2 · D67). 이름·금액은 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { Dataset } from '../../src/domain/types';
import { salaryForMonth } from '../../src/engine/cost';
import { openSalaryRecord } from '../../src/engine/estimate';
import { changeAnnual } from '../../src/ui/sheet/salaryPaste';
import { pairRate } from '../../src/engine/pairRate';
import { computeRateStatus } from '../../src/engine/rateStatus';
import { parseClipboard } from '../../src/ui/people/model';
import { fundKindText, pairText, visibleColumns, type OptionalColumn } from '../../src/ui/sheet/model';
import { aliasKey, looksLikeRatio, planPaste, readPastedRate, type PasteInput } from '../../src/ui/sheet/paste';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';
import { appendixData, TODAY } from '../engine/rateFixture';

const YEARS = [
  { year: 1, start: '2026-01', end: '2026-12' },
  { year: 2, start: '2027-01', end: '2027-12' },
];
const ALL = { start: '2026-01', end: '2027-12' };
const base = (over: Partial<Dataset> = {}) =>
  dataset({
    persons: ['a', 'b', 'c'].map((id) => person({ id, name: `가상${id.toUpperCase()}`, salaryHistory: [openSalaryRecord(48_000_000)] })),
    projects: [project({ id: 'x', code: 'RS-X', name: '과제X', periods: YEARS }), project({ id: 'y', code: 'RS-Y', name: '과제Y', periods: YEARS })],
    ...over,
  });
let seq = 0;
const cols = (d: Dataset, shown: OptionalColumn[] = [], date = TODAY) => visibleColumns(d, { date, shown });
/** 열: 0 이름 · 1 연봉 · 2 과제X · 3 과제Y */
const plan = (d: Dataset, text: string, opts: Partial<PasteInput> = {}) => planPaste(d, { cells: parseClipboard(text), cols: cols(d), ym: '2026-12', newId: () => `n${++seq}`, ...opts });
const pairOf = (d: Dataset, personId: string, projectId: string) => pairRate(d, { personId, projectId });
const rates = (d: Dataset) => Object.fromEntries(d.persons.map((p) => [p.name, ['x', 'y'].map((id) => pairText(pairOf(d, p.id, id)))]));
const funds = (d: Dataset) => Object.fromEntries(d.persons.map((p) => [p.name, ['x', 'y'].map((id) => fundKindText(pairOf(d, p.id, id).assignments))]));

describe('연봉만 수정 (D90)', () => {
  const YM = '2026-12';
  const pay = (d: Dataset, id: string) => d.persons.find((p) => p.id === id)!.salaryHistory.map((r) => [r.openStart ? '처음' : r.effectiveFrom, r.components.baseSalary]);
  const at = (d: Dataset, id: string, ym: string) => salaryForMonth(d.persons.find((p) => p.id === id)!, ym)?.components.baseSalary;
  const d = base({ assignments: [assignment({ personId: 'a', projectId: 'x', ...ALL, rate: 40, autoSpan: true })] });

  it('이름·연봉만: 연봉만 바뀌고 배정은 그대로. 내린 사람·변경 없음·빈칸 유지·없는 이름', () => {
    const e = { ...d, persons: [...d.persons, person({ id: 'e', name: '가상E', position: '책임', salaryHistory: [openSalaryRecord(48_000_000)] })] };
    const text = '가상A\t50,000,000\n가상B\t45,000,000\n가상C\t48,000,000\n가상E\t\n가상Z\t30,000,000\n합계\t99,000,000';
    for (const t of [text, `이름\t연봉(원)\n${text}`]) {
      const p = plan(e, t);
      expect(p.salaryOnly).toEqual({ unchanged: 1, kept: 1, notFound: ['가상Z'] });
      expect(p.changes).toEqual([
        { person: '가상A', column: '연봉', from: '48,000,000', to: '50,000,000', secret: true, note: '현재 연봉' },
        { person: '가상B', column: '연봉', from: '48,000,000', to: '45,000,000', secret: true, down: true, note: '현재 연봉' },
      ]);
      expect(p.problems.map((x) => x.text)).toEqual(['합계']);
      const next = p.apply(e);
      expect(next.assignments).toBe(e.assignments);
      expect(next.persons).toHaveLength(4);
      expect([pay(next, 'a'), pay(next, 'b')]).toEqual([[['처음', 50_000_000]], [['처음', 45_000_000]]]);
      expect(next.persons.slice(2)).toEqual(e.persons.slice(2));
    }
  });

  it("'적용 시작 월': 그 달부터 변경으로 추가, 같은 달이면 바꿈, 빈칸이면 현재 연봉, 읽을 수 없으면 넣지 않음", () => {
    const p = plan(d, '이름\t연봉\t적용 시작 월(YYYY-MM)\n가상A\t50,000,000\t2027-04\n가상B\t51,000,000\t\n가상C\t52,000,000\t내년');
    expect(p.changes.map((c) => c.note)).toEqual(['2027-04부터', '현재 연봉']);
    expect(p.problems).toMatchObject([{ line: 4, column: '적용 시작 월', text: '내년' }]);
    const next = p.apply(d);
    expect(pay(next, 'a')).toEqual([['처음', 48_000_000], ['2027-04', 50_000_000]]);
    expect([at(next, 'a', '2027-03'), at(next, 'a', '2027-04'), at(next, 'b', '2027-01'), at(next, 'c', '2027-04')]).toEqual([48_000_000, 50_000_000, 51_000_000, 48_000_000]);
    const again = plan(next, '가상A\t53,000,000\t202704');
    expect(pay(again.apply(next), 'a')).toEqual([['처음', 48_000_000], ['2027-04', 53_000_000]]);
    // 이력이 여러 건이면 지금 적용 중인 연봉만 바꾸고, 뒤의 변경은 그대로
    const now = plan(next, '가상A\t49,000,000');
    expect(now.changes[0]!.note).toBe('현재 연봉 · 2027-04 변경은 그대로');
    expect(pay(now.apply(next), 'a')).toEqual([['처음', 49_000_000], ['2027-04', 50_000_000]]);
  });

  it("'처음부터 적용' 연봉의 시작월(입사월)과 같거나 앞선 달부터 바꿔도 새 연봉이 적용됨", () => {
    const p0 = person({ id: 'a', name: '가상A', salaryHistory: [openSalaryRecord(48_000_000, '2026-05')] });
    for (const from of ['2026-05', '2026-03']) {
      const next = changeAnnual(p0, 50_000_000, YM, from);
      const val = (ym: string) => salaryForMonth(next, ym)?.components.baseSalary;
      expect([val('2026-02'), val(from), val('2027-01')]).toEqual([48_000_000, 50_000_000, 50_000_000]);
    }
    expect(changeAnnual({ ...p0, salaryHistory: [] }, 50_000_000, YM, '2027-01').salaryHistory).toMatchObject([{ effectiveFrom: '2027-01', components: { baseSalary: 50_000_000 } }]);
  });

  it('항목별 연봉·동명이인·0원·못 읽는 금액은 이유와 함께 넣지 않음', () => {
    const x = base({ persons: [person({ id: 'a', name: '가상A', salaryHistory: [{ effectiveFrom: '2026-01', components: salary(40_000_000, { bonus: 1_000_000 }) }] }), ...['b', 'c'].map((id) => person({ id, name: '가상B' })), person({ id: 'e', name: '가상E' }), person({ id: 'f', name: '가상F' })] });
    const p = plan(x, '이름\t연봉\n가상A\t50,000,000\n가상B\t50,000,000\n가상E\t0\n가상F\t오천만');
    expect(p.changes).toEqual([]);
    expect(p.problems.map((y) => y.line)).toEqual([2, 3, 4, 5]);
    expect(p.apply(x)).toBe(x);
  });

  it("과제·직급 열이 있거나, '+ 사람 추가' 줄에 붙여넣거나, 등록된 사람이 없으면 이전처럼", () => {
    expect(plan(d, '이름\t연봉\t과제X\n가상A\t50,000,000\t30').salaryOnly).toBeUndefined();
    expect(plan(d, '이름\t연봉\t없는 과제\n가상A\t50,000,000\t30')).toMatchObject({ missing: [{ name: '없는 과제' }] });
    expect(plan(d, '가상N\t30,000,000', { at: { col: 0 } }).newPeople).toEqual(['가상N']);
    expect(plan({ ...d, persons: [] }, '이름\t연봉\n가상N\t30,000,000').newPeople).toEqual(['가상N']);
    // 참여율과 함께 온 적용 시작 월: 달을 무시하고 현재 연봉을 바꾸지 않음
    const p = plan(d, '이름\t연봉\t적용 시작 월\t과제X\n가상A\t50,000,000\t2027-04\t30');
    expect(p.changes.map((c) => c.column)).toEqual(['과제X']);
    expect(p.problems).toMatchObject([{ column: '적용 시작 월' }]);
  });
});

describe('범위 맞추기', () => {
  it("이름 열이 없으면 막음: 여러 줄·여러 칸·머리글만 있는 표. 값 하나는 그 칸의 사람에게", () => {
    const d = base();
    const nothing = { needsName: true, changes: [], problems: [], newPeople: [], missing: [] };
    for (const text of ['51\t26\n30\t10', '51\n30', '51\t26', '과제X\t과제Y\n51\t26']) {
      const p = plan(d, text, { at: { col: 2, personId: 'b' } });
      expect(p).toMatchObject(nothing);
      expect(p.apply(d)).toBe(d);
    }
    expect(plan(d, '51\n30', { at: { col: 0 } })).toMatchObject(nothing); // 이름 칸이어도 숫자는 이름이 아님
    expect(plan(d, '51')).toMatchObject(nothing); // 붙여넣기 버튼으로 숫자 하나
    const one = plan(d, '0.51', { at: { col: 2, personId: 'b' } });
    expect(one.needsName).toBeUndefined();
    expect(rates(one.apply(d))).toEqual({ 가상A: ['', ''], 가상B: ['51%', ''], 가상C: ['', ''] });
  });

  it('3명 × 2과제: 이름으로 맞추고 선택한 칸부터. 과제마다 총 사업기간 배정 한 줄', () => {
    const d = base();
    const p = plan(d, '가상A\t51\t26\n가상B\t30\t?\n가상C\t0\t10%', { at: { col: 2 } });
    expect(p).toMatchObject({ newPeople: [], problems: [], kept: 0 });
    expect(p.changes).toHaveLength(6);
    const next = p.apply(d);
    expect(rates(next)).toEqual({ 가상A: ['51%', '26%'], 가상B: ['30%', '미정'], 가상C: ['0%', '10%'] });
    expect(next.assignments).toHaveLength(6);
    expect(next.assignments[0]).toMatchObject({ ...ALL, autoSpan: true });
  });

  it('첫 열이 이름이면 이름으로 찾고, 없는 이름은 새 사람. 빈칸은 기존 값 유지', () => {
    const d = base({ assignments: [assignment({ personId: 'c', projectId: 'y', ...ALL, rate: 40, autoSpan: true })] });
    for (const at of [{ col: 2 }, { col: 0 }]) {
      const text = at.col === 0 ? '가상C\t\t51\t\n가상N\t30,000,000\t20\t30\n가상A\t\t\t5' : '가상C\t51\t\n가상N\t20\t30\n가상A\t\t5';
      const p = plan(d, text, { at });
      expect(p.newPeople).toEqual(['가상N']);
      const next = p.apply(d);
      expect(rates(next)).toEqual({ 가상A: ['', '5%'], 가상B: ['', ''], 가상C: ['51%', '40%'], 가상N: ['20%', '30%'] });
      expect(next.persons.at(-1)!.salaryHistory[0]?.components.baseSalary).toBe(at.col === 0 ? 30_000_000 : undefined);
      expect(next.persons.slice(0, 3)).toEqual(d.persons);
    }
  });

  it('머리글이 있으면 열 순서와 상관없이 이름·과제번호로 맞추고, 꺼 둔 열도 받고, 모르는 열은 알림', () => {
    const d = base();
    const p = plan(d, '과제Y 참여율\t이름\t비고\t직급\t연봉 (원)\t입사일\tRS-X\t합계\t잔여\n26\t가상A\t메모\t책임\t50,000,000\t20250401\t51\t77\t23');
    expect(p.problems).toMatchObject([{ line: 1, column: '비고' }]);
    const next = p.apply(d);
    expect(rates(next)['가상A']).toEqual(['51%', '26%']);
    expect(next.persons[0]).toMatchObject({ position: '책임', hireDate: '2025-04-01' });
    expect(next.persons[0]!.salaryHistory[0]!.components.baseSalary).toBe(50_000_000);
    expect(p.changes.find((c) => c.column === '연봉')?.secret).toBe(true);
  });

  it('조직 인원에서 쓰던 순서(이름·직급·입사일·연봉·퇴사일)는 열을 켜면 그대로', () => {
    const d = base({ persons: [] });
    const p = plan(d, '가상A\t책임\t2020-03-02\t48,000,000\t\n가상B\t\t\t36000000원\t2027-06', { cols: cols(d, ['position', 'hireDate', 'resignDate']) });
    expect(p.newPeople).toEqual(['가상A', '가상B']);
    expect(p.apply(d).persons).toMatchObject([
      { name: '가상A', position: '책임', hireDate: '2020-03-02' },
      { name: '가상B', resignDate: '2027-06-30' },
    ]);
  });
});

describe("'연구 인력' 열 (D102)", () => {
  const offIn = (d: Dataset) => d.persons.filter((p) => p.researcher === false).map((p) => p.name);
  it('O/X로 켜고 끔. 빈칸은 기존 값 유지, 새 사람의 빈칸은 켬, 읽을 수 없으면 바꾸지 않고 알림', () => {
    const d = base();
    const start = { ...d, persons: d.persons.map((p) => (p.id === 'b' || p.id === 'c' ? { ...p, researcher: false as const } : p)) };
    for (const head of ['연구 인력', '연구인력(O/X)']) {
      const p = plan(start, `이름\t${head}\n가상A\tx\n가상B\tO\n가상C\t\n가상D\tX\n가상E\t`);
      expect(p.problems).toEqual([]);
      expect(p.changes.filter((c) => c.column === '연구 인력').map((c) => [c.person, c.from, c.to]).slice(0, 2)).toEqual([['가상A', 'O', 'X'], ['가상B', 'X', 'O']]);
      expect(offIn(p.apply(start))).toEqual(['가상A', '가상C', '가상D']);
    }
    const bad = plan(start, '이름\t연구 인력\n가상A\t모름');
    expect(bad.problems).toMatchObject([{ column: '연구 인력', text: '모름' }]);
    expect(offIn(bad.apply(start))).toEqual(['가상B', '가상C']);
  });
});

describe('회사 시트 그대로', () => {
  it('부록: 이름 | 과제X | 과제Y 표를 머리글까지 붙여넣으면 합계·잔여가 부록과 같음. 합계 줄은 사람으로 만들지 않음', () => {
    const d = { ...appendixData(), persons: [], assignments: [] };
    const sheet = ['이름\t과제X\t과제Y', '가상A\t64%\t35%', '가상B\t30%\t10%', '가상C\t-\t18%', '가상D\t51%\t26%', '가상E\t\t', '가상F\t60%\t15%', '합계\t205%\t104%'].join('\n');
    const p = plan(d, sheet);
    expect(p.newPeople).toHaveLength(6);
    expect(p.problems).toMatchObject([{ column: '이름', text: '합계' }]);
    const next = p.apply(d);
    expect([...computeRateStatus(next, TODAY).values()].map((s) => [s.totalBp / 100, s.remainingBp / 100])).toEqual([[99, 1], [40, 60], [18, 82], [77, 23], [0, 100], [75, 25]]);
  });

  it("과제마다 '지급구분 · 참여율' 두 열: 한 줄 머리글, 두 줄 머리글(병합), 지급구분이 뒤에 오는 순서 모두 같은 결과", () => {
    const want = { 가상A: ['현금', '현물'], 가상B: ['현물', ''], 가상C: ['', ''] };
    const sheets = [
      '이름\t지급구분\t과제X\t지급구분\t과제Y\n가상A\t현금\t51\t현물\t26\n가상B\t현물\t30\t\t',
      '이름\t과제X 지급구분\t과제X 참여율\t과제Y 지급구분\t과제Y 참여율(%)\n가상A\t현금\t51\t현물\t26\n가상B\t현물\t30\t\t',
      '이름\t과제X\t\t과제Y\t\n\t지급구분\t참여율\t지급구분\t참여율\n가상A\t현금\t51\t현물\t26\n가상B\t현물\t30\t\t',
      '이름\t과제X\t지급구분\t과제Y\t지급구분\n가상A\t51\t현금\t26\t현물\n가상B\t30\t현물\t\t',
    ];
    for (const s of sheets) {
      const d = base();
      const p = plan(d, s);
      expect(p.problems).toEqual([]);
      const next = p.apply(d);
      expect(rates(next)).toEqual({ 가상A: ['51%', '26%'], 가상B: ['30%', ''], 가상C: ['', ''] });
      expect(funds(next)).toEqual(want);
    }
  });

  it("'현금' 저장 재원: 신고 켬 → 기존 인력은 현금-전문연구사업자, 신규채용 요건에 맞으면 현금-신규채용. 신고 끔 → 기존 동작. 이미 저장된 현금 재원은 유지 (D79)", () => {
    const text = '이름\t과제X 지급구분\t과제X 참여율\n가상A\t현금\t51\n가상B\t현금\t40\n가상C\t현금\t30';
    const of = (specialistRegistered: boolean) => {
      const d = base({ company: { size: 'sme', specialistRegistered }, assignments: [assignment({ personId: 'c', projectId: 'x', ...ALL, rate: 10, autoSpan: true, fundSource: 'cashMinistry' })] });
      d.projects[0] = { ...d.projects[0]!, announceDate: '2026-01-10' };
      d.persons[1] = { ...d.persons[1]!, hireDate: '2025-12-01' };
      const next = plan(d, text).apply(d);
      return ['a', 'b', 'c'].map((id) => pairOf(next, id, 'x').assignments[0]!.fundSource);
    };
    expect(of(true)).toEqual(['cashSpecialist', 'cashNewHire', 'cashMinistry']);
    expect(of(false)).toEqual(['cashMinistry', 'cashNewHire', 'cashMinistry']);
  });

  it('한 과제에 현금과 현물이 섞여 들어오면 오류로 알리고 그 칸은 넣지 않음. 과제가 다르면 달라도 됨 (D78)', () => {
    const d = base({ assignments: [assignment({ personId: 'b', projectId: 'x', ...ALL, rate: 30, autoSpan: true })] });
    const p = plan(d, '이름\t과제X 지급구분\t과제X 참여율\t과제X 지급구분\t과제Y 지급구분\t과제Y 참여율\n가상A\t현금\t51\t현물\t현물\t26\n가상B\t현금\t40\t현금\t현금\t10');
    expect(p.problems).toMatchObject([{ line: 2, column: '과제X 지급구분', text: '현금 · 현물', reason: expect.stringContaining('섞여 있어') }]);
    const next = p.apply(d);
    expect(rates(next)).toEqual({ 가상A: ['', '26%'], 가상B: ['40%', '10%'], 가상C: ['', ''] });
    expect(funds(next)).toEqual({ 가상A: ['', '현물'], 가상B: ['현금', '현금'], 가상C: ['', ''] });
  });

  it('지급구분이 하나뿐이면 모든 과제에 적용. 참여율을 비우면 이미 있는 배정의 지급구분만 바꿈. 못 읽으면 알림', () => {
    const d = base({ assignments: [assignment({ personId: 'b', projectId: 'x', ...ALL, rate: 30, autoSpan: true })] });
    const p = plan(d, '이름\t지급구분\t과제X\t과제Y\n가상A\t현금\t51\t26\n가상B\t현금\t\t\n가상C\t기타\t10\t');
    expect(p.problems).toMatchObject([{ line: 4, text: '기타', reason: "'현금' 또는 '현물'로 쓰세요" }]);
    const next = p.apply(d);
    expect(funds(next)).toEqual({ 가상A: ['현금', '현금'], 가상B: ['현금', ''], 가상C: ['현물', ''] });
    expect(rates(next)['가상B']).toEqual(['30%', '']);
  });

  it("'현금'은 신규채용 요건에 맞으면 현금-신규채용, 이미 현금이면 세부 재원 유지. '재원 확인 필요'는 급여 정산을 켰을 때만", () => {
    const d = base({
      persons: [person({ id: 'a', name: '가상A', hireDate: '2025-12-01' }), person({ id: 'b', name: '가상B', hireDate: '2020-01-01' }), person({ id: 'c', name: '가상C' })],
      projects: [project({ id: 'x', name: '과제X', periods: YEARS, announceDate: '2025-12-20' })],
      assignments: [assignment({ personId: 'c', projectId: 'x', ...ALL, rate: 5, autoSpan: true, fundSource: 'cashSpecialist' })],
    });
    const text = '이름\t지급구분\t과제X\n가상A\t현금\t10\n가상B\t현금\t10\n가상C\t현금\t10';
    const off = plan(d, text);
    expect(off.apply(d).assignments.map((a) => [a.personId, a.fundSource]).sort()).toEqual([['a', 'cashNewHire'], ['b', 'cashMinistry'], ['c', 'cashSpecialist']]);
    expect(off.changes.some((c) => c.check)).toBe(false);
    expect(plan(d, text, { settlement: true }).changes.map((c) => c.check)).toEqual(['재원 확인 필요', '재원 확인 필요', undefined]);
  });

  it('끝난 과제처럼 표에 안 보이는 과제도 머리글로 맞춤. 같은 이름의 과제가 둘이면 과제번호로', () => {
    const d = base({ projects: [...base().projects, project({ id: 'old', code: 'RS-O', name: '과제X', periods: [{ year: 1, start: '2024-01', end: '2024-12' }] })] });
    expect(cols(d)).toHaveLength(4);
    const p = plan(d, '이름\t과제X\tRS-O\n가상A\t10\t20');
    expect(p.problems.map((x) => x.reason)).toEqual(['같은 이름의 과제가 둘 이상 · 과제번호로 쓰세요']);
    expect(p.apply(d).assignments).toMatchObject([{ projectId: 'old', rate: 20, start: '2024-01', end: '2024-12' }]);
  });
});

describe('바꾸지 않고 이유를 적는 값', () => {
  it('못 읽는 참여율·날짜·연봉, 넘치는 줄과 열', () => {
    const d = base();
    const p = plan(d, '가상A\tabc\t26\n가상B\t101\t5\n가상C\t12.345\t5', { at: { col: 2 } });
    expect(p.problems.map((x) => [x.line, x.column, x.text])).toEqual([
      [1, '과제X', 'abc'],
      [2, '과제X', '101'],
      [3, '과제X', '12.345'],
    ]);
    expect(p.changes).toHaveLength(3);
    const q = plan(d, '이름\t입사일\t연봉\t퇴사일\n가상A\t2025-02-30\t오천만\t2019-01');
    expect(q.problems.map((x) => x.column)).toEqual(['입사일', '연봉', '퇴사일']);
    expect(q.apply(d).persons).toEqual(d.persons);
  });

  it("동명이인, 붙여넣은 이름 중복, '연차별' 칸, 항목별 연봉", () => {
    const d = base({
      persons: [
        person({ id: 'a', name: '가상A', salaryHistory: [{ effectiveFrom: '2020-01', components: salary(30_000_000, { bonus: 1_000_000 }) }] }),
        person({ id: 'b', name: '가상B' }),
        person({ id: 'c', name: '가상B' }),
      ],
      assignments: [
        assignment({ personId: 'a', projectId: 'x', start: '2026-01', end: '2026-12', rate: 30 }),
        assignment({ personId: 'a', projectId: 'x', start: '2027-01', end: '2027-12', rate: 50 }),
      ],
    });
    const p = plan(d, '가상A\t40,000,000\t20\t10\n가상B\t\t20\t10\n가상A\t\t1\t2', { at: { col: 0 } });
    expect(p.problems.map((x) => [x.line, x.column, x.secret ?? false])).toEqual([
      [1, '연봉', true],
      [2, '이름', false],
      [3, '이름', false],
    ]);
    expect(p.held).toEqual([{ person: '가상A', column: '과제X', now: '연차별 2026-01~2026-12 30%, 2027-01~2027-12 50%', to: '20%', reason: '연차별로 다르게 넣은 칸' }]);
    expect(rates(p.apply(d))['가상A']).toEqual(['평균 40%', '10%']);
  });

  it('사업기간이 없는 과제는 넣지 않고 알림', () => {
    const d = base({ projects: [project({ id: 'x', name: '과제X', periods: [] })] });
    const p = plan(d, '이름\t과제X\n가상A\t10');
    expect(p.changes).toEqual([]);
    expect(p.problems[0]!.reason).toContain('사업기간이 없는 과제');
  });
});

describe('과제가 없는 머리글 (D73)', () => {
  const none = () => base({ projects: [] });
  const head = (text: string, d = none(), opts: Partial<PasteInput> = {}) => {
    const p = plan(d, text, opts);
    return { p, missing: p.missing.map((m) => [m.name, m.cells]) };
  };

  it('과제명과 넣지 못한 칸 수. 합계 줄·빈칸은 세지 않고, 참여율이 없는 열(비고)은 과제로 보지 않음', () => {
    const { p, missing } = head('이름\t과제X\t과제Y\t비고\t합계\n가상A\t51%\t26%\t메모\t77\n가상B\t30\t-\t\t30\n합계\t81\t26\t\t107');
    expect(missing).toEqual([['과제X', 2], ['과제Y', 1]]);
    expect(p.changes).toEqual([]);
    expect(p.problems.map((x) => x.text)).toEqual(['비고', '합계']);
  });

  it('두 줄 머리글, 한 칸에 쓴 머리글도 같은 과제명. 지급구분은 다른 과제에 붙지 않음', () => {
    for (const s of ['이름\t과제X\t\t과제Q\t\n\t지급구분\t참여율\t지급구분\t참여율\n가상A\t현물\t51\t현금\t26', '이름\t과제X 지급구분\t과제X 참여율\t과제Q 지급구분\t과제Q 참여율\n가상A\t현물\t51\t현금\t26', '이름\t과제X\t지급구분\t과제Q\t지급구분\n가상A\t51\t현물\t26\t현금', '이름\t지급구분\t과제Q\t지급구분\t과제X\n가상A\t현금\t26\t현물\t51']) {
      const d = base();
      const { p, missing } = head(s, d);
      expect(missing).toEqual([['과제Q', 1]]);
      const next = p.apply(d);
      expect(next.assignments).toMatchObject([{ projectId: 'x', rate: 51, fundSource: 'inKind' }]);
      expect(p.problems).toEqual([]);
    }
  });

  it('띄어쓰기·대소문자는 무시. 비슷한 과제를 제안하고, 고르면 그 과제로 반영', () => {
    const d = base({ projects: [project({ id: 'x', name: '품질예측 AI 플랫폼', periods: YEARS }), project({ id: 'y', name: '저전력 센서', periods: YEARS })] });
    expect(head('이름\t 품질예측 ai 플랫폼 \n가상A\t10', d).missing).toEqual([]);
    const text = '이름\t품질예측 AI 플랫홈\n가상A\t10';
    const { p } = head(text, d);
    expect(p.missing).toEqual([{ name: '품질예측 AI 플랫홈', cells: 1, similar: [{ id: 'x', name: '품질예측 AI 플랫폼' }] }]);
    const picked = plan(d, text, { aliases: { [aliasKey('품질예측 AI 플랫홈')]: 'x' } });
    expect(picked.missing).toEqual([]);
    expect(picked.apply(d).assignments).toMatchObject([{ projectId: 'x', rate: 10 }]);
    // 글자 하나만 다른 짧은 이름, 이미 다른 열에 맞춘 과제는 제안하지 않음
    expect(head('이름\t과제X\t과제Z\n가상A\t10\t20', base()).p.missing).toEqual([{ name: '과제Z', cells: 1, similar: [] }]);
    expect(head('이름\t저전력 센서\t저전력 센서(2단계)\n가상A\t10\t20', d).p.missing[0]!.similar).toEqual([]);
  });
});

describe('바꾸지 않는 칸 (D72)', () => {
  // 과제Y 2025-09~2027-08 중 2025-09~2025-12만 10%
  const partial = (over: object = {}): Dataset => {
    const d = appendixData();
    return { ...d, assignments: d.assignments.filter((a) => a.personId === 'A' && a.projectId === 'x').concat(assignment({ id: 'ay', personId: 'A', projectId: 'y', start: '2025-09', end: '2025-12', rate: 10, ...over })) };
  };
  const text = '이름\t과제Y\n가상A\t10%';
  const at = (d: Dataset) => computeRateStatus(d, '2026-12-24').get('A')!.totalBp / 100;

  it('일부 기간만 10%인 칸에 10%: 기본은 그대로 + 목록, 선택을 켜면 전체 기간 10%로 바뀌고 합계에 포함', () => {
    for (const over of [{}, { autoYear: 1 }]) {
      const d = partial(over);
      expect(at(d)).toBe(64);
      const off = plan(d, text);
      expect(off.changes).toEqual([]);
      expect(off.held).toEqual([{ person: '가상A', column: '과제Y', now: '연차별 2025-09~2025-12 10%', to: '10%', reason: '전체 기간(2025-09~2027-08)이 아니라 일부 기간만 넣은 칸' }]);
      expect(off.apply(d).assignments).toEqual(d.assignments);
      const on = plan(d, text, { overwrite: true });
      expect(on.held).toEqual([]);
      expect(on.changes).toMatchObject([{ from: '연차별 2025-09~2025-12 10%', to: '10% (전체 기간 2025-09~2027-08)' }]);
      const next = on.apply(d);
      expect(next.assignments.filter((a) => a.projectId === 'y')).toEqual([{ ...assignment({ id: 'ay', personId: 'A', projectId: 'y', rate: 10 }), start: '2025-09', end: '2027-08', autoSpan: true }]);
      expect(at(next)).toBe(74);
    }
  });

  it('값이 달라도 그대로 두고, 연차별로 다른 칸은 켜면 한 줄로 합침. 과제 기간 ∩ 재직 기간이면 보통 칸', () => {
    expect(plan(partial(), '이름\t과제Y\n가상A\t30').held).toMatchObject([{ to: '30%' }]);
    const d = base({ assignments: [assignment({ id: 'p', personId: 'a', projectId: 'x', start: '2026-01', end: '2026-12', rate: 30 }), assignment({ id: 'q', personId: 'a', projectId: 'x', start: '2027-01', end: '2027-12', rate: 50 })] });
    expect(plan(d, '이름\t과제X\n가상A\t20', { overwrite: true }).apply(d).assignments).toMatchObject([{ id: 'p', ...ALL, rate: 20, autoSpan: true }]);
    const late = base({ persons: [person({ id: 'a', name: '가상A', hireDate: '2026-07-01' })], assignments: [assignment({ personId: 'a', projectId: 'x', start: '2026-07', end: '2027-12', rate: 30, autoSpan: true })] });
    expect(plan(late, '이름\t과제X\n가상A\t20')).toMatchObject({ held: [], changes: [{ from: '30%', to: '20%' }] });
  });

  it('지급구분은 기간과 관계없이 바꿈', () => {
    const d = partial();
    const p = plan(d, '이름\t지급구분\t과제Y\n가상A\t현금\t10%');
    expect(p.held).toHaveLength(1);
    expect(p.changes).toMatchObject([{ column: '과제Y 지급구분', from: '현물', to: '현금' }]);
    expect(p.apply(d).assignments.at(-1)).toMatchObject({ start: '2025-09', end: '2025-12', rate: 10, fundSource: 'cashMinistry' });
  });
});

describe('참여율 숫자 해석 (엑셀 % 서식)', () => {
  const d = base();
  const at = { col: 2 };
  const result = (text: string, mode?: 'ratio' | 'asis') => {
    const p = plan(d, `가상A\t${text}`, { at, mode });
    return { to: p.changes.map((c) => c.to), check: p.changes.map((c) => c.check !== undefined), choice: p.ratioChoice };
  };
  it('[0.51, 0.26] → 비율로 51%, 26%(기본). 그대로 읽기를 고르면 0.51%, 0.26%', () => {
    expect(result('0.51\t0.26')).toEqual({ to: ['51%', '26%'], check: [false, false], choice: true });
    expect(result('0.51\t0.26', 'asis')).toEqual({ to: ['0.51%', '0.26%'], check: [false, false], choice: true });
  });
  it('[51, 0.5] → 그대로 51%, 0.5%(확인 필요). 비율 선택은 없음', () => {
    expect(result('51\t0.5')).toEqual({ to: ['51%', '0.5%'], check: [false, true], choice: false });
    expect(result('51\t0.5', 'ratio').to).toEqual(['51%', '0.5%']);
  });
  it("['51%'] → 51%, % 기호가 붙은 값은 비율로 읽을 때도 그대로", () => {
    expect(result('51%')).toEqual({ to: ['51%'], check: [false], choice: false });
    expect(result('0.51\t0.5%').to).toEqual(['51%', '0.5%']);
  });
  it('0과 1 포함, 빈칸·미정은 빼고 판단. 0만 있으면 고를 것이 없음', () => {
    expect(looksLikeRatio(['0', '1', '', '미정', '?'])).toBe(true);
    expect(looksLikeRatio(['0', '0'])).toBe(false);
    expect(looksLikeRatio(['', '미정'])).toBe(false);
    expect(result('1\t미정').to).toEqual(['100%', '미정']);
    expect(readPastedRate('0.3333', true)).toBe(33.33);
    expect(readPastedRate('0.33333', true)).toBeUndefined();
    expect(readPastedRate('0.07', true)).toBe(7);
  });
  it('연봉 숫자는 판단에 넣지 않음', () => {
    const p = plan(d, '가상A\t48,000,000\t0.51', { at: { col: 0 } });
    expect(p.ratioChoice).toBe(true);
    expect(p.changes.map((c) => c.to)).toEqual(['51%']);
  });
});
