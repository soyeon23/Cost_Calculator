import { describe, expect, it } from 'vitest';
import { createSampleDataset } from '../../src/sample/sampleData';
import { computeReport } from '../../src/engine/report';
import { computeCostLines, monthlyUnitPrice } from '../../src/engine/cost';
import { monthRange } from '../../src/domain/yearMonth';
import { parseBackupValue } from '../../src/io/backup';

const data = createSampleDataset();
const report = computeReport(data);
const lines = computeCostLines(data);
const byName = (name: string) => data.persons.find((p) => p.name === name)!;

describe('예시 데이터 구성', () => {
  it('가상 인력 7명(퇴사자·연봉 인상자 포함), 과제 3개, 외부 참여 과제 포함, 검증 통과', () => {
    expect(data.persons).toHaveLength(7);
    expect(data.projects).toHaveLength(3);
    expect(data.externalParticipations.length).toBeGreaterThan(0);
    const r = parseBackupValue(data);
    expect(r.ok && r.migratedFrom).toBe(undefined);
    expect(r.ok).toBe(true);
  });

  it('호출할 때마다 새 객체 (수정해도 원본에 영향 없음)', () => {
    const a = createSampleDataset();
    a.persons[0]!.name = '변경';
    expect(createSampleDataset().persons[0]!.name).not.toBe('변경');
  });
});

describe('예시 데이터의 의도된 상황 (computeReport)', () => {
  it('연도 경계를 넘는 배정: 2026·2027년 급여가 모두 쓰인다', () => {
    const from = new Set(lines.filter((l) => l.assignmentId === 'sample-a1').map((l) => l.salaryFrom));
    expect(from).toEqual(new Set(['2026-01', '2027-01']));
  });

  it('김가상: 겹치는 달 참여율 합계 정확히 100%, 오류 없음', () => {
    const id = byName('김가상').id;
    const mine = data.assignments.filter((a) => a.personId === id);
    for (const month of monthRange('2026-07', '2027-06')) {
      const sum = mine.filter((a) => a.start <= month && month <= a.end).reduce((s, a) => s + a.rate!, 0);
      expect(sum).toBe(100);
    }
    expect(report.issues.filter((i) => i.personId === id)).toEqual([]);
  });

  it('오류는 이예시의 참여율 초과(110%) 3개월뿐 → 미완성', () => {
    const errors = report.issues.filter((i) => i.level === 'error');
    const id = byName('이예시').id;
    expect(errors.map((i) => [i.code, i.personId, i.month])).toEqual([
      ['RATE_OVER', id, '2027-01'],
      ['RATE_OVER', id, '2027-02'],
      ['RATE_OVER', id, '2027-03'],
    ]);
    expect(errors[0]!.message).toContain('110%');
    expect(report).toMatchObject({ isComplete: false, errorCount: 3 });
  });

  it('전체 기간 총액 470,868,000원 (협약 인건비 입력 방식이 바뀌어도 금액은 그대로)', () => {
    expect(report.total).toEqual({ cash: 160_812_000, inKind: 310_056_000, total: 470_868_000 });
  });

  it('info는 과제 B 2차년도 협약 인건비 미입력 1건', () => {
    const infos = report.issues.filter((i) => i.level === 'info');
    expect(infos).toMatchObject([{ code: 'CAP_NOT_SET', projectId: 'sample-pj-b', projectYear: 2 }]);
    expect(report.infoCount).toBe(1);
  });

  it('의도하지 않은 경고 없음', () => {
    expect(report.issues.filter((i) => i.level === 'warning')).toEqual([]);
  });

  it('퇴사자(한퇴사): 퇴사월까지 계상, 오류 없음', () => {
    const p = byName('한퇴사');
    expect(p.resignDate).toBeDefined();
    const mine = lines.filter((l) => l.personId === p.id).map((l) => l.month);
    expect(mine.at(-1)).toBe(p.resignDate!.slice(0, 7));
    expect(report.issues.filter((i) => i.personId === p.id)).toEqual([]);
  });

  it('4월 연봉 인상자(윤인상): 2027-04부터 단가 상승', () => {
    const p = byName('윤인상');
    expect(p.salaryHistory.map((r) => r.effectiveFrom)).toContain('2027-04');
    expect(monthlyUnitPrice(p, '2027-04')!).toBeGreaterThan(monthlyUnitPrice(p, '2027-03')!);
    const mine = lines.filter((l) => l.personId === p.id);
    expect(mine.find((l) => l.month === '2027-03')!.salaryFrom).toBe('2027-01');
    expect(mine.find((l) => l.month === '2027-04')!.salaryFrom).toBe('2027-04');
  });

  it('외부 참여 과제는 참여율 합계에만 반영 (최테스트 90%, 오류 없음)', () => {
    const p = byName('최테스트');
    const ext = data.externalParticipations.filter((x) => x.personId === p.id);
    expect(ext.length).toBeGreaterThan(0);
    expect(report.issues.filter((i) => i.personId === p.id)).toEqual([]);
  });

  it('모든 과제·연차에 계상액이 있다', () => {
    for (const p of report.projects) {
      for (const y of p.byYear) expect(y.total.total).toBeGreaterThan(0);
    }
  });
});

describe('예시 데이터: 회사명·사업명 (별지 제3호서식 머리 표)', () => {
  it('가상 이름, 총액 470,868,000원 그대로', () => {
    const d = createSampleDataset();
    expect(d.company.name).toBe('예시 주식회사');
    expect(d.projects.map((p) => p.businessName)).toEqual(['예시 AI 기술개발 사업', '예시 센서 기술개발 사업', '예시 데이터 바우처 사업']);
    expect(computeReport(d).total).toEqual({ cash: 160_812_000, inKind: 310_056_000, total: 470_868_000 });
  });
});
