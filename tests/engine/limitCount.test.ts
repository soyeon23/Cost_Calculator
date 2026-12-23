/**
 * 3책5공 개수·가장 엄격한 상한 (validate.ts에서 꺼낸 공용 함수, 추가 과제 여력 D44와 함께 씀). 동작은 꺼내기 전과 같다.
 */
import { describe, expect, it } from 'vitest';
import { countLimitedProjects, strictestLimits, type RateItem } from '../../src/engine/validate';

const item = (p: Partial<RateItem>): RateItem => ({ kind: 'project', id: 'x', role: 'member', rateBp: 1000, fraction: 1, counted: true, ...p }) as RateItem;

describe('countLimitedProjects', () => {
  it('산입 항목만, 같은 과제는 1개로, 외부 과제 포함', () => {
    const items = [
      item({ id: 'a', role: 'PI' }),
      item({ id: 'a', role: 'PI' }), // 같은 과제의 배정 2건 (기간 나누기)
      item({ id: 'b' }),
      item({ id: 'c', counted: false }), // 미산입 또는 0%
      item({ kind: 'external', id: 'a', role: 'PI' }), // 외부 과제는 id가 같아도 다른 과제
    ];
    expect(countLimitedProjects(items)).toEqual({ concurrent: 3, pi: 2 });
  });

  it('빈 목록은 0', () => expect(countLimitedProjects([])).toEqual({ concurrent: 0, pi: 0 }));
});

describe('strictestLimits', () => {
  it('항목마다 가장 작은 값', () => {
    const r = strictestLimits([
      { maxTotalRate: 100, maxConcurrentProjects: 5, maxPIProjects: 3 },
      { maxTotalRate: 130, maxConcurrentProjects: 4, maxPIProjects: 5 },
    ]);
    expect(r).toEqual({ maxRate: 100, maxConcurrent: 4, maxPI: 3 });
  });
});
