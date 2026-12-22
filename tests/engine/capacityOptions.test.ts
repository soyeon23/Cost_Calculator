/**
 * 추가 과제 여력: 가정 반영과 부족할 때 선택지 (fix-batch-2 F4, D44). 기대값은 docs/fix-batch-2.md 부록 예시.
 */
import { describe, expect, it } from 'vitest';
import { computeCapacity } from '../../src/engine/capacity';
import { applyRaise, computeCapacityOptions, delayPeriod, raiseTargets } from '../../src/engine/capacityOptions';
import { appendixData, appendixScenario } from './capacityFixture';

const targets = { targetCash: 15_000_000, targetInKind: 12_000_000 };

describe('신규 채용 (현금 부족)', () => {
  const s = appendixScenario({ ...targets, newHire: { monthlyPay: 3_500_000, hireDate: '2027-01-01', count: 1 } });
  const o = computeCapacityOptions(appendixData(), s);

  it('월급여 3,500,000 × 100% × 6개월 = 1인당 21,000,000 → 부족 6,000,000에 필요 인원 1명(올림)', () => {
    expect(o.newHire).toEqual({ monthlyPay: 3_500_000, hireDate: '2027-01-01', perPerson: 21_000_000, fundSource: 'cashNewHire', cash: true, needed: 1 });
  });

  it('부족액이 1인당 금액보다 크면 올림: 현금 목표 60,000,000 → 부족 51,000,000 → 3명', () => {
    const big = computeCapacityOptions(appendixData(), { ...s, targetCash: 60_000_000 });
    expect(big.newHire!.needed).toBe(3);
  });

  it('인정 기간 밖(공고일 6개월 전보다 앞선 입사)이면 현물: 현금 부족을 메우지 못함 (필요 인원 없음)', () => {
    const out = computeCapacityOptions(appendixData(), { ...s, newHire: { monthlyPay: 3_500_000, hireDate: '2026-01-01', count: 1 } });
    expect(out.newHire).toMatchObject({ fundSource: 'inKind', cash: false, perPerson: 21_000_000 });
    expect(out.newHire!.needed).toBeUndefined();
  });

  it('현금이 충분하면 필요 인원 없음, 입사가 늦으면 그만큼 적게 (2027-04 입사 → 3개월)', () => {
    const enough = computeCapacityOptions(appendixData(), { ...s, targetCash: 1_000_000, newHire: { monthlyPay: 3_500_000, hireDate: '2027-04', count: 1 } });
    expect(enough.newHire).toMatchObject({ perPerson: 10_500_000, hireDate: '2027-04-01' });
    expect(enough.newHire!.needed).toBeUndefined();
  });

  it('가정 반영: 신규 채용 1명을 더하면 현금 +21,000,000 (본 결과는 그대로)', () => {
    expect(o.assumed).toEqual({
      total: { cash: 30_000_000, inKind: 12_720_000, total: 42_720_000 },
      delta: { cash: 21_000_000, inKind: 0, total: 21_000_000 },
    });
    expect(computeCapacity(appendixData(), s).total.total).toBe(21_720_000);
  });
});

describe('연봉 인상 5%', () => {
  it("대상 '전체': 가상B 8,820,000 · 가상D 4,536,000 · A·C 효과 없음 → 현물 13,356,000. 가상E 인상분은 현금 쪽(9,450,000)", () => {
    const o = computeCapacityOptions(appendixData(), appendixScenario({ raise: { rate: 5, target: 'all' } }));
    expect(o.raise!.persons.map((p) => [p.name, p.after, p.noEffect, p.fundSource])).toEqual([
      ['가상A', 0, true, 'inKind'],
      ['가상B', 8_820_000, false, 'inKind'],
      ['가상C', 0, true, 'inKind'],
      ['가상D', 4_536_000, false, 'inKind'],
      ['가상E', 9_450_000, false, 'cashNewHire'],
    ]);
    expect(o.raise!.total).toEqual({ cash: 9_450_000, inKind: 13_356_000, total: 22_806_000 });
    expect(o.raise!.delta).toEqual({ cash: 450_000, inKind: 636_000, total: 1_086_000 });
  });

  it("대상 '시작일 기준 재직자'(기본): 2027-04 입사 가상E는 빠짐 → 현금 그대로 9,000,000", () => {
    const o = computeCapacityOptions(appendixData(), appendixScenario({ raise: { rate: 5, target: 'activeAtStart' } }));
    expect(o.raise!.persons.map((p) => p.personId)).toEqual(['A', 'B', 'C', 'D']);
    expect(o.raise!.total).toEqual({ cash: 9_000_000, inKind: 13_356_000, total: 22_356_000 });
    expect(o.raise!.delta.cash).toBe(0);
  });

  it("대상 '고른 사람': 고른 사람만", () => {
    const o = computeCapacityOptions(appendixData(), appendixScenario({ raise: { rate: 5, target: 'selected', personIds: ['B'] } }));
    expect(o.raise!.persons.map((p) => [p.personId, p.after])).toEqual([['B', 8_820_000]]);
    expect(o.raise!.total.inKind).toBe(12_720_000 + 420_000);
  });

  it('가상 과제 기간에 적용되는 급여 이력만, 모든 항목 × 1.05 원 미만 버림. 원본은 그대로', () => {
    const d = appendixData();
    const p = d.persons[1]!;
    p.salaryHistory = [
      { effectiveFrom: '2020-01', components: { ...p.salaryHistory[0]!.components, allowances: 1_000_001, include: { ...p.salaryHistory[0]!.components.include } } },
      { effectiveFrom: '2028-01', components: { ...p.salaryHistory[0]!.components } },
    ];
    const before = JSON.stringify(d);
    const raised = applyRaise(d, appendixScenario(), 5, raiseTargets(d, appendixScenario(), 'all'));
    expect(JSON.stringify(d)).toBe(before);
    const [r1, r2] = raised.persons[1]!.salaryHistory;
    expect([r1!.components.baseSalary, r1!.components.allowances]).toEqual([50_400_000, 1_050_001]); // 1,000,001 × 1.05 = 1,050,001.05
    expect(r2!.components.baseSalary).toBe(48_000_000); // 기간 밖 이력은 그대로
  });

  it('가정 반영에는 신규 채용과 연봉 인상이 함께 들어감', () => {
    const o = computeCapacityOptions(
      appendixData(),
      appendixScenario({ raise: { rate: 5, target: 'activeAtStart' }, newHire: { monthlyPay: 3_500_000, hireDate: '2027-01-01', count: 2 } }),
    );
    expect(o.assumed!.total).toEqual({ cash: 9_000_000 + 42_000_000, inKind: 13_356_000, total: 64_356_000 });
  });
});

describe('시작 시기 조정 (기간 길이 유지, 연차 다시 분할)', () => {
  it('기간 이동: 말일 끝은 말일로, 1년 과제는 1년 그대로', () => {
    expect(delayPeriod('2027-01-01', '2027-06-30', 1)).toEqual({ start: '2027-02-01', end: '2027-07-31' });
    expect(delayPeriod('2027-01', '2027-06', 3)).toEqual({ start: '2027-04-01', end: '2027-09-30' });
    expect(delayPeriod('2027-01-16', '2028-01-15', 6)).toEqual({ start: '2027-07-16', end: '2028-07-15' });
  });

  it('부록 예시: 1개월 늦추면 가상B 여유 20%인 달이 하나 줄고 50%인 달이 늘어남', () => {
    const o = computeCapacityOptions(appendixData(), appendixScenario());
    expect(o.delays.map((d) => [d.months, d.start, d.end])).toEqual([
      [1, '2027-02-01', '2027-07-31'],
      [3, '2027-04-01', '2027-09-30'],
      [6, '2027-07-01', '2027-12-31'],
    ]);
    // 1개월: B 20%×2 + 50%×4 = 1,600,000 + 8,000,000, D 720,000×6, E 3,000,000×4
    expect(o.delays[0]!.total).toEqual({ cash: 12_000_000, inKind: 9_600_000 + 4_320_000, total: 25_920_000 });
    // 3개월: B 50%×6 = 12,000,000, E 6개월 = 18,000,000
    expect(o.delays[1]!.total).toEqual({ cash: 18_000_000, inKind: 12_000_000 + 4_320_000, total: 34_320_000 });
  });
});

describe('전문연구사업자 · 공통', () => {
  it('신고가 꺼져 있으면 현물 계상 가능액이 현금 가능으로 바뀌는 참고 금액', () => {
    const o = computeCapacityOptions(appendixData(), appendixScenario());
    expect(o.specialist).toEqual({ cashIfRegistered: 12_720_000 });
    const reg = appendixData();
    reg.company = { ...reg.company, specialistRegistered: true };
    expect(computeCapacityOptions(reg, appendixScenario()).specialist).toBeUndefined();
  });

  it('가정이 없으면 신규 채용·연봉 인상·가정 반영 없음', () => {
    const o = computeCapacityOptions(appendixData(), appendixScenario());
    expect([o.newHire, o.raise, o.assumed]).toEqual([undefined, undefined, undefined]);
  });
});
