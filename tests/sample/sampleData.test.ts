import { describe, expect, it } from 'vitest';
import { createSampleDataset } from '../../src/sample/sampleData';
import { computeReport } from '../../src/engine/report';
import { computeCostLines } from '../../src/engine/cost';
import { monthRange } from '../../src/domain/yearMonth';
import { parseBackupValue } from '../../src/io/backup';

const data = createSampleDataset();
const report = computeReport(data);

describe('예시 데이터 구성', () => {
  it('가상 인력 5명, 과제 3개, 스키마·참조 검증 통과', () => {
    expect(data.persons).toHaveLength(5);
    expect(data.projects).toHaveLength(3);
    expect(parseBackupValue(data).ok).toBe(true);
  });

  it('호출할 때마다 새 객체 (수정해도 원본에 영향 없음)', () => {
    const a = createSampleDataset();
    a.persons[0]!.name = '변경';
    expect(createSampleDataset().persons[0]!.name).not.toBe('변경');
  });
});

describe('예시 데이터의 의도된 상황 (computeReport)', () => {
  it('연도 경계를 넘는 배정: 2026·2027년 급여가 모두 쓰인다', () => {
    const years = new Set(computeCostLines(data).filter((l) => l.assignmentId === 'sample-a1').map((l) => l.salaryYear));
    expect(years).toEqual(new Set([2026, 2027]));
  });

  it('김가상: 겹치는 달 참여율 합계 정확히 100%, 오류 없음', () => {
    const mine = data.assignments.filter((a) => a.personId === 'sample-p1');
    for (const month of monthRange('2026-07', '2027-06')) {
      const sum = mine.filter((a) => a.start <= month && month <= a.end).reduce((s, a) => s + a.rate, 0);
      expect(sum).toBe(100);
    }
    expect(report.issues.filter((i) => i.personId === 'sample-p1')).toEqual([]);
  });

  it('오류는 이예시의 참여율 초과(110%) 3개월뿐 → 미완성', () => {
    const errors = report.issues.filter((i) => i.level === 'error');
    expect(errors.map((i) => [i.code, i.personId, i.month])).toEqual([
      ['RATE_OVER', 'sample-p2', '2027-01'],
      ['RATE_OVER', 'sample-p2', '2027-02'],
      ['RATE_OVER', 'sample-p2', '2027-03'],
    ]);
    expect(errors[0]!.message).toContain('110%');
    expect(report).toMatchObject({ isComplete: false, errorCount: 3 });
  });

  it('참여율 100% 초과 인원은 정확히 1명', () => {
    const over = new Set(report.issues.filter((i) => i.code === 'RATE_OVER').map((i) => i.personId));
    expect(over).toEqual(new Set(['sample-p2']));
  });

  it('info는 과제 B 2차년도 한도 미입력 1건', () => {
    const infos = report.issues.filter((i) => i.level === 'info');
    expect(infos).toMatchObject([{ code: 'CAP_NOT_SET', projectId: 'sample-pj-b', projectYear: 2 }]);
    expect(report.infoCount).toBe(1);
  });

  it('의도하지 않은 경고 없음 (한도 초과·현금 비율·동시수행 등)', () => {
    expect(report.issues.filter((i) => i.level === 'warning')).toEqual([]);
    expect(report.warningCount).toBe(0);
  });

  it('모든 과제·연차에 계상액이 있다', () => {
    for (const p of report.projects) {
      for (const y of p.byYear) expect(y.total.total).toBeGreaterThan(0);
    }
  });
});
