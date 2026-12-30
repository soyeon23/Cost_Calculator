/**
 * 사람 삭제 (D83). 순수 함수: 그 사람을 가리키는 값을 모두 함께 지운다.
 * - 참여 배정, 외부 참여 과제, 저장한 검토안(대상 인원·연구책임자·사람별 값·가정으로 고정한 배정), 과제의 끝자리 조정 인원.
 * - 끝자리 조정에 없는 사람이 남으면 저장한 데이터를 다시 읽을 때 참조 오류가 난다(io/backup.ts).
 */
import type { CapacityScenario, Dataset, Project } from '../domain/types';
import { filterFundAdjust, fundAdjustList } from '../engine/fundAdjust';

const without = <T>(map: Readonly<Record<string, T>>, ids: ReadonlySet<string>): Record<string, T> => Object.fromEntries(Object.entries(map).filter(([id]) => !ids.has(id)));

/** 검토안이 그 사람들을 가리키는지. assumed = 가정으로 고정한 배정에 들어 있음 */
function uses(s: CapacityScenario, ids: ReadonlySet<string>): { any: boolean; assumed: boolean } {
  const has = (list: readonly string[] | undefined) => list?.some((id) => ids.has(id)) ?? false;
  const assumed = has(s.assumed?.map((x) => x.personId));
  const any = assumed || has(s.personIds) || has(s.piPersonId ? [s.piPersonId] : []) || has(Object.keys(s.fixedRates ?? {})) || has(s.includeIds) || has(Object.keys(s.funds ?? {})) || has(Object.values(s.tailPersons ?? {})) || has(s.raise?.personIds);
  return { any, assumed };
}

function cleanScenario(s: CapacityScenario, ids: ReadonlySet<string>): CapacityScenario {
  if (!uses(s, ids).any) return s;
  const { personIds, piPersonId, fixedRates, includeIds, autoIds, funds, raise, assumed, tailPersons, ...rest } = s;
  const tail = Object.entries(tailPersons ?? {}).filter(([, id]) => !ids.has(id));
  const keep = (list: readonly string[]) => list.filter((id) => !ids.has(id));
  const rates = fixedRates && without(fixedRates, ids);
  const kinds = funds && without(funds, ids);
  const picks = assumed?.filter((x) => !ids.has(x.personId));
  return {
    ...rest,
    ...(personIds ? { personIds: keep(personIds) } : {}),
    ...(piPersonId && !ids.has(piPersonId) ? { piPersonId } : {}),
    ...(tail.length > 0 ? { tailPersons: Object.fromEntries(tail) } : {}),
    ...(rates && Object.keys(rates).length > 0 ? { fixedRates: rates } : {}),
    ...(includeIds && keep(includeIds).length > 0 ? { includeIds: keep(includeIds) } : {}),
    ...(autoIds && keep(autoIds).length > 0 ? { autoIds: keep(autoIds) } : {}), // includeIds에 든 사람뿐이라 uses는 따로 보지 않음
    ...(kinds && Object.keys(kinds).length > 0 ? { funds: kinds } : {}),
    ...(raise ? { raise: raise.personIds ? { ...raise, personIds: keep(raise.personIds) } : raise } : {}),
    ...(picks && picks.length > 0 ? { assumed: picks } : {}), // 남은 사람이 없으면 가정에서 빠짐
  };
}

/** 이 사람들이 조정 인원인 끝자리 조정 수 */
const adjustCount = (p: Project, ids: ReadonlySet<string>) => [...Object.values(p.finalRateAdjust ?? {}), ...fundAdjustList(p.fundAdjust)].filter((x) => ids.has(x.personId)).length;

function cleanProject(p: Project, ids: ReadonlySet<string>): Project {
  if (adjustCount(p, ids) === 0) return p;
  const { finalRateAdjust, fundAdjust, ...rest } = p;
  const left = Object.entries(finalRateAdjust ?? {}).filter(([, x]) => !ids.has(x.personId));
  const funds = filterFundAdjust(fundAdjust, (x) => !ids.has(x.personId));
  return { ...rest, ...(left.length > 0 ? { finalRateAdjust: Object.fromEntries(left) } : {}), ...(funds ? { fundAdjust: funds } : {}) };
}

export function removePeople(d: Dataset, personIds: Iterable<string>): Dataset {
  const ids = new Set(personIds);
  const others = (x: { personId: string }) => !ids.has(x.personId);
  return {
    ...d,
    persons: d.persons.filter((p) => !ids.has(p.id)),
    projects: d.projects.map((p) => cleanProject(p, ids)),
    assignments: d.assignments.filter(others),
    externalParticipations: d.externalParticipations.filter(others),
    ...(d.capacityScenarios ? { capacityScenarios: d.capacityScenarios.map((s) => cleanScenario(s, ids)) } : {}),
  };
}

export interface RemovalEffect {
  /** 참여율 배정이 지워지는 과제 */
  projects: { id: string; name: string }[];
  externals: number;
  /** 그 사람이 들어 있는 저장한 검토안 */
  scenarios: { id: string; name: string; assumed: boolean }[];
  /** 끝자리 조정이 풀리는 과제 × 연차 수 */
  adjustments: number;
}

/** 삭제 확인 창에 보일, 함께 지워지는 것 */
export function removalEffect(d: Dataset, personIds: Iterable<string>): RemovalEffect {
  const ids = new Set(personIds);
  const touched = new Set(d.assignments.filter((a) => ids.has(a.personId)).map((a) => a.projectId));
  return {
    projects: d.projects.filter((p) => touched.has(p.id)).map(({ id, name }) => ({ id, name })),
    externals: d.externalParticipations.filter((x) => ids.has(x.personId)).length,
    scenarios: (d.capacityScenarios ?? []).flatMap((s) => {
      const u = uses(s, ids);
      return u.any ? [{ id: s.id, name: s.name, assumed: u.assumed }] : [];
    }),
    adjustments: d.projects.reduce((n, p) => n + adjustCount(p, ids), 0),
  };
}
