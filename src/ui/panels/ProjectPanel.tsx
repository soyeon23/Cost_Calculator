/** 과제 패널: 과제 정보 · 연차 기간 · 연차별 협약 인건비 · 유형 · 3책5공 · 프리셋 */
import { Fragment, useState } from 'react';
import type { CostMethod, PartialMonthMode, Person, Project, ProjectPeriod, ProjectStage, ProjectType, RoundingPosition } from '../../domain/types';
import { NEW_HIRE_NOTICE, newHireWindow } from '../../engine/suggest';
import { projectSchema } from '../../domain/schema';
import { endDateOf, isYmOrDate, startDateOf } from '../../domain/yearMonth';
import { resolvePreset } from '../../rules';
import { projectTags, type Tag } from '../calculator/tags';
import { filterFundAdjust, fundAdjustList, type FundAdjust } from '../../engine/fundAdjust';
import { fundTypeOf } from '../../engine/cost';
import { readDate } from '../../domain/dateInput';
import { nextPeriod, planResplit, resplitMessage, samePeriod, samePeriods, splitAgreement } from '../../engine/periods';
import { yearRatesLost } from '../../engine/yearRates';
import { leadIds, setLeads } from '../../engine/lead';
import { pairRate } from '../../engine/pairRate';
import { confirmLead } from '../confirmLead';
import { pairText, projectName } from '../sheet/model';
import { AgreementSection } from './AgreementSection';
import { compareLaborCost } from '../../engine/laborCost';
import { agreedDetail, agreedText, allowanceRateOf, projectYears } from '../cards/projectTable';
import { Secret } from '../components/Secret';
import { TagList } from '../components/Tag';
import { appStore, useApp, useSettlement } from '../../store';
import { DateTextInput, ErrorList, Field, OptionalMoneyInput, PercentInput, unreadableDates, YmInput } from '../components/inputs';
import { createProject, isDefaultAssignment, normalizeDateInput, projectSpan } from '../calculator/model';
import { navStore, scrollToElement } from '../nav';
import { btn, cx, fmtNum, getReport, inputCls, newId, todayDate } from '../util';
import { zodMessages } from '../zodMessages';
import { Section, SidePanel } from './SidePanel';

export const NEW_PROJECT = '__new__';

const FIELD_LABELS: Record<string, string> = {
  code: '과제번호',
  name: '과제명',
  agency: '전문기관',
  ministry: '중앙행정기관',
  periods: '연차',
  start: '시작월',
  end: '종료월',
  rulePresetId: '적용 프리셋',
  laborCostCapByYear: '협약 인건비 기존 합계',
  laborCostAgreedByYear: '협약 인건비',
  cash: '현금',
  inKind: '현물',
  laborCostCap: '전체 기간 협약 인건비',
  cashRatioMin: '현금 최소 비율',
  minRate: '최소 참여율',
  projectType: '과제 유형',
  announceDate: '공고일',
  newHireFrom: '신규채용 인정 시작',
};

const dateOrUndef = (v: string | undefined, kind: 'start' | 'end') => (v && v.trim() ? normalizeDateInput(v, kind) : undefined);

export const PROJECT_TYPE_LABEL: Record<ProjectType, string> = { rnd: 'R&D', voucher: '바우처', other: '기타' };

interface PeriodRow extends ProjectPeriod {
  /** 협약 인건비 (원, 둘 다 선택) */
  cash?: number | undefined;
  inKind?: number | undefined;
  /** 기존 합계 (v7 이전 한도). 새로 넣을 수는 없고 지우기만 */
  cap?: number | undefined;
  /** 연차를 다시 나눠 기간이 바뀜: 협약 인건비 확인 필요 (D40) */
  review?: boolean;
}

const hasCost = (r: PeriodRow) => r.cash !== undefined || r.inKind !== undefined || r.cap !== undefined;
const costOf = (r: PeriodRow) => ({ ...(r.cash !== undefined ? { cash: r.cash } : {}), ...(r.inKind !== undefined ? { inKind: r.inKind } : {}) });
/** 확인창에 보일 협약 인건비 글자: '현금 N원 · 현물 N원 · 기존 합계 N원' */
const costText = (r: PeriodRow) =>
  ([['현금', r.cash], ['현물', r.inKind], ['기존 합계', r.cap]] as const).flatMap(([k, v]) => (v !== undefined ? [`${k} ${fmtNum(v)}원`] : [])).join(' · ');

const ADD_YEAR_NOTE = {
  full: '협약 기간이 모두 나뉘었어요',
  agreement: '협약 기간을 먼저 넣으세요',
  last: '마지막 연차의 종료월을 먼저 확인하세요',
} as const;

/** 스키마 외 연차 구성 검사: 연차 1부터 연속, 기간이 앞 연차 뒤에 오도록 */
function periodErrors(rows: PeriodRow[]): string[] {
  const errs: string[] = [];
  if (rows.length === 0) errs.push('협약 기간: 입력 필요 (넣으면 연차를 1월~12월 단위로 나눔)');
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    if (prev && isYmOrDate(r.start) && isYmOrDate(prev.end) && startDateOf(r.start) <= endDateOf(prev.end)) {
      errs.push(`${r.year}차년도: 시작월이 ${prev.year}차년도 종료월(${prev.end})보다 뒤여야 함`);
    }
  });
  return errs;
}

/** 참여 인원과 '연구책임자' 체크 (과제당 1명, D91) */
function ProjectPeople({ projectId, leads, onLeads }: { projectId: string; leads: string[]; onLeads: (ids: string[]) => void }) {
  const d = useApp((s) => s.dataset);
  const people = d.persons.filter((x) => d.assignments.some((a) => a.projectId === projectId && a.personId === x.id));
  if (people.length === 0) return null;
  const pick = (x: Person, on: boolean) => {
    const others = leads.filter((id) => id !== x.id);
    if (!on) return onLeads(others);
    const project = d.projects.find((p) => p.id === projectId)!;
    if (confirmLead(projectName(project), others.map((id) => d.persons.find((y) => y.id === id)?.name ?? ''), x.name)) onLeads([x.id]);
  };
  return (
    <>
      <div className="max-h-64 overflow-auto rounded-lg border border-sage-200 bg-white">
        <table className="w-full text-sm" aria-label="참여 인원">
          <thead className="sticky top-0 bg-sage-50 text-left text-[13px] text-slate-600">
            <tr>
              <th className="px-2 py-1 font-normal">이름</th>
              <th className="px-2 py-1 text-right font-normal">참여율</th>
              <th className="px-2 py-1 font-normal">연구책임자</th>
            </tr>
          </thead>
          <tbody>
            {people.map((x) => (
              <tr key={x.id} className="border-t border-sage-100">
                <td className="px-2 py-1">
                  {x.name} <span className="text-[13px] text-slate-500">{x.position}</span>
                </td>
                <td className="px-2 py-1 text-right tabular-nums">{pairText(pairRate(d, { personId: x.id, projectId }))}</td>
                <td className="px-2 py-1">
                  <input type="checkbox" aria-label={`${x.name} 연구책임자`} checked={leads.includes(x.id)} onChange={(e) => pick(x, e.target.checked)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={cx('text-[13px]', leads.length > 1 ? 'text-orange-700' : 'text-slate-500')}>
        {leads.length > 1 ? `연구책임자가 ${leads.length}명 · 과제당 1명만 남기세요` : '연구책임자는 과제당 1명 · [저장]하면 3책5공에 반영'}
      </p>
    </>
  );
}

export function ProjectPanel({ projectId }: { projectId: string }) {
  const projects = useApp((s) => s.dataset.projects);
  const presets = useApp((s) => s.dataset.presets);
  const close = () => navStore.getState().openPanel(undefined);
  const existing = projects.find((p) => p.id === projectId);
  if (!existing && projectId !== NEW_PROJECT) return null;
  const initial = existing ?? createProject(newId('project'), presets[0]?.id ?? 'default');
  return <ProjectForm key={projectId} initial={initial} isNew={!existing} onClose={close} />;
}

function ProjectForm(props: { initial: Project; isNew: boolean; onClose: () => void }) {
  /** 끄면 금액 항목(협약 인건비·협약 기준·월 중 계산·반올림 등)을 보이지 않음. 저장된 값은 그대로 둠 (D70) */
  const settlement = useSettlement();
  const presets = useApp((s) => s.dataset.presets);
  const assignments = useApp((s) => s.dataset.assignments);
  const allPersons = useApp((s) => s.dataset.persons);
  const preset = resolvePreset(presets, props.initial.rulePresetId);
  const upsertProject = useApp((s) => s.upsertProject);
  const upsertAssignment = useApp((s) => s.upsertAssignment);
  const deleteProject = useApp((s) => s.deleteProject);
  const setAssignments = useApp((s) => s.setAssignments);
  /** 여기서 바꾼 연구책임자. [저장]할 때 반영 (D91) */
  const [leadDraft, setLeadDraft] = useState<string[]>();
  const leads = leadDraft ?? leadIds({ assignments }, props.initial.id);

  const [p, setP] = useState<Project>(props.initial);
  const [rows, setRows] = useState<PeriodRow[]>(() =>
    [...props.initial.periods].sort((a, b) => a.year - b.year).map((x) => ({
      ...x,
      cash: props.initial.laborCostAgreedByYear?.[x.year]?.cash,
      inKind: props.initial.laborCostAgreedByYear?.[x.year]?.inKind,
      cap: props.initial.laborCostCapByYear?.[x.year],
      review: props.initial.laborCostReviewYears?.includes(x.year) ?? false,
    })),
  );
  const span0 = projectSpan(props.initial);
  const [agree, setAgree] = useState({ start: span0?.start ?? '', end: span0?.end ?? '' });
  /** 처음 연 상태 (저장하지 않은 변경이 있는지 비교) */
  const [opened] = useState(() => JSON.stringify([p, rows, agree]));
  const [applied, setApplied] = useState(agree); // 연차를 나눈 협약 기간 (그대로 칸을 벗어나면 다시 나누지 않음)
  const [addNote, setAddNote] = useState<string>();
  const readable = (v: string) => {
    const r = readDate(v);
    return r.ok ? r.value : v;
  };
  const agreement = { start: readable(agree.start), end: readable(agree.end) };
  const auto = splitAgreement(agreement.start, agreement.end);
  /** 협약 기간 두 칸을 모두 벗어났거나 Enter: 기간이 바뀌었으면 연차를 나눔 */
  const commitAgreement = () => {
    if (!auto || (agreement.start === applied.start && agreement.end === applied.end)) return;
    const wasAuto = samePeriods(rows, splitAgreement(applied.start, applied.end) ?? []);
    setApplied(agreement);
    resplit(auto, rows.length > 0 && !wasAuto);
  };
  /** 연차를 다시 나눔. 손으로 고친 연차가 있거나(ask), 값이 남고 지워지거나, 협약 기준이 있으면 확인창 */
  const resplit = (after: ProjectPeriod[], ask: boolean) => {
    const plan = planResplit({
      before: rows,
      after,
      costByYear: Object.fromEntries(rows.filter(hasCost).map((r) => [r.year, costText(r)])),
      ...(p.finalRateAdjust ? { finalRateAdjust: p.finalRateAdjust } : {}),
      ...(p.fundAdjust ? { fundAdjust: p.fundAdjust } : {}),
      ...(p.stages ? { stages: p.stages } : {}),
    });
    if (plan.changes.length === 0) return;
    const hasAgreements = (appStore.getState().dataset.projects.find((x) => x.id === p.id)?.agreements?.length ?? 0) > 0;
    if ((ask || plan.reviewYears.length > 0 || plan.removed.length > 0 || hasAgreements) && !window.confirm(resplitMessage(plan, hasAgreements))) return;
    setAddNote(undefined);
    setRows(
      after.map((x) => {
        const old = rows.find((r) => r.year === x.year);
        return { ...x, cash: old?.cash, inKind: old?.inKind, cap: old?.cap, review: (old?.review ?? false) || plan.reviewYears.includes(x.year) };
      }),
    );
    if (plan.removed.length > 0) set({ finalRateAdjust: plan.finalRateAdjust, fundAdjust: plan.fundAdjust, stages: plan.stages });
  };
  const [cashRatioText, setCashRatioText] = useState(props.initial.cashRatioMin === undefined ? '' : String(props.initial.cashRatioMin));
  const [errors, setErrors] = useState<string[]>([]);
  const set = (patch: Partial<Project>) => setP({ ...p, ...patch });
  const setMinRate = (v: number | undefined) => {
    const { minRate: _old, ...rest } = p;
    setP(v === undefined ? rest : { ...rest, minRate: v });
  };
  const setRow = (i: number, patch: Partial<PeriodRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const addRow = () => {
    const next = nextPeriod(rows, agreement);
    if (typeof next === 'string') return setAddNote(ADD_YEAR_NOTE[next]);
    setAddNote(undefined);
    setRows([...rows, next]);
  };

  const save = () => {
    const errs: string[] = [];
    if (p.name.trim() === '') errs.push('과제명: 입력 필요');
    errs.push(
      ...unreadableDates([
        ['협약 시작', agree.start],
        ['협약 종료', agree.end],
        ...rows.flatMap((r) => [[`${r.year}차년도 시작월`, r.start], [`${r.year}차년도 종료월`, r.end]] as const),
        ['공고일', p.announceDate],
        ['신규채용 인정 시작', p.newHireFrom],
      ]),
    );
    if (errs.length > 0) return setErrors(errs); // 읽을 수 없는 날짜는 아래 점검(기간 비교)에 넣지 않음
    errs.push(...periodErrors(rows));
    let cashRatioMin: number | undefined;
    if (cashRatioText.trim() !== '') {
      cashRatioMin = Number(cashRatioText);
      if (!Number.isFinite(cashRatioMin)) errs.push('현금 최소 비율: 숫자여야 함');
    }
    const caps: Record<number, number> = {};
    for (const r of rows) if (r.cap !== undefined) caps[r.year] = r.cap;
    const agreed: NonNullable<Project['laborCostAgreedByYear']> = {};
    for (const r of rows) if (r.cash !== undefined || r.inKind !== undefined) agreed[r.year] = costOf(r);
    const reviewYears = rows.filter((r) => r.review && hasCost(r)).map((r) => r.year);
    const candidate: Project = {
      id: p.id,
      code: p.code.trim(),
      name: p.name.trim(),
      agency: p.agency.trim(),
      ...(p.ministry?.trim() ? { ministry: p.ministry.trim() } : {}),
      periods: rows.map(({ year, start, end }) => ({ year, start, end })),
      rulePresetId: p.rulePresetId,
      projectType: p.projectType,
      countsTowardLimit: p.countsTowardLimit,
      ...(p.minRate ? { minRate: p.minRate } : {}),
      ...(p.partialMonth ? { partialMonth: p.partialMonth } : {}),
      ...(p.roundingOverride ? { roundingOverride: p.roundingOverride } : {}),
      ...(p.costMethod === 'finalRate' ? { costMethod: 'finalRate' as const } : {}),
      ...(p.costMethod === 'finalRate' && p.finalRateAdjust && Object.keys(p.finalRateAdjust).length > 0 ? { finalRateAdjust: p.finalRateAdjust } : {}),
      ...(p.costMethod === 'finalRate' && p.fundAdjust ? { fundAdjust: p.fundAdjust } : {}),
      ...(Object.keys(caps).length > 0 ? { laborCostCapByYear: caps } : {}),
      ...(Object.keys(agreed).length > 0 ? { laborCostAgreedByYear: agreed } : {}),
      ...(reviewYears.length > 0 ? { laborCostReviewYears: reviewYears } : {}),
      ...(p.laborCostCap !== undefined ? { laborCostCap: p.laborCostCap } : {}),
      ...(cashRatioMin !== undefined && Number.isFinite(cashRatioMin) ? { cashRatioMin } : {}),
      ...optionalDates(p),
      ...(p.businessName?.trim() ? { businessName: p.businessName.trim() } : {}),
      ...(p.stages && p.stages.length > 0 ? { stages: p.stages.map((s) => ({ ...s, name: s.name.trim() })) } : {}),
      // 협약 기준은 패널이 열린 뒤 저장됐을 수 있으므로 저장소의 최신 값을 그대로 둔다 (D41)
      ...(() => {
        const ag = appStore.getState().dataset.projects.find((x) => x.id === p.id)?.agreements;
        return ag && ag.length > 0 ? { agreements: ag } : {};
      })(),
    };
    for (const s of p.stages ?? []) {
      for (let y = s.fromYear; y <= s.toYear; y++) {
        if (!rows.some((r) => r.year === y)) errs.push(`단계 '${s.name.trim() || '이름 없음'}': ${y}차년도가 없음`);
      }
    }
    const result = projectSchema.safeParse(candidate);
    if (!result.success) errs.push(...zodMessages(result.error, FIELD_LABELS));
    if (errs.length > 0) return setErrors([...new Set(errs)]);
    const saved = result.data!;
    const lost = yearRatesLost({ assignments }, saved.id, saved.periods.map((x) => x.year));
    if (lost.length > 0 && !window.confirm(`없어지는 연차에 넣은 참여율도 지워집니다.\n${lost.map((x) => `- ${x}`).join('\n')}\n\n저장할까요?`)) return;
    upsertProject(saved);
    // 기본값 배정(과제 전체 기간)은 바뀐 과제 기간을 따라간다
    const span = projectSpan(saved);
    if (!props.isNew && span) {
      for (const a of assignments) {
        // 연차 칸에서 만든 배정(autoYear)은 저장할 때 연차마다 다시 맞춘다 (D53)
        if (a.projectId === saved.id && a.autoYear === undefined && isDefaultAssignment(a, props.initial) && (a.start !== span.start || a.end !== span.end)) {
          upsertAssignment({ ...a, start: span.start, end: span.end });
        }
      }
    }
    if (leadDraft) setAssignments((d) => setLeads(d, saved.id, leadDraft));
    // 새 과제는 패널을 닫지 않고 참여 인원으로 이어 감 (D54)
    if (props.isNew) {
      navStore.getState().openPanel({ kind: 'project', id: saved.id });
      scrollToElement('project-people');
    } else props.onClose();
  };

  const people = new Set(assignments.filter((a) => a.projectId === p.id).map((a) => a.personId)).size;
  /** 참여율 현황 표를 이 과제로 걸러 엶 (끝난 과제여도 열이 보임) */
  const openSheet = () => {
    if ((leadDraft || JSON.stringify([p, rows, agree]) !== opened) && !window.confirm('저장하지 않은 과제 변경이 있습니다.\n저장하지 않고 이동할까요?')) return;
    navStore.getState().setSheet({ projectId: p.id });
    navStore.getState().setTab('sheet');
    props.onClose();
  };

  const advanced = advancedTags(p, allPersons, cashRatioText, settlement);

  const remove = () => {
    const n = assignments.filter((a) => a.projectId === p.id).length;
    const extra = n > 0 ? `\n이 과제의 참여 배정 ${n}건도 함께 삭제됩니다.` : '';
    if (window.confirm(`'${props.initial.name || props.initial.code || '이름 없음'}' 과제를 삭제할까요?${extra}`)) {
      deleteProject(p.id);
      props.onClose();
    }
  };

  return (
    <SidePanel
      wide
      title={props.isNew ? '과제 추가' : props.initial.name || '과제'}
      onClose={props.onClose}
      footer={
        <div className="space-y-2">
          <ErrorList errors={errors} />
          <div className="flex gap-2">
            <button className={cx(btn.base, btn.primary)} onClick={save}>
              {props.isNew ? '추가' : '저장'}
            </button>
            <button className={cx(btn.base, btn.secondary)} onClick={props.onClose}>
              취소
            </button>
            {!props.isNew && (
              <button className={cx(btn.base, btn.danger, 'ml-auto')} onClick={remove}>
                과제 삭제
              </button>
            )}
          </div>
        </div>
      }
    >
      {settlement && projectTags(p, allPersons).length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-slate-500" data-testid="project-tags">
          기본값과 다른 계산 방식 <TagList tags={projectTags(p, allPersons)} />
        </div>
      )}
      <Section title="과제 정보 (필수)">
        <div className="grid grid-cols-2 gap-2">
          <Field label="과제명" className="col-span-2">
            <input className={inputCls} value={p.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="과제번호">
            <input className={inputCls} value={p.code} onChange={(e) => set({ code: e.target.value })} />
          </Field>
          <Field label="최소 참여율 (공고 기준, 선택)" hint="비우면 검사 안 함 · 넣으면 더 낮은 배정을 참여율 현황에 표시">
            <span className="flex items-center gap-1 text-sm">
              <PercentInput ariaLabel="최소 참여율 (공고 기준)" placeholder="없음" value={p.minRate} onChange={(v) => setMinRate(v)} /> %
            </span>
          </Field>
          <Field label="협약 기간" className="col-span-2" hint="넣으면 1월~12월 단위로 연차를 나눠요(아래에서 고칠 수 있음)">
            <span
              className="flex items-start gap-1.5"
              onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && commitAgreement()}
              onKeyDown={(e) => e.key === 'Enter' && commitAgreement()}
            >
              <YmInput allowDate ariaLabel="협약 시작" value={agree.start} onChange={(v) => setAgree({ ...agree, start: v })} />
              <span className="text-slate-500">~</span>
              <YmInput allowDate ariaLabel="협약 종료" value={agree.end} onChange={(v) => setAgree({ ...agree, end: v })} />
            </span>
          </Field>
        </div>
      </Section>

      <Section
        title={settlement ? '연차 기간 · 협약 인건비' : '연차 기간'}
        action={
          <div className="flex flex-wrap items-center justify-end gap-1">
            {addNote && (
              <span role="status" className="text-[13px] text-slate-600">
                {addNote}
              </span>
            )}
            <button type="button" className={cx(btn.base, btn.secondary, 'py-0.5 text-xs')} onClick={addRow}>
              + 연차
            </button>
            <button type="button" className={cx(btn.base, btn.secondary, 'py-0.5 text-xs')} disabled={rows.length <= 1} onClick={() => (setAddNote(undefined), setRows(rows.slice(0, -1)))}>
              마지막 연차 삭제
            </button>
          </div>
        }
      >
        {rows.length === 0 && <p className="text-[13px] text-slate-500">협약 기간을 넣으면 연차가 만들어져요</p>}
        {rows.length > 0 && auto && !samePeriods(rows, auto) && (
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-slate-600" data-testid="periods-differ">
            {samePeriod({ start: rows[0]!.start, end: rows.at(-1)!.end }, agreement) ? '연차가 1월~12월 단위와 다름' : <span className="text-orange-800">연차가 협약 기간과 다름</span>}
            <button type="button" className={btn.link} onClick={() => resplit(auto, true)}>
              1월~12월로 다시 나누기
            </button>
          </p>
        )}
        <table className={cx('w-full text-sm', rows.length === 0 && 'hidden')} data-testid="year-rows">
          <thead className="text-left text-xs text-slate-500">
            {settlement && (
              <tr>
                <th colSpan={3} />
                <th colSpan={3} className="pb-0.5 font-normal">
                  협약 인건비 (원, 선택)
                </th>
              </tr>
            )}
            <tr>
              <th className="pr-1 font-normal whitespace-nowrap">연차</th>
              <th className="pr-1 font-normal">시작월</th>
              <th className="pr-1 font-normal">종료월</th>
              {settlement && (
                <>
                  <th className="pr-1 font-normal">현금</th>
                  <th className="pr-1 font-normal">현물</th>
                  <th className="text-right font-normal">합계</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const c = compareLaborCost({ laborCostCapByYear: r.cap !== undefined ? { [r.year]: r.cap } : {}, laborCostAgreedByYear: { [r.year]: costOf(r) } }, r.year, { cash: 0, inKind: 0 });
              const legacyDiffers = c.replaced && r.cap !== undefined && r.cap !== c.total;
              return (
                <Fragment key={r.year}>
                  <tr className="align-top">
                    <td className="py-1.5 pr-1 whitespace-nowrap">{r.year}차</td>
                    <td className="py-0.5 pr-1">
                      <YmInput allowDate className="w-24" ariaLabel={`${r.year}차년도 시작월`} value={r.start} onChange={(v) => setRow(i, { start: v })} />
                    </td>
                    <td className="py-0.5 pr-1">
                      <YmInput allowDate className="w-24" ariaLabel={`${r.year}차년도 종료월`} value={r.end} onChange={(v) => setRow(i, { end: v })} />
                    </td>
                    {settlement && (
                      <>
                        <td className="py-0.5 pr-1">
                          <OptionalMoneyInput className="w-28" ariaLabel={`${r.year}차년도 협약 인건비 현금`} value={r.cash} onChange={(v) => setRow(i, { cash: v, review: false })} />
                        </td>
                        <td className="py-0.5 pr-1">
                          <OptionalMoneyInput className="w-28" ariaLabel={`${r.year}차년도 협약 인건비 현물`} value={r.inKind} onChange={(v) => setRow(i, { inKind: v, review: false })} />
                        </td>
                        <td className="py-1.5 text-right whitespace-nowrap tabular-nums" data-testid={`agreed-total-${r.year}`}>
                          {c.total !== undefined ? fmtNum(c.total) : '-'}
                        </td>
                      </>
                    )}
                  </tr>
                  {settlement && ((r.cap !== undefined && (!c.replaced || legacyDiffers)) || (r.review && hasCost(r))) && (
                    <tr>
                      <td colSpan={6} className="pb-1 text-right text-xs text-slate-600">
                        {r.cap !== undefined && (!c.replaced || legacyDiffers) && (
                          <span className="block" data-testid={`legacy-total-${r.year}`}>
                            {legacyDiffers ? `기존 합계 ${fmtNum(r.cap)}과 다름 (새 합계로 비교)` : '기존 합계 (현금 + 현물과 비교). 현금·현물을 모두 넣으면 새 합계로 바뀜'}{' '}
                            <button type="button" className="text-brand-600 hover:underline" aria-label={`${r.year}차년도 기존 합계 지우기`} onClick={() => setRow(i, { cap: undefined, review: false })}>
                              지우기
                            </button>
                          </span>
                        )}
                        {r.review && hasCost(r) && (
                          <span className="block text-orange-800" data-testid={`cost-review-${r.year}`}>
                            기간이 바뀐 연차 — 협약 인건비 확인 필요{' '}
                            <button type="button" className="text-brand-600 hover:underline" aria-label={`${r.year}차년도 협약 인건비 확인`} onClick={() => setRow(i, { review: false })}>
                              확인
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {settlement && <p className="text-[13px] text-slate-600">사업계획서(협약서) 사업비 표의 해당 연차 인건비 금액</p>}
        <ul className="list-disc pl-4 text-xs text-slate-500">
          {settlement && <li>넣은 재원만 계상액과 비교해 넘으면 경고 · 비운 연차는 '협약 인건비 미입력'(참고)으로 표시</li>}
          <li>기간을 바꾸면 기본값 배정(과제 전체 기간)도 새 기간을 따라감 · 기간을 직접 정한 배정은 그대로</li>
        </ul>
      </Section>

      {props.isNew ? (
        <p className="text-[13px] text-slate-600">과제를 추가하면 '참여율 현황' 표에 이 과제 열이 생김</p>
      ) : (
        <div id="project-people" className="scroll-mt-2">
          <Section title="참여 인원">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600">
              <span data-testid="project-people-count">{people === 0 ? '참여 인원 없음' : `참여 인원 ${people}명`}</span>
              <button type="button" className={cx(btn.base, btn.secondary)} onClick={openSheet}>
                참여율 현황에서 이 과제 보기
              </button>
            </div>
            <ProjectPeople projectId={p.id} leads={leads} onLeads={setLeadDraft} />
            {!samePeriods(rows, props.initial.periods) && <p className="text-[13px] text-orange-800">연차 기간을 저장하면 참여율 칸과 자동 참여 기간도 바뀜</p>}
          </Section>
        </div>
      )}

      {/* 접힌 '추가 설정'이 아니라 참여 인원 바로 아래에 (D97) */}
      {p.costMethod === 'finalRate' && p.fundAdjust && (
        <Section title="끝자리 조정 인원 (현금·현물별)">
          <FundAdjustField
            value={p.fundAdjust}
            people={(kind) => allPersons.filter((x) => assignments.some((a) => a.projectId === p.id && a.personId === x.id && fundTypeOf(a.fundSource) === kind))}
            onChange={(fundAdjust) => setP({ ...p, fundAdjust })}
          />
        </Section>
      )}

      {settlement && !props.isNew && (
        <Section title="연차별 계상액 · 연구수당 한도">
          <YearAmounts project={props.initial} />
        </Section>
      )}

      {settlement && !props.isNew && (
        <Section title="협약 기준">
          <AgreementSection project={props.initial} />
        </Section>
      )}

      <details className="group rounded-xl border border-sage-200 bg-sage-50/40 p-3" data-testid="project-advanced">
        <summary className="cursor-pointer text-sm font-semibold text-brand-800">
          추가 설정
          <span className="ml-2 text-[13px] font-normal text-slate-500">
            {advanced.length === 0 ? '모두 기본값' : `기본값과 다른 항목 ${advanced.length}개`}
          </span>
          <span className="mt-1 block font-normal">
            <TagList tags={advanced} />
          </span>
        </summary>
        <div className="mt-3 space-y-5">
          <Section title="과제 속성">
            <div className="grid grid-cols-2 gap-2">
              <Field label="중앙행정기관 (선택)" hint="예: 산업통상자원부">
                <input aria-label="중앙행정기관" className={inputCls} value={p.ministry ?? ''} onChange={(e) => set({ ministry: e.target.value })} />
              </Field>
              <Field label="전문기관 (선택)" {...(settlement ? { hint: '별지 제3호서식의 수신' } : {})}>
                <input aria-label="전문기관" className={inputCls} value={p.agency} onChange={(e) => set({ agency: e.target.value })} />
              </Field>
              {settlement && (
                <Field label="사업명 (선택)" hint="별지 제3호서식 머리 표">
                  <input aria-label="사업명" className={inputCls} value={p.businessName ?? ''} onChange={(e) => set({ businessName: e.target.value })} />
                </Field>
              )}
              <Field label="과제 유형">
                <select className={inputCls} value={p.projectType} onChange={(e) => set({ projectType: e.target.value as ProjectType })}>
                  {(Object.keys(PROJECT_TYPE_LABEL) as ProjectType[]).map((t) => (
                    <option key={t} value={t}>
                      {PROJECT_TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="적용 프리셋">
                <select className={inputCls} value={p.rulePresetId} onChange={(e) => set({ rulePresetId: e.target.value })}>
                  {presets.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </Field>
              <label className="col-span-2 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={p.countsTowardLimit} onChange={(e) => set({ countsTowardLimit: e.target.checked })} />
                3책5공(동시수행 과제 {preset.maxConcurrentProjects}개 · 책임자 과제 {preset.maxPIProjects}개) 산입 (해제 시 과제 수에서 제외, 참여율 합계에는 포함 · 해당 여부는 지침 확인)
              </label>
              {settlement && (
                <>
                  <Field label="현금 최소 비율 (%, 선택)">
                    <input inputMode="decimal" className={cx(inputCls, 'w-20')} placeholder="미입력" value={cashRatioText} onChange={(e) => setCashRatioText(e.target.value)} />
                  </Field>
                  <Field label="전체 기간 협약 인건비 (원, 현금 + 현물, 선택)">
                    <OptionalMoneyInput value={p.laborCostCap} onChange={(v) => set({ laborCostCap: v })} />
                  </Field>
                </>
              )}
            </div>
          </Section>

          {settlement && (
          <>
          <Section
            title="단계 (선택)"
            action={
              <button
                type="button"
                className={cx(btn.base, btn.secondary, 'py-0.5 text-xs')}
                disabled={rows.length === 0}
                onClick={() => {
                  const stages = p.stages ?? [];
                  const from = Math.min((stages.at(-1)?.toYear ?? 0) + 1, Math.max(1, rows.length));
                  set({ stages: [...stages, { name: `${stages.length + 1}단계`, fromYear: from, toYear: Math.max(from, rows.length) }] });
                }}
              >
                + 단계
              </button>
            }
          >
            <StageFields stages={p.stages ?? []} years={rows.map((r) => r.year)} onChange={(stages) => set({ stages })} />
          </Section>

          <Section title="신규채용 인정 기간">
            <NewHireFields p={{ ...p, periods: rows.map(({ year, start, end }) => ({ year, start, end })) }} set={set} />
          </Section>

          <Section title="월 중 시작·종료 달 계산">
            <PartialMonthField value={p.partialMonth ?? 'full'} onChange={(partialMonth) => set({ partialMonth })} />
          </Section>

          <Section title="계상 표기 방식">
            <CostMethodField
              {...(props.isNew ? {} : { projectId: p.id })}
              method={p.costMethod ?? 'segment'}
              adjust={p.finalRateAdjust}
              fundYears={new Set(fundAdjustList(p.fundAdjust).map((x) => x.year))}
              years={rows.map((r) => r.year)}
              people={allPersons.filter((x) => assignments.some((a) => a.projectId === p.id && a.personId === x.id))}
              onChange={(costMethod, finalRateAdjust) => setP({ ...p, costMethod, finalRateAdjust })}
            />
          </Section>

          <Section title="금액 반올림">
            <RoundingField
              value={p.roundingOverride}
              presetText={(() => {
                const r = presets.find((x) => x.id === p.rulePresetId)?.rounding;
                return r ? `${r.unit.toLocaleString('ko-KR')}원 미만 ${r.mode === 'floor' ? '절사' : r.mode === 'ceil' ? '올림' : '반올림'} · 사람·연차 셀별` : '';
              })()}
              onChange={(roundingOverride) => setP({ ...p, roundingOverride })}
            />
          </Section>
          </>
          )}
        </div>
      </details>
    </SidePanel>
  );
}

const PARTIAL_LABEL: Record<PartialMonthMode, string> = { daily: '일할 (일수 ÷ 그 달 일수)', half: '반월 (0.5개월)', full: '한 달' };
const PARTIAL_NOTE: Record<PartialMonthMode, string> = {
  daily: '7/16~7/31 = 16/31개월 · 입사·퇴사일에도 적용',
  half: '그 달 계상 시작일 1~15일 + 종료일 16일~말일이면 1개월, 아니면 0.5개월 · 입사·퇴사일에도 적용 · 고시 기준이 아닌 기관 관행 — 전문기관 지침 확인',
  full: '월 중 시작·종료도 그 달 전체 (입사월·퇴사월 전체 계상)',
};

/**
 * '추가 설정' 접힘 제목에 보일 이름표: 계산·점검에 영향을 주는 설정 중 기본값과 다른 것만 (D48).
 * 정보성 항목(중앙행정기관·전문기관·사업명·공고일)은 넣지 않는다.
 */
function advancedTags(p: Project, persons: Person[], cashRatioText: string, settlement: boolean): Tag[] {
  const tags: Tag[] = [];
  if (p.projectType !== 'rnd') tags.push({ label: '과제 유형', value: PROJECT_TYPE_LABEL[p.projectType] });
  if (!p.countsTowardLimit) tags.push({ label: '3책5공', value: '산입 안 함' });
  if (!settlement) return tags; // 아래는 금액 항목
  if (cashRatioText.trim()) tags.push({ label: '현금 최소 비율', value: `${cashRatioText.trim()}%` });
  if (p.laborCostCap !== undefined) tags.push({ label: '전체 기간 협약 인건비', value: `${fmtNum(p.laborCostCap)}원` });
  if (p.stages && p.stages.length > 0) tags.push({ label: '단계', value: `${p.stages.length}개` });
  return [...tags, ...projectTags(p, persons)];
}

/** 단계 편집: 이름 · 연차 범위 (별지 제3호서식 행 구성, 연차 번호는 단계마다 1부터 다시 셈) */
function StageFields(props: { stages: ProjectStage[]; years: number[]; onChange: (s: ProjectStage[]) => void }) {
  const { stages, years } = props;
  const setStage = (i: number, patch: Partial<ProjectStage>) => props.onChange(stages.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  if (stages.length === 0) return <p className="text-[13px] text-slate-500">단계가 없으면 별지 제3호서식에 '전체기간'과 연차 행만 나옵니다</p>;
  const yearSelect = (label: string, value: number, onChange: (y: number) => void) => (
    <select aria-label={label} className={inputCls} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {[...new Set([...years, value])].sort((a, b) => a - b).map((y) => (
        <option key={y} value={y}>
          {y}차년도
        </option>
      ))}
    </select>
  );
  return (
    <div className="space-y-1.5" data-testid="stages">
      {stages.map((s, i) => (
        <div key={i} className="flex items-center gap-1.5 text-sm">
          <input aria-label={`${i + 1}번째 단계 이름`} className={cx(inputCls, 'w-24')} value={s.name} onChange={(e) => setStage(i, { name: e.target.value })} />
          {yearSelect(`${i + 1}번째 단계 시작 연차`, s.fromYear, (fromYear) => setStage(i, { fromYear }))}
          <span className="text-slate-500">~</span>
          {yearSelect(`${i + 1}번째 단계 끝 연차`, s.toYear, (toYear) => setStage(i, { toYear }))}
          <button type="button" className="ml-auto text-xs text-slate-500 hover:text-red-700" onClick={() => props.onChange(stages.filter((_, j) => j !== i))}>
            삭제
          </button>
        </div>
      ))}
    </div>
  );
}

/** 저장된 과제의 연차별 계상액(엔진 값)과 연구수당 계상 한도 (B3, 고시 제26조①) */
function YearAmounts({ project }: { project: Project }) {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);
  if (!result.ok) return null;
  const years = projectYears(dataset, result.report, project);
  const rate = allowanceRateOf(dataset, project);
  return (
    <div className="space-y-1">
      <table className="w-full text-sm" data-testid="year-amounts">
        <thead>
          <tr className="text-left text-[13px] text-slate-500">
            <th className="font-normal">연차</th>
            <th className="font-normal">기간</th>
            <th className="text-right font-normal">계상액</th>
            <th className="text-right font-normal">협약 인건비</th>
            <th className="text-right font-normal">연구수당 한도</th>
          </tr>
        </thead>
        <tbody>
          {years.map((y) => (
            <tr key={y.year} className="tabular-nums">
              <td>{y.year}차년도</td>
              <td className="text-[13px] text-slate-600">
                {y.start}~{y.end}
              </td>
              <td className={cx('text-right', y.overCap && 'font-semibold text-red-700')}>
                <Secret kind="amount" text={fmtNum(y.amount)} label={`${y.year}차년도 계상액`} />
                {y.overText && <span className="ml-1 text-[13px]">{y.overText}</span>}
              </td>
              {/* 협약 인건비는 같은 패널의 입력칸에 보이므로 가리지 않음 */}
              <td className="text-right text-slate-600" title={agreedDetail(y)}>
                {agreedText(y) ?? '미입력'}
              </td>
              <td className="text-right" data-testid={`allowance-${y.year}`}>
                <Secret kind="amount" text={fmtNum(y.allowance)} label={`${y.year}차년도 연구수당 한도`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-2 text-[13px]" data-testid="goal-seek-buttons">
        <span className="text-slate-600">목표 금액 맞추기 (참여율 역산)</span>
        {years.map((y) => (
          <button
            key={y.year}
            type="button"
            className="rounded-full border border-brand-300 px-2 py-0.5 text-brand-800 hover:bg-brand-50"
            aria-label={`${y.year}차년도 목표 금액 맞추기`}
            onClick={() => navStore.getState().openGoalSeek({ projectId: project.id, projectYear: y.year })}
          >
            {y.year}차년도
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        연구수당 한도 = 연차 인건비(현금 + 현물) × {Math.round(rate * 1000) / 10}% · 고시 제26조①: 수정인건비의 20% 이내(미지급 인건비가 있으면 제외) · 저장된 값 기준
      </p>
    </div>
  );
}

/**
 * 계상 표기 방식 (D39): ① 구간별 분리(기본) / ② 최종 참여율 + 연차별 끝자리 조정(목표 금액 · 조정 인원).
 * 월 100%·과제 수 점검은 어느 방식이든 구간별 실제 참여율.
 */
function CostMethodField(props: {
  /** 저장된 과제면 id (역산 도우미 링크용) */
  projectId?: string;
  method: CostMethod;
  adjust: Project['finalRateAdjust'];
  /** 현금·현물별 조정이 있는 연차: 연차 합계 조정은 쓰지 않음 (D96) */
  fundYears: ReadonlySet<number>;
  years: number[];
  people: Person[];
  onChange: (m: CostMethod | undefined, adj: Project['finalRateAdjust']) => void;
}) {
  const adj = props.adjust ?? {};
  const setYear = (year: number, v: { target: number; personId: string } | undefined) => {
    const next = { ...adj };
    if (v) next[year] = v;
    else delete next[year];
    props.onChange('finalRate', next);
  };
  return (
    <div className="space-y-2">
      <select
        aria-label="계상 표기 방식"
        className={inputCls}
        value={props.method}
        onChange={(e) => (e.target.value === 'finalRate' ? props.onChange('finalRate', props.adjust) : props.onChange(undefined, props.adjust))}
      >
        <option value="segment">구간별 분리 (참여율이 바뀌면 구간마다 금액)</option>
        <option value="finalRate">최종 참여율 (기간 가중 평균)</option>
      </select>
      {props.method === 'finalRate' && (
        <div className="space-y-1">
          <p className="text-[13px] text-slate-600">지급액 = 연봉 × 참여 개월 ÷ 12 × 최종 참여율, 사람·연차마다 1회 절사 (반올림 위치 설정과 관계없음)</p>
          <p className="text-[13px] text-slate-600">끝자리 조정: 연차 합계가 목표 금액 이하 최대가 되도록 조정 인원의 최종 참여율을 역산</p>
          {props.years.map((year) => {
            const v = adj[year];
            if (props.fundYears.has(year))
              return (
                <p key={year} className="flex items-center gap-2 text-sm">
                  <span className="w-16">{year}차년도</span>
                  <span className="text-[13px] text-slate-600">위 '끝자리 조정 인원 (현금·현물별)'으로 맞춤</span>
                </p>
              );
            return (
              <div key={year} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-16">{year}차년도</span>
                <OptionalMoneyInput
                  ariaLabel={`${year}차년도 목표 금액`}
                  placeholder="목표 금액"
                  value={v?.target}
                  onChange={(target) => setYear(year, target === undefined ? undefined : { target, personId: v?.personId ?? props.people[0]?.id ?? '' })}
                />
                <select
                  aria-label={`${year}차년도 조정 인원`}
                  className={inputCls}
                  disabled={!v}
                  value={v?.personId ?? ''}
                  onChange={(e) => v && setYear(year, { ...v, personId: e.target.value })}
                >
                  {props.people.length === 0 && <option value="">배정된 인원 없음</option>}
                  {props.people.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
          <ul className="list-disc pl-4 text-xs text-slate-500">
            <li>역산한 최종 참여율이 구간 가중 평균과 다르면 '최종 참여율 불일치' 경고</li>
            <li>월 100%·과제 수 점검은 구간별 실제 참여율로</li>
            <li data-testid="goal-seek-link">
              목표 금액 역산 도우미로 구간 참여율을 맞출 수 있음
              {props.projectId &&
                props.years
                  .filter((y) => adj[y])
                  .map((y) => (
                    <button
                      key={y}
                      type="button"
                      className="ml-2 text-brand-700 underline underline-offset-2"
                      onClick={() => navStore.getState().openGoalSeek({ projectId: props.projectId!, projectYear: y, target: adj[y]!.target })}
                    >
                      {y}차년도 도우미 열기
                    </button>
                  ))}
            </li>
            <li>최종 참여율 자릿수·처리는 프리셋 값 (설정에서 확인)</li>
          </ul>
        </div>
      )}
    </div>
  );
}

/** 신규 과제 검토에서 만든 과제의 현금·현물별 끝자리 조정 (D96): 조정 인원 바꾸기·해제. 급여 정산을 꺼도 보임 */
function FundAdjustField(props: { value: FundAdjust; people: (kind: 'cash' | 'inKind') => Person[]; onChange: (v: FundAdjust | undefined) => void }) {
  return (
    <div className="space-y-1" data-testid="fund-adjust">
      {fundAdjustList(props.value).map(({ year, kind, target, personId }) => {
        const label = `${year}차년도 ${kind === 'cash' ? '현금' : '현물'}`;
        const people = props.people(kind);
        return (
          <div key={label} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-24">{label}</span>
            <span className="tabular-nums">목표 {fmtNum(target)}원</span>
            <select
              aria-label={`${label} 조정 인원`}
              className={inputCls}
              value={personId}
              onChange={(e) => props.onChange({ ...props.value, [year]: { ...props.value[year], [kind]: { target, personId: e.target.value } } })}
            >
              {!people.some((x) => x.id === personId) && <option value={personId}>(이 재원으로 배정 안 됨)</option>}
              {people.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <button type="button" aria-label={`${label} 끝자리 조정 해제`} className="text-[13px] text-brand-700 underline underline-offset-2" onClick={() => props.onChange(filterFundAdjust(props.value, (a) => a.year !== year || a.kind !== kind))}>
              해제
            </button>
          </div>
        );
      })}
      <p className="text-[13px] text-slate-600">그 연차의 재원 합계가 목표와 같아지게 조정 인원의 금액만 맞춤 · 참여율은 그대로 · 나중에 참여율을 바꿔도 목표는 유지되므로 다시 확인</p>
    </div>
  );
}

const POSITION_LABEL: Record<RoundingPosition, string> = { cell: '사람·연차 셀별 (기존)', row: '구간 행별', month: '월별' };

/** 금액 반올림 (D38·D47): 프리셋 그대로 또는 단위(원·천 원) × 위치 × 방법(버림·반올림) */
function RoundingField(props: { value: Project['roundingOverride']; presetText: string; onChange: (v: Project['roundingOverride']) => void }) {
  const v = props.value;
  return (
    <div className="space-y-1">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!v} onChange={(e) => props.onChange(e.target.checked ? undefined : { unit: 1000, position: 'row' })} />
        프리셋 그대로 ({props.presetText})
      </label>
      {v && (
        <span className="flex flex-wrap items-center gap-2">
          <select aria-label="반올림 단위" className={inputCls} value={v.unit} onChange={(e) => props.onChange({ ...v, unit: Number(e.target.value) })}>
            <option value={1}>원</option>
            <option value={1000}>천 원</option>
          </select>
          <select aria-label="반올림 위치" className={inputCls} value={v.position} onChange={(e) => props.onChange({ ...v, position: e.target.value as RoundingPosition })}>
            {(Object.keys(POSITION_LABEL) as RoundingPosition[]).map((k) => (
              <option key={k} value={k}>
                {POSITION_LABEL[k]}
              </option>
            ))}
          </select>
          <span className="text-[13px] text-slate-600">미만</span>
          <select
            aria-label="반올림 방법"
            className={inputCls}
            value={v.mode ?? 'floor'}
            onChange={(e) => props.onChange({ unit: v.unit, position: v.position, ...(e.target.value === 'round' ? { mode: 'round' as const } : {}) })}
          >
            <option value="floor">버림</option>
            <option value="round">반올림</option>
          </select>
        </span>
      )}
      <ul className="list-disc pl-4 text-xs text-slate-500">
        <li>계획서·협약 표는 '천 원 · 구간 행별', 월 집행액은 '원 · 월별'</li>
        <li>구간 행별: 행 지급액 = 연봉 × 구간 개월 ÷ 12 × 참여율을 행마다 처리 (참여율·급여가 바뀌면 행이 나뉨)</li>
        <li>월별: 월 계상액마다 처리 · 셀별: 사람 × 연차 × 재원 합계에서 1회 처리</li>
        <li>합계는 어느 방식이든 처리된 금액의 단순 합 · 별지 제3호서식은 항상 천 원 미만 버림</li>
      </ul>
    </div>
  );
}

/** 월 중 계산 방식 (D37). 참여율 합계(월 100%)도 같은 비율로 금액 기준 판정 */
function PartialMonthField(props: { value: PartialMonthMode; onChange: (v: PartialMonthMode) => void }) {
  return (
    <div className="space-y-1">
      <select aria-label="월 중 계산 방식" className={inputCls} value={props.value} onChange={(e) => props.onChange(e.target.value as PartialMonthMode)}>
        {(Object.keys(PARTIAL_LABEL) as PartialMonthMode[]).map((k) => (
          <option key={k} value={k}>
            {PARTIAL_LABEL[k]}
          </option>
        ))}
      </select>
      <p className="text-[13px] text-slate-600" data-testid="partial-note">
        {PARTIAL_NOTE[props.value]}
      </p>
      <ul className="list-disc pl-4 text-xs text-slate-500">
        <li>연차·배정 기간에 YYYY-MM-DD를 쓰면 월 중 시작·종료로 계산 (월만 쓰면 그 달 전체)</li>
        <li>월 참여율 합계는 참여율 × 그 달 계상 비율로 판정 · 같은 날 겹쳐 상한을 넘으면 경고</li>
        <li>전문기관 지침에 맞춰 과제마다 선택</li>
      </ul>
    </div>
  );
}

/** 저장할 공고일·신규채용 인정 시작 (빈 값은 저장하지 않음) */
function optionalDates(p: Project): Partial<Project> {
  const announceDate = dateOrUndef(p.announceDate, 'start');
  const newHireFrom = dateOrUndef(p.newHireFrom, 'start');
  return {
    ...(announceDate ? { announceDate } : {}),
    ...(newHireFrom ? { newHireFrom } : {}),
  };
}

/** 공고일 · 신규채용 인정 시작(기본 공고일 6개월 전). 인정 끝은 두지 않음 (D49) */
function NewHireFields(props: { p: Project; set: (patch: Partial<Project>) => void }) {
  const { p, set } = props;
  // 미리보기: 형식이 맞는 날짜만 (입력 중인 값은 무시)
  const ok = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const d = optionalDates(p);
  const w = newHireWindow({ announceDate: ok(d.announceDate), newHireFrom: ok(d.newHireFrom) });
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Field label="공고일" hint="YYYY-MM-DD">
          <DateTextInput ariaLabel="공고일" placeholder="미입력" value={p.announceDate ?? ''} onChange={(v) => set({ announceDate: v || undefined })} />
        </Field>
        <Field label="신규채용 인정 시작" hint="비우면 공고일 6개월 전">
          <DateTextInput ariaLabel="신규채용 인정 시작" placeholder="기본값" value={p.newHireFrom ?? ''} onChange={(v) => set({ newHireFrom: v || undefined })} />
        </Field>
      </div>
      <p className="text-[13px] text-slate-600" data-testid="new-hire-window">
        {w ? `신규채용 인정: ${w.from} 이후 입사` : '공고일 미입력: 신규채용 판정 불가 (재원 제안은 현물)'}
      </p>
      <ul className="list-disc pl-4 text-xs text-slate-500">
        <li>이날 이후 입사한 인원의 배정에 '현금-신규채용'을 제안 (중소·중견기업, 확정은 배정에서)</li>
        <li>{NEW_HIRE_NOTICE}</li>
      </ul>
    </div>
  );
}
