/**
 * 모든 이전 버전 백업 파일(tests/fixtures/backup-vN.json)이 한 번에 최신 버전으로 변환되는지.
 *
 * - 고정 파일들은 같은 내용(가상 인력 2명 · 과제 2개 · 배정 4건)을 각 버전의 형식으로 적은 것이다.
 * - 데이터 버전을 올릴 때: 지금 버전의 backup-vN.json은 그대로 두고(이전 버전이 됨), 새 버전 파일을 추가한다.
 *   기존 파일은 고치지 않는다. 이 테스트는 CURRENT_DATASET_VERSION 기준이라 버전이 올라도 그대로 돌아간다.
 */
import { describe, expect, it } from 'vitest';
import { CURRENT_DATASET_VERSION } from '../../src/domain/migrate';
import { computeReport } from '../../src/engine/report';
import { parseBackupJson, serializeBackup } from '../../src/io/backup';

// 파일 원문 그대로 (JSON 모듈로 읽지 않음: 실제 내려받은 파일과 같은 경로로 파싱)
const raw = import.meta.glob<string>('../fixtures/backup-v*.json', { query: '?raw', import: 'default', eager: true });
const text = new Map(Object.entries(raw).map(([path, t]) => [path.split('/').pop()!, t]));
const files = [...text.keys()]
  .map((name) => ({ name, version: Number(/^backup-v(\d+)\.json$/.exec(name)?.[1]) }))
  .filter((f) => Number.isInteger(f.version))
  .sort((a, b) => a.version - b.version);
const parse = (name: string) => {
  const r = parseBackupJson(text.get(name)!);
  if (!r.ok) throw new Error(`${name}: ${r.errors.join(' / ')}`);
  return r;
};

describe('이전 버전 백업 파일 → 최신 버전', () => {
  it('v1부터 (최신 − 1)까지 빠짐없이 고정 파일이 있음', () => {
    const have = new Set(files.map((f) => f.version));
    for (let v = 1; v < CURRENT_DATASET_VERSION; v++) expect(have.has(v), `tests/fixtures/backup-v${v}.json 없음`).toBe(true);
  });

  it.each(files.map((f) => [f.name, f.version] as const))('%s: 한 번에 최신 버전으로 변환되고 검증 통과', (name, version) => {
    const r = parse(name);
    expect(r.data.version).toBe(CURRENT_DATASET_VERSION);
    if (version < CURRENT_DATASET_VERSION) expect(r.migratedFrom).toBe(version);
    else expect(r.migratedFrom).toBeUndefined();
  });

  it('모든 버전 파일의 변환 결과가 같은 데이터, 같은 계산 결과', () => {
    const [first, ...rest] = files.map((f) => parse(f.name).data);
    expect(first).toBeDefined();
    const base = computeReport(first!);
    expect(base.total.total).toBeGreaterThan(0);
    for (const d of rest) {
      expect(d).toEqual(first);
      const r = computeReport(d);
      expect(r.total).toEqual(base.total);
      expect(r.issues).toEqual(base.issues);
    }
  });

  it('변환 결과를 다시 백업하면 최신 버전 그대로 읽힘 (왕복)', () => {
    for (const f of files) {
      const d = parse(f.name).data;
      const again = parseBackupJson(serializeBackup(d));
      expect(again).toEqual({ ok: true, data: d });
    }
  });
});
