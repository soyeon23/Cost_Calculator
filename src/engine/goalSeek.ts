/**
 * 목표 금액 역산 도우미 (B2, D42). 순수 함수: 결과는 제안이고, 반영은 화면의 확인창에서만.
 *
 * - 대상: 과제 × 연차 × 재원 종류(현금/현물)의 배정 중 적용 기간(적용 시작일 ~ 그 연차 끝)에 걸친 것.
 *   적용 시작일 앞 구간과 다음 연차는 바꾸지 않는다(배정을 그 날에서 나눔).
 * - 목표 금액 = 그 연차 × 재원 종류의 전체 금액(지난 구간 포함, 사용자 결정). 금액은 엔진(computeCells)으로 계산하므로
 *   월 중 계산·반올림 위치·최종 참여율 방식이 실제 계상액과 똑같이 반영된다.
 * - 참여율은 0.01%(1bp) 단위. 기준은 '목표 이하 + 잔액 최소'. 사람마다 상한 = min(참여율 여유, 최대 참여율 입력).
 * - 나누는 방식
 *   지정한 사람에게 배분: 지정 인원의 참여율을 같은 폭(%p)으로 올리고(내리고), 남는 끝자리는 조정 인원 한 사람이 맞춘다.
 *     조정 인원을 정하지 않으면 지정 인원 중 상한이 가장 큰 사람(같으면 목록 순서).
 *   기존 비율대로: 모든 대상의 참여율에 같은 배율을 곱하고, 끝자리는 조정 인원이 맞춘다.
 *   사람별 직접 지정: 입력한 참여율로 계산만 한다.
 * - 한 사람의 적용 기간 참여율은 하나로 정한다(기준 = 적용 기간 첫 구간의 참여율).
 * - 최종 참여율 방식의 그 연차 끝자리 조정은 빼고 계산한다(적용할 때 해제, clearsFinalRateAdjust).
 */
import type { Assignment, Dataset, FundType, Project } from '../domain/types';
import { DATE_RE, endDateOf, indexToYm, isYmOrDate, startDateOf, ymOf, ymToIndex } from '../domain/yearMonth';
import { resolvePreset } from '../rules';
import { computeCells } from './aggregate';
import { computeCostLines, fundTypeOf, rateToBp } from './cost';
import { withoutYearAdjust } from './fundAdjust';
import { dayAfter, splitAt } from './split';
import { computePersonMonthRates } from './validate';

export type SeekMode = 'designated' | 'proportional' | 'manual';

export interface SeekInput {
  projectId: string;
  projectYear: number;
  fundType: FundType;
  /** 적용 시작일 YYYY-MM 또는 YYYY-MM-DD */
  from: string;
  /** 그 연차 × 재원 종류의 전체 목표 금액(원) */
  target: number;
  mode: SeekMode;
  /** 지정 인원 (designated) */
  designated?: string[];
  /** 끝자리를 맞출 사람 (designated·proportional). 없으면 기본값 */
  adjustPersonId?: string;
  /** 사람별 최대 참여율(%, 실제 업무 기준 사용자 입력) */
  maxRates?: Record<string, number>;
  /** 사람별 참여율(%) (manual) */
  manualRates?: Record<string, number>;
}

export interface SeekParticipant {
  personId: string;
  name: string;
  /** 적용 기간 첫 구간의 참여율 (bp) */
  currentBp: number;
  /** 참여율 여유: 적용 기간 중 남은 참여율이 가장 적은 달의 (상한 − 다른 배정·외부 과제 합계) (bp) */
  headroomBp: number;
}

export interface SeekPerson extends SeekParticipant {
  /** 이 계산에 쓴 상한 = min(여유, 최대 참여율) */
  capBp: number;
  proposedBp: number;
  /** 그 연차 × 재원 종류 금액 (지난 구간 포함) */
  currentAmount: number;
  proposedAmount: number;
  designated: boolean;
  /** 상한에 닿음 */
  capped: boolean;
}

export type SeekResult =
  | {
      ok: true;
      people: SeekPerson[];
      adjustPersonId?: string;
      /** 조정 인원을 기본값으로 정함 */
      defaultAdjust: boolean;
      currentTotal: number;
      proposedTotal: number;
      target: number;
      /** 목표 − 제안 합계 (직접 지정은 음수일 수 있음) */
      residual: number;
      /** 반영할 배정 전체 (나눈 배정 포함) */
      assignments: Assignment[];
      /** 그 연차의 끝자리 조정(최종 참여율 방식)을 해제해야 함 */
      clearsFinalRateAdjust: boolean;
    }
  | { ok: false; reason: string };

interface Window {
  project: Project;
  start: string;
  end: string;
  /** 연차 끝 다음 날 (다음 연차를 나누는 날) */
  after: string;
}

function windowOf(data: Dataset, projectId: string, projectYear: number, from: string): Window | string {
  const project = data.projects.find((p) => p.id === projectId);
  if (!project) return '과제를 찾을 수 없음';
  const period = project.periods.find((p) => p.year === projectYear);
  if (!period) return `${projectYear}차년도가 없음`;
  if (!isYmOrDate(from)) return '적용 시작일: YYYY-MM 또는 YYYY-MM-DD';
  if (startDateOf(from) > endDateOf(period.end)) return `적용 시작일이 ${projectYear}차년도 끝(${period.end})보다 늦음`;
  const start = startDateOf(from) < startDateOf(period.start) ? period.start : from;
  const after = DATE_RE.test(period.end) ? dayAfter(period.end) : indexToYm(ymToIndex(period.end) + 1);
  return { project, start, end: period.end, after };
}

const overlaps = (a: Pick<Assignment, 'start' | 'end'>, w: Window) => startDateOf(a.start) <= endDateOf(w.end) && startDateOf(w.start) <= endDateOf(a.end);
const matches = (a: Assignment, input: Pick<SeekInput, 'projectId' | 'fundType'>) => a.projectId === input.projectId && fundTypeOf(a.fundSource) === input.fundType;

/**
 * 적용 기간에서 배정을 나눈 조각: 원래 배정마다 [바꿀 조각(inWindow)과 그대로 둘 조각].
 * 대상이 아닌 배정은 자기 자신 하나. 참여율이 바뀌지 않는 사람은 나누지 않고 원래 배정을 쓴다
 * (구간 행별 반올림에서는 나누기만 해도 금액이 달라질 수 있음).
 */
function splitForWindow(data: Dataset, input: Pick<SeekInput, 'projectId' | 'fundType'>, w: Window, newId: () => string) {
  return data.assignments.map((a) => {
    if (!matches(a, input) || !overlaps(a, w)) return { a, pieces: [{ a, inWindow: false }] };
    const pieces: { a: Assignment; inWindow: boolean }[] = [];
    let rest = a;
    const first = splitAt(rest, w.start, newId());
    if (first) {
      pieces.push({ a: first[0], inWindow: false });
      rest = first[1];
    }
    const last = splitAt(rest, w.after, newId());
    if (last) pieces.push({ a: last[0], inWindow: true }, { a: last[1], inWindow: false });
    else pieces.push({ a: rest, inWindow: true });
    return { a, pieces };
  });
}

/** 대상 인원 (목록 순서 = 사람 등록 순서) */
export function seekParticipants(data: Dataset, projectId: string, projectYear: number, fundType: FundType, from: string): SeekParticipant[] {
  const w = windowOf(data, projectId, projectYear, from);
  if (typeof w === 'string') return [];
  const input = { projectId, fundType };
  const inWin = data.assignments.filter((a) => matches(a, input) && overlaps(a, w));
  const ids = new Set(inWin.map((a) => a.id));
  const maxBp = rateToBp(resolvePreset(data.presets, w.project.rulePresetId).maxTotalRate);
  const months = computePersonMonthRates(data);
  const winStart = ymOf(w.start);
  const winEnd = ymOf(w.end);
  return data.persons
    .filter((p) => inWin.some((a) => a.personId === p.id))
    .map((p) => {
      const mine = inWin.filter((a) => a.personId === p.id).sort((x, y) => (startDateOf(x.start) < startDateOf(y.start) ? -1 : 1));
      let headroom = maxBp;
      for (const m of months) {
        if (m.personId !== p.id || m.month < winStart || m.month > winEnd) continue;
        const others = m.items.filter((it) => !(it.assignmentId && ids.has(it.assignmentId))).reduce((s, it) => s + Math.ceil(it.rateBp * it.fraction), 0);
        headroom = Math.min(headroom, maxBp - others);
      }
      return { personId: p.id, name: p.name, currentBp: rateToBp(mine[0]!.rate ?? 0), headroomBp: Math.max(0, headroom) };
    });
}

export function goalSeek(data: Dataset, input: SeekInput, newId: () => string): SeekResult {
  const w = windowOf(data, input.projectId, input.projectYear, input.from);
  if (typeof w === 'string') return { ok: false, reason: w };
  const participants = seekParticipants(data, input.projectId, input.projectYear, input.fundType, input.from);
  if (participants.length === 0) return { ok: false, reason: '적용 기간에 이 재원으로 배정된 사람이 없음' };

  const adjust = w.project.finalRateAdjust?.[input.projectYear] ?? w.project.fundAdjust?.[input.projectYear]?.[input.fundType];
  const project: Project = adjust ? withoutYearAdjust(w.project, input.projectYear, input.fundType) : w.project;
  const pieces = splitForWindow(data, input, w, newId);
  // 이 과제만 계산 (다른 과제의 배정은 이 과제 금액에 영향 없음)
  const base: Dataset = { ...data, projects: [project], assignments: [], externalParticipations: [] };

  const build = (rates: Map<string, number>): Assignment[] =>
    pieces.flatMap(({ a, pieces: ps }) => {
      const bp = rates.get(a.personId);
      if (ps.length === 1 && !ps[0]!.inWindow) return [a];
      // 이 배정의 참여율이 이미 그 값이면 나누지 않음 (미정은 0%로 보고, 0%를 제안하면 미정 그대로 둠)
      if (bp === undefined || rateToBp(a.rate ?? 0) === bp) return [a];
      return ps.map((x) => (x.inWindow ? { ...x.a, rate: bp / 100 } : x.a));
    });
  const amounts = (rates: Map<string, number> | 'original') => {
    const all = rates === 'original' ? data.assignments : build(rates);
    const d = { ...base, assignments: all.filter((a) => a.projectId === input.projectId) };
    const cells = computeCells(d, computeCostLines(d)).filter((c) => c.projectYear === input.projectYear && c.fundType === input.fundType);
    const byPerson = new Map<string, number>();
    for (const c of cells) byPerson.set(c.personId, (byPerson.get(c.personId) ?? 0) + c.amount);
    return { total: cells.reduce((s, c) => s + c.amount, 0), byPerson };
  };

  const cap = new Map(participants.map((p) => [p.personId, Math.min(p.headroomBp, input.maxRates?.[p.personId] !== undefined ? rateToBp(input.maxRates[p.personId]!) : Infinity)]));
  const current = new Map(participants.map((p) => [p.personId, p.currentBp]));
  const clamp = (id: string, bp: number) => Math.max(0, Math.min(cap.get(id)!, bp));
  const fits = (rates: Map<string, number>) => amounts(rates).total <= input.target;
  /** lo는 맞고(≤ 목표) 단조 증가일 때 lo..hi에서 맞는 가장 큰 값 */
  const largest = (lo: number, hi: number, ok: (x: number) => boolean) => {
    while (lo < hi) {
      const mid = Math.floor((lo + hi + 1) / 2);
      if (ok(mid)) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  let rates = new Map(current);
  let adjustPersonId: string | undefined;
  let defaultAdjust = false;
  const pickAdjust = (pool: string[]) => {
    if (input.adjustPersonId && pool.includes(input.adjustPersonId)) return input.adjustPersonId;
    defaultAdjust = true;
    return pool.reduce((best, id) => (cap.get(id)! > cap.get(best)! ? id : best), pool[0]!);
  };
  /** 조정 인원 한 사람을 목표 이하 최대로 */
  const fineTune = (id: string) => {
    const lo = rates.get(id)!;
    const best = largest(lo, cap.get(id)!, (bp) => fits(new Map([...rates, [id, bp]])));
    rates.set(id, best);
  };

  if (input.mode === 'manual') {
    for (const p of participants) {
      const r = input.manualRates?.[p.personId];
      if (r !== undefined) rates.set(p.personId, rateToBp(r));
    }
  } else {
    const pool = input.mode === 'designated' ? participants.map((p) => p.personId).filter((id) => input.designated?.includes(id)) : participants.map((p) => p.personId).filter((id) => current.get(id)! > 0);
    if (pool.length === 0) return { ok: false, reason: input.mode === 'designated' ? '지정한 사람이 없음' : '현재 참여율이 모두 0%라 비율대로 나눌 수 없음' };
    const at = (x: number) => {
      const m = new Map(current);
      for (const id of pool) m.set(id, clamp(id, input.mode === 'designated' ? current.get(id)! + x : Math.round((current.get(id)! * x) / 10000)));
      return m;
    };
    // 바꾸지 않는 금액 = 대상 인원이 모두 0%일 때
    const floorRates = new Map(current);
    for (const id of pool) floorRates.set(id, 0);
    const fixed = amounts(floorRates).total;
    if (fixed > input.target) return { ok: false, reason: `목표 금액이 바꾸지 않는 금액 ${fixed.toLocaleString('ko-KR')}원(지난 구간·다른 인원)보다 작음` };
    const lo = input.mode === 'designated' ? -Math.max(...pool.map((id) => current.get(id)!)) : 0;
    const hi = input.mode === 'designated' ? Math.max(...pool.map((id) => cap.get(id)! - current.get(id)!), 0) : Math.max(...pool.map((id) => Math.ceil((cap.get(id)! * 10000) / current.get(id)!)));
    rates = at(largest(lo, hi, (x) => fits(at(x))));
    adjustPersonId = pickAdjust(pool);
    fineTune(adjustPersonId);
  }

  // 지금 금액은 나누기 전 배정 그대로 (구간 행별 반올림은 나누면 금액이 달라질 수 있음)
  const now = amounts('original');
  const next = amounts(rates);
  return {
    ok: true,
    people: participants.map((p) => ({
      ...p,
      capBp: cap.get(p.personId)!,
      proposedBp: rates.get(p.personId)!,
      currentAmount: now.byPerson.get(p.personId) ?? 0,
      proposedAmount: next.byPerson.get(p.personId) ?? 0,
      designated: input.mode === 'designated' ? !!input.designated?.includes(p.personId) : input.mode === 'proportional',
      capped: rates.get(p.personId)! >= cap.get(p.personId)! && rates.get(p.personId)! > p.currentBp,
    })),
    ...(adjustPersonId ? { adjustPersonId } : {}),
    defaultAdjust,
    currentTotal: now.total,
    proposedTotal: next.total,
    target: input.target,
    residual: input.target - next.total,
    assignments: build(rates),
    clearsFinalRateAdjust: !!adjust,
  };
}
