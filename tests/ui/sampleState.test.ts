/** 예시 데이터 안내 판단 (C1) */
import { describe, expect, it } from 'vitest';
import { parseBackupJson } from '../../src/io/backup';
import { createSampleDataset } from '../../src/sample/sampleData';
import { isSampleView, isUnmodifiedSample } from '../../src/ui/sampleState';
import { dataset, person, project } from '../engine/fixtures';

describe('예시 데이터 안내', () => {
  it('예시 원본: 보는 중 · 고친 것 없음 (저장했다 불러와도, 키 순서가 달라도)', () => {
    const s = createSampleDataset();
    expect(isSampleView(s)).toBe(true);
    expect(isUnmodifiedSample(s)).toBe(true);
    const reloaded = parseBackupJson(JSON.stringify(s));
    expect(reloaded.ok && isUnmodifiedSample(reloaded.data)).toBe(true);
  });
  it('참여율 하나만 바꿔도 고친 것 있음, 안내는 그대로', () => {
    const s = createSampleDataset();
    const changed = { ...s, assignments: s.assignments.map((a, i) => (i === 0 ? { ...a, rate: a.rate! + 1 } : a)) };
    expect(isSampleView(changed)).toBe(true);
    expect(isUnmodifiedSample(changed)).toBe(false);
  });
  it('직접 과제·연구원을 추가하면 안내 없음, 빈 데이터·직접 만든 데이터도 없음', () => {
    const s = createSampleDataset();
    expect(isSampleView({ ...s, persons: [...s.persons, person({ id: 'person-1' })] })).toBe(false);
    expect(isSampleView({ ...s, projects: [...s.projects, project({ id: 'project-1' })] })).toBe(false);
    expect(isSampleView(dataset({}))).toBe(false);
    expect(isSampleView(dataset({ projects: [project({ id: 'pj' })] }))).toBe(false);
  });
});
