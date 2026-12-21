import { describe, expect, it } from 'vitest';
import { parseBackupJson, serializeBackup } from '../../src/io/backup';
import { assignment, dataset, person, project, salary } from '../engine/fixtures';

const valid = dataset({
  persons: [person({ id: 'p1', salaryByYear: { 2026: salary(36_000_000) } })],
  projects: [project({ id: 'pj' })],
  assignments: [assignment({ personId: 'p1', projectId: 'pj', rate: 33.33 })],
});
const validText = serializeBackup(valid);

describe('손상된 JSON 가져오기 — 예외 없이 오류 메시지 반환', () => {
  const broken: [string, string][] = [
    ['빈 문자열', ''],
    ['문법 오류', '{ "version": 1, '],
    ['중간에 잘린 파일', validText.slice(0, validText.length / 2)],
    ['바이너리 쓰레기', '\u0000\u0001PK\u0003\u0004'],
    ['null', 'null'],
    ['배열', '[]'],
    ['숫자', '42'],
    ['빈 객체', '{}'],
    ['알 수 없는 버전', JSON.stringify({ ...valid, version: 99 })],
    ['필드 타입 오류', JSON.stringify({ ...valid, persons: 'abc' })],
    ['참여율 범위 초과', JSON.stringify({ ...valid, assignments: [{ ...valid.assignments[0], rate: 150 }] })],
    ['연월 형식 오류', JSON.stringify({ ...valid, assignments: [{ ...valid.assignments[0], start: '2026-13' }] })],
    ['시작 > 종료', JSON.stringify({ ...valid, assignments: [{ ...valid.assignments[0], start: '2026-12', end: '2026-01' }] })],
    [
      '음수 급여',
      JSON.stringify({
        ...valid,
        persons: [
          { ...valid.persons[0], salaryHistory: [{ effectiveFrom: '2026-01', components: { ...salary(1), baseSalary: -1 } }] },
        ],
      }),
    ],
    ['존재하지 않는 인력 참조', JSON.stringify({ ...valid, persons: [] })],
    ['id 중복', JSON.stringify({ ...valid, projects: [valid.projects[0], valid.projects[0]] })],
    [
      '연차별 한도에 없는 연차',
      JSON.stringify({ ...valid, projects: [{ ...valid.projects[0], laborCostCapByYear: { 9: 1_000_000 } }] }),
    ],
    [
      '연차별 한도 키 형식 오류',
      JSON.stringify({ ...valid, projects: [{ ...valid.projects[0], laborCostCapByYear: { abc: 1_000_000 } }] }),
    ],
  ];

  it.each(broken)('%s', (_label, text) => {
    let result: ReturnType<typeof parseBackupJson> | undefined;
    expect(() => {
      result = parseBackupJson(text);
    }).not.toThrow();
    expect(result!.ok).toBe(false);
    if (!result!.ok) {
      expect(result!.errors.length).toBeGreaterThan(0);
      expect(result!.errors.every((e) => typeof e === 'string' && e.length > 0)).toBe(true);
    }
  });

  it('오류 메시지에 문제 위치가 포함된다', () => {
    const result = parseBackupJson(JSON.stringify({ ...valid, assignments: [{ ...valid.assignments[0], rate: 150 }] }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => e.includes('assignments[0].rate'))).toBe(true);
  });

  it('정상 백업은 그대로 복원된다', () => {
    const result = parseBackupJson(validText);
    expect(result).toEqual({ ok: true, data: JSON.parse(validText) });
  });
});
