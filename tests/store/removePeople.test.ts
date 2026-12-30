/** 사람 삭제가 남기는 참조가 없는지 (D83). 이름은 모두 가상 */
import { describe, expect, it } from 'vitest';
import type { CapacityScenario, Dataset } from '../../src/domain/types';
import { parseBackupJson, serializeBackup } from '../../src/io/backup';
import { removalEffect, removePeople } from '../../src/store/removePeople';
import { assignment, dataset, external, person, project } from '../engine/fixtures';

const scenario = (over: Partial<CapacityScenario>): CapacityScenario => ({ id: 's', name: '신규A', start: '2027-01-01', end: '2027-12-31', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-23T09:00', ...over });
const full = (): Dataset =>
  dataset({
    persons: ['a', 'b', 'c'].map((id) => person({ id, name: `가상${id}` })),
    projects: [project({ id: 'x', costMethod: 'finalRate', finalRateAdjust: { 1: { target: 1000, personId: 'a' }, 2: { target: 2000, personId: 'b' } } }), project({ id: 'y' })],
    assignments: [assignment({ id: '1', personId: 'a', projectId: 'x' }), assignment({ id: '2', personId: 'a', projectId: 'x', start: '2026-07' }), assignment({ id: '3', personId: 'b', projectId: 'y' })],
    externalParticipations: [external({ personId: 'a' })],
    capacityScenarios: [
      scenario({ personIds: ['a', 'b'], piPersonId: 'a', fixedRates: { a: 30, b: 40 }, includeIds: ['a', 'b'], autoIds: ['a'], funds: { a: 'cash' }, tailPersons: { cash: 'a', inKind: 'b' }, raise: { rate: 5, target: 'selected', personIds: ['a'] }, assumed: [{ personId: 'a', role: 'PI', rate: 30 }] }),
      scenario({ id: 't', name: '신규B' }),
    ],
  });

describe('removePeople', () => {
  it('배정·외부 과제·검토안·끝자리 조정에서 모두 빠지고, 다른 사람과 관계없는 검토안은 그대로', () => {
    const d = full();
    const before = JSON.stringify(d);
    const next = removePeople(d, ['a']);
    expect(JSON.stringify(next)).not.toMatch(/"a"/);
    expect(next.persons.map((p) => p.id)).toEqual(['b', 'c']);
    expect(next.projects[0]!.finalRateAdjust).toEqual({ 2: { target: 2000, personId: 'b' } });
    expect(next.capacityScenarios![0]).toMatchObject({ personIds: ['b'], fixedRates: { b: 40 }, includeIds: ['b'], tailPersons: { inKind: 'b' } });
    for (const key of ['piPersonId', 'funds', 'assumed', 'autoIds']) expect(next.capacityScenarios![0]).not.toHaveProperty(key);
    expect(next.capacityScenarios![1]).toBe(d.capacityScenarios![1]);
    expect(JSON.stringify(d)).toBe(before); // 원본은 그대로
  });

  it('대상 인원이 모두 지워져도 빈 목록으로 남김 (없애면 전체 인원이 대상이 됨)', () => {
    expect(removePeople(full(), ['a', 'b']).capacityScenarios![0]!.personIds).toEqual([]);
  });

  it('지운 뒤의 데이터도 백업으로 저장하고 다시 읽을 수 있음', () => {
    const d = { ...full(), capacityScenarios: [scenario({ personIds: ['a'], piPersonId: 'a' })] };
    const r = parseBackupJson(serializeBackup(removePeople(d, ['a'])));
    expect(r.ok).toBe(true);
  });

  it('확인 창에 보일 영향: 과제 수(배정 수 아님), 외부 과제, 검토안, 끝자리 조정', () => {
    expect(removalEffect(full(), ['a'])).toEqual({ projects: [{ id: 'x', name: full().projects[0]!.name }], externals: 1, scenarios: [{ id: 's', name: '신규A', assumed: true }], adjustments: 1 });
    expect(removalEffect(full(), ['c'])).toEqual({ projects: [], externals: 0, scenarios: [], adjustments: 0 });
  });
});
