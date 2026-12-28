/**
 * 과제의 연구책임자 지정 (D91). 역할은 배정(Assignment.role)에만 저장하므로, 어느 화면에서 바꾸든 같은 값을 읽고 쓴다.
 * 과제당 1명: 새로 지정하면 그 과제의 다른 사람 배정은 참여연구원으로 바뀐다. 사용자 확인은 화면에서 먼저 받는다.
 * 외부 과제는 사람마다 따로 적혀 있어, 과제명과 기관이 같으면 같은 과제로 본다.
 */
import type { Assignment, Dataset, ExternalParticipation } from '../domain/types';

type Data = Pick<Dataset, 'assignments'>;

/** 그 과제의 연구책임자 (배정이 하나라도 책임이면). 엑셀로 넣은 이전 데이터는 둘 이상일 수 있음 */
export const leadIds = (d: Data, projectId: string): string[] => [...new Set(d.assignments.filter((a) => a.projectId === projectId && a.role === 'PI').map((a) => a.personId))];

/** 그 과제의 연구책임자를 ids로 맞춤 (빈 목록 = 책임자 없음). 바뀌는 것이 없으면 같은 배열 */
export function setLeads(d: Data, projectId: string, ids: readonly string[]): Assignment[] {
  const roleOf = (a: Assignment) => (ids.includes(a.personId) ? 'PI' : 'member');
  if (d.assignments.every((a) => a.projectId !== projectId || a.role === roleOf(a))) return d.assignments;
  return d.assignments.map((a) => (a.projectId === projectId && a.role !== roleOf(a) ? { ...a, role: roleOf(a) } : a));
}

const norm = (t: string) => t.replace(/\s+/g, '').toLowerCase();
type Ext = Pick<ExternalParticipation, 'title' | 'organization'>;
const sameExternal = (a: Ext, b: Ext) => norm(a.title) !== '' && norm(a.title) === norm(b.title) && norm(a.organization) === norm(b.organization);

/** 같은 외부 과제의 연구책임자로 적힌 다른 사람의 참여 */
export const otherExternalLeads = (list: readonly ExternalParticipation[], x: Ext & { personId: string }): ExternalParticipation[] =>
  list.filter((y) => y.personId !== x.personId && y.role === 'PI' && sameExternal(x, y));
