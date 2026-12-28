/**
 * 추가 과제 여력 화면용 순수 함수 (fix-batch-2, D44). 계산은 engine/capacity*.ts가 하고, 여기서는 입력 점검·이름표·표시만.
 */
import { DATE_HINT, readDate } from '../../domain/dateInput';
import type { CapacityScenario, FundType, Person } from '../../domain/types';
import type { ExistingImpact, NeededRaise } from '../../engine/raiseNeeded';
import { isYmOrDate, startDateOf, endDateOf, DATE_RE } from '../../domain/yearMonth';
import { CAPACITY_REASON_LABEL, scenarioProject, type CapacityReason } from '../../engine/capacity';
import { RAISE_TARGET_LABEL } from '../../engine/capacityOptions';
import { projectTags, type Tag } from '../calculator/tags';
import { fmtNum, fmtPct } from '../util';

/** 새 검토안의 1인 상한(배정 후 총 참여율, %). 관리 기준이며 규정 수치가 아님 (D81, D84에서 90 → 100). 저장한 검토안은 저장된 값 그대로 */
export const DEFAULT_PERSON_CAP = 100;

/** 새 검토안의 최소 참여율 기본값(%). 설정에서 바꿈. 실제 값은 공고마다 달라 검토안에서 정함 (D99) */
export const DEFAULT_NEW_MIN_RATE = 10;
/** 설정의 기본값으로 만든 새 검토안 */
export const newDraft = (id: string, settings: { newMinRate?: number }) => newScenario(id, settings.newMinRate);

export const CAPS_REMOVED_NOTICE = '이전 버전의 사람별 상한 값은 지원하지 않아 지웠습니다';
/** 검토안을 열 때: 지워진 사람별 상한이 있던 검토안이면 표시를 떼고 안내 (한 번만, D84) */
export function takeCapsNotice(s: CapacityScenario): { scenario: CapacityScenario; notice?: string } {
  if (!s.capsRemoved) return { scenario: s };
  const { capsRemoved: _seen, ...scenario } = s;
  return { scenario, notice: CAPS_REMOVED_NOTICE };
}

/** 새 가상 과제 (빈 입력). 월 중 계산·반올림은 비워 두면 새 과제 기본값(일할, 천 원 · 구간 행별). 배정 방식은 목표 맞추기 (D81) */
export function newScenario(id: string, minRate: number = DEFAULT_NEW_MIN_RATE): CapacityScenario {
  return {
    id,
    name: '',
    start: '',
    end: '',
    countsTowardLimit: true,
    rulePresetId: 'default',
    plan: { method: 'target' },
    margin: { personCap: DEFAULT_PERSON_CAP, limitLast: true },
    ...(minRate > 0 ? { minRate } : {}),
    savedAt: '',
  };
}

/** 연차별 목표를 바꾼 검토안: 위 합계(월별 금액 보기에서도 씀)를 함께 맞춤. undefined = 기간 전체로 (합계는 남음) */
export function withYearTargets(s: CapacityScenario, byYear: CapacityScenario['targetByYear']): CapacityScenario {
  const { targetByYear: _old, ...base } = s;
  if (!byYear) return base;
  const { targetCash: _c, targetInKind: _k, ...rest } = base;
  const kept = Object.fromEntries(Object.entries(byYear).filter(([, x]) => x.cash || x.inKind));
  const sum = (kind: 'cash' | 'inKind') => Object.values(kept).reduce((n, x) => n + (x[kind] ?? 0), 0);
  return { ...rest, ...(sum('cash') ? { targetCash: sum('cash') } : {}), ...(sum('inKind') ? { targetInKind: sum('inKind') } : {}), targetByYear: kept };
}

/** 저장할 때: 사업기간이 줄어 없어진 연차의 목표는 뺌 */
export function tidyTargets(s: CapacityScenario): CapacityScenario {
  if (!s.targetByYear) return s;
  const years = new Set(scenarioProject(s).periods.map((x) => String(x.year)));
  return withYearTargets(s, Object.fromEntries(Object.entries(s.targetByYear).filter(([y]) => years.has(y))));
}

/** 계산할 수 있는 기간인지 */
export function periodError(s: Pick<CapacityScenario, 'start' | 'end'>): string | undefined {
  if (s.start === '' || s.end === '') return '과제 기간(시작일~종료일)을 입력하세요';
  if (![s.start, s.end].every((v) => isYmOrDate(v) && readDate(v).ok)) return `과제 기간: ${DATE_HINT}`;
  if (startDateOf(s.start) > endDateOf(s.end)) return '시작일이 종료일보다 늦음';
  return undefined;
}

/** 저장 전 점검 (빈 배열이면 저장 가능) */
export function scenarioErrors(s: CapacityScenario): string[] {
  const out: string[] = [];
  if (s.name.trim() === '') out.push('가상 과제명을 입력하세요');
  const pe = periodError(s);
  if (pe) out.push(pe);
  if (s.announceDate !== undefined && !(DATE_RE.test(s.announceDate) && readDate(s.announceDate).ok)) out.push('공고일은 YYYY-MM-DD 형식');
  if (s.newHire) {
    if (s.newHire.monthlyPay <= 0) out.push('신규 채용 가정: 월급여를 입력하세요');
    if (!isYmOrDate(s.newHire.hireDate) || !readDate(s.newHire.hireDate).ok) out.push('신규 채용 가정: 입사일은 YYYY-MM 또는 YYYY-MM-DD 형식');
  }
  return out;
}

/**
 * 이름표 (단계 C 원칙): 기본값과 다른 항목만.
 * 월 중 계산·반올림은 과제와 같은 규칙(한 달이 아니면 표시)이라 새 가상 과제에는 '일할'·'천 원 · 구간 행별'이 보인다.
 */
export function scenarioTags(s: CapacityScenario, persons: readonly Person[]): Tag[] {
  const name = (id: string) => persons.find((p) => p.id === id)?.name ?? '(없는 인력)';
  const tags: Tag[] = projectTags(scenarioProject(s), persons);
  if (s.announceDate) tags.push({ label: '공고일', value: s.announceDate });
  if (s.personIds) tags.push({ label: '대상 인력', value: `${s.personIds.length}명` });
  if (s.piPersonId) tags.push({ label: '연구책임자', value: name(s.piPersonId) });
  if (s.minRate !== undefined) tags.push({ label: '최소 참여율', value: `${s.minRate}%` });
  if (s.newHire) tags.push({ label: '가정: 신규 채용', value: `${s.newHire.count}명 · 월 ${fmtNum(s.newHire.monthlyPay)}원` });
  if (s.raise) tags.push({ label: '가정: 연봉 인상', value: `${s.raise.rate}% · ${RAISE_TARGET_LABEL[s.raise.target]}` });
  return tags;
}

/** 참여율 표시 (bp → '20%', '33.33%') */
export const fmtBp = fmtPct;

/** 제외 사유 이름표 글자 (예: '[3책5공]') */
export const reasonTag = (r: CapacityReason) => `[${CAPACITY_REASON_LABEL[r]}]`;

/** 필요 인상률 문구 (D56). 화면과 엑셀이 함께 쓴다 */
export const FUND_LABEL: Record<FundType, string> = { cash: '현금', inKind: '현물' };
export const NO_RAISE_TEXT = '연봉 인상으로 메울 수 없음 (추가 가능 금액이 있는 대상이 없거나 부족액이 너무 큼)';

export function excludedText(x: NeededRaise['excluded']): string {
  return x.noSalary > 0 ? `연봉 미입력 ${x.noSalary}명` : '';
}

/** 참여율 미정 안내 (D58) */
export const DECIDED_ONLY_LABEL = '미정 없는 인원만 합계';
export const UNDECIDED_TAG = '미정 포함';
export const UNDECIDED_NOTE = '참여율 미정은 0%로 보고 계산 · 정해지면 가능액이 줄어들 수 있음';

/** 기존 과제의 연차별 증가분과 협약 인건비 초과 */
export function impactYearTexts(e: ExistingImpact): { text: string; over: boolean }[] {
  const out = e.years.map((y) => ({
    text: `${y.year}차 +${fmtNum(y.delta)}원 ${y.over ? `협약 인건비 초과(${y.over}${y.wasOver ? ', 인상 전부터' : ''})` : '협약 인건비 초과 없음'}`,
    over: y.over !== undefined,
  }));
  return e.overTotal ? [...out, { text: '전체 기간 협약 인건비 초과', over: true }] : out;
}

/** 저장 시각 YYYY-MM-DDTHH:mm */
export const savedAtOf = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

/** 목표 대비 문구: 부족 N원 / 남음 N원 / 목표와 같음 */
export function diffText(diff: number): string {
  if (diff < 0) return `부족 ${fmtNum(-diff)}원`;
  if (diff > 0) return `남음 ${fmtNum(diff)}원`;
  return '목표와 같음';
}
