/** 인력 상세 패널: 기본 정보 · 급여 이력(구성 항목) · 휴직 · 외부 참여 과제 */
import { useEffect, useState } from 'react';
import type {
  Assignment,
  Dataset,
  EstimatedField,
  ExternalParticipation,
  Leave,
  LeaveType,
  Person,
  Project,
  SalaryComponents,
  SalaryRecord,
} from '../../domain/types';
import { externalParticipationSchema, personSchema } from '../../domain/schema';
import { isYearMonth } from '../../domain/yearMonth';
import { annualTotal } from '../../engine/cost';
import { ESTIMATED_FIELD_LABEL, estimateNotice, openSalaryRecord } from '../../engine/estimate';
import { useApp, useSettlement } from '../../store';
import { DateTextInput, ErrorList, EstimateBadge, Field, SalaryInput, unreadableDates, YmInput } from '../components/inputs';
import { RevealAllButton, Secret } from '../components/Secret';
import { addMonths, hireYmOf, normalizeDateInput, sortedHistory, thisMonth } from '../calculator/model';
import { leadIds, otherExternalLeads, setLeads } from '../../engine/lead';
import { computeRateStatus } from '../../engine/rateStatus';
import { LimitCount, LimitTip } from '../components/LimitCount';
import { confirmLead } from '../confirmLead';
import { navStore, scrollToElement, useNav } from '../nav';
import { isResearcher, setResearcher } from '../people/model';
import { projectName } from '../sheet/model';
import { RemovePeopleDialog } from '../people/PeopleDialogs';
import { basisDate } from '../sheet/RateSheetPage';
import { btn, cx, fmtNum, inputCls, newId } from '../util';
import { zodMessages } from '../zodMessages';
import { Section, SidePanel } from './SidePanel';

const FIELD_LABELS: Record<string, string> = {
  name: '이름',
  position: '직급',
  hireDate: '입사일',
  resignDate: '퇴사일',
  hireType: '구분',
  salaryHistory: '급여 이력',
  effectiveFrom: '적용 시작월',
  components: '',
  baseSalary: '기본급',
  allowances: '수당',
  bonus: '상여',
  insuranceEmployer: '4대보험 기관부담분',
  severanceReserve: '퇴직급여충당금',
  estimated: '추정 표시',
  leaves: '휴직',
  start: '시작월',
  end: '종료월',
  type: '유형',
  title: '과제명',
  organization: '기관',
  rate: '참여율',
  role: '역할',
};

const PAY_ITEMS = ['allowances', 'bonus'] as const;
/** '추가 설정'에 접어 두는 항목 (D51): 기본 빈칸, 추정하지 않음 */
const EXTRA_ITEMS = ['insuranceEmployer', 'severanceReserve'] as const;
const LEAVE_TYPES: LeaveType[] = ['출산전후휴가', '육아휴직', '병가', '기타'];

/** 휴직 유형별 처리 안내 (D36) */
const LEAVE_NOTE: Record<LeaveType, string> = {
  출산전후휴가: '계상 가능 · 그 기간 월 지급액은 회사가 지급할 의무가 있는 금액(고용보험 등 정부 지원분 제외)',
  육아휴직: '직접비 인건비 계상 제외 · 4대보험 기관부담금·퇴직급여충당금은 간접비로 계상 가능(제69조⑤)',
  병가: '계상 제외 · 사내 규정 확인',
  기타: '계상 제외 · 사내 규정 확인',
};

/** 외부 과제 입력 중 참여율은 문자열로 보관 */
type ExtDraft = Omit<ExternalParticipation, 'rate'> & { rateText: string };

export function PersonPanel({ personId, section }: { personId: string; section?: 'salary' | 'externals' }) {
  const dataset = useApp((s) => s.dataset);
  const person = dataset.persons.find((p) => p.id === personId);
  const close = () => navStore.getState().openPanel(undefined);

  useEffect(() => {
    if (section) scrollToElement(`person-panel-${section}`);
  }, [section, personId]);

  if (!person) return null;
  return <PersonForm key={person.id} person={person} externals={dataset.externalParticipations.filter((x) => x.personId === person.id)} onClose={close} />;
}

function PersonForm(props: { person: Person; externals: ExternalParticipation[]; onClose: () => void }) {
  const settlement = useSettlement();
  const assignments = useApp((s) => s.dataset.assignments);
  const upsertPerson = useApp((s) => s.upsertPerson);
  const [removing, setRemoving] = useState(false);
  const upsertExternal = useApp((s) => s.upsertExternal);
  const deleteExternal = useApp((s) => s.deleteExternal);

  const [p, setP] = useState<Person>(() => structuredClone(props.person));
  const [exts, setExts] = useState<ExtDraft[]>(() => props.externals.map(({ rate: r, ...x }) => ({ ...x, rateText: String(r) })));
  const [errors, setErrors] = useState<string[]>([]);

  const setRecord = (i: number, r: SalaryRecord) => setP({ ...p, salaryHistory: p.salaryHistory.map((x, j) => (j === i ? r : x)) });
  const setLeave = (i: number, l: Leave) => setP({ ...p, leaves: p.leaves.map((x, j) => (j === i ? l : x)) });
  // ── 연구책임자인 과제 (D91): 다른 칸처럼 [저장]할 때 반영
  const dataset = useApp((s) => s.dataset);
  const setAssignments = useApp((s) => s.setAssignments);
  const sheetDate = useNav((s) => s.sheet.date);
  const [leadDraft, setLeadDraft] = useState<Record<string, boolean>>({});
  const nameOf = (id: string) => dataset.persons.find((x) => x.id === id)?.name ?? '';
  const isLead = (projectId: string) => leadDraft[projectId] ?? leadIds(dataset, projectId).includes(p.id);
  const myProjects = dataset.projects.filter((x) => assignments.some((a) => a.projectId === x.id && a.personId === p.id));
  const pickLead = (project: Project, on: boolean) => {
    const others = leadIds(dataset, project.id).filter((id) => id !== p.id);
    if (!on || confirmLead(projectName(project), others.map(nameOf), p.name)) setLeadDraft({ ...leadDraft, [project.id]: on });
  };
  /** 바꾸겠다고 확인한 외부 과제의 다른 책임자 (참여 id) */
  const [replaced, setReplaced] = useState<ReadonlySet<string>>(new Set());
  const pickExtLead = (i: number, on: boolean) => {
    const x = exts[i]!;
    const others = on ? otherExternalLeads(dataset.externalParticipations, x) : [];
    if (!confirmLead(x.title, others.map((y) => nameOf(y.personId)), p.name)) return;
    setReplaced(new Set([...replaced, ...others.map((y) => y.id)]));
    setExt(i, { role: on ? 'PI' : 'member' });
  };
  const withLeads = (d: Dataset): Assignment[] =>
    Object.entries(leadDraft).reduce((assignments, [projectId, on]) => {
      const now = leadIds({ assignments }, projectId);
      return now.includes(p.id) === on ? assignments : setLeads({ assignments }, projectId, on ? [p.id] : now.filter((id) => id !== p.id));
    }, d.assignments);
  const basis = basisDate(sheetDate);
  const limits = computeRateStatus(
    { ...dataset, persons: [props.person], assignments: withLeads(dataset), externalParticipations: exts.map(({ rateText, ...x }) => ({ ...x, rate: Number(rateText) || 0 })) },
    basis,
  ).get(props.person.id)!;

  const setExt = (i: number, patch: Partial<ExtDraft>) => setExts(exts.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  /** 금액 수정: 추정 항목을 직접 고치면 추정 표시 해제. 기본급 등을 고쳐도 남은 추정값은 그대로 둠 (D51) */
  const editComponent = (i: number, r: SalaryRecord, key: keyof Omit<SalaryComponents, 'include'>, v: number) => {
    const components = { ...r.components, [key]: v };
    if (key === 'insuranceEmployer' || key === 'severanceReserve') {
      return setRecord(i, dropEstimate({ ...r, components }, key));
    }
    setRecord(i, { ...r, components });
  };

  const addRecord = () => {
    const latest = sortedHistory(p.salaryHistory).filter((r) => isYearMonth(r.effectiveFrom)).at(-1);
    // 적용 시작을 정하지 않은 연봉(openStart) 다음 이력은 이번 달부터를 기본값으로
    const effectiveFrom = latest ? (latest.openStart && latest.effectiveFrom < thisMonth() ? thisMonth() : addMonths(latest.effectiveFrom, 1)) : '';
    const { openStart: _open, ...latestCopy } = latest ? structuredClone(latest) : ({} as SalaryRecord);
    const copy: SalaryRecord = latest ? { ...latestCopy, effectiveFrom } : openSalaryRecord(0, hireYmOf(p));
    setP({ ...p, salaryHistory: [...p.salaryHistory, copy] });
  };

  const addExternal = () => {
    const m = thisMonth();
    setExts([
      ...exts,
      { id: newId('ext'), personId: p.id, title: '', organization: '', role: 'member', start: m, end: addMonths(m, 11), rateText: '' },
    ]);
  };

  const save = () => {
    const errs: string[] = [];
    if (p.name.trim() === '') errs.push('이름: 입력 필요');
    errs.push(...unreadableDates([['입사일', p.hireDate], ['퇴사일', p.resignDate]]));
    const { hireDate, resignDate, hireDateEstimated, ...rest } = p;
    const hire = hireDate?.trim() ? normalizeDateInput(hireDate, 'start') : '';
    const resign = resignDate ? normalizeDateInput(resignDate, 'end') : '';
    const candidate: Person = {
      ...rest,
      name: p.name.trim(),
      position: p.position.trim(),
      ...(hire ? { hireDate: hire } : {}),
      ...(hire && hireDateEstimated ? { hireDateEstimated: true } : {}),
      ...(resign ? { resignDate: resign } : {}),
      // 추가만 하고 금액을 넣지 않은 '처음부터 적용' 이력은 저장하지 않음 (연봉 0원이 아니라 연봉 미입력)
      salaryHistory: sortedHistory(p.salaryHistory)
        .filter((r) => !(r.openStart && annualTotal(r.components) === 0))
        .map(({ estimated, ...r }) => (estimated && estimated.length > 0 ? { ...r, estimated } : r)),
    };
    const result = personSchema.safeParse(candidate);
    if (!result.success) errs.push(...zodMessages(result.error, FIELD_LABELS));

    const parsedExts: ExternalParticipation[] = [];
    exts.forEach(({ rateText, ...x }, i) => {
      const r = externalParticipationSchema.safeParse({ ...x, title: x.title.trim(), organization: x.organization.trim(), rate: rateText.trim() === '' ? NaN : Number(rateText) });
      if (r.success) parsedExts.push(r.data);
      else errs.push(...zodMessages(r.error, FIELD_LABELS).map((m) => `외부 참여 과제 ${i + 1}: ${m}`));
    });

    if (errs.length > 0) return setErrors([...new Set(errs)]);
    // 새로 책임자가 된 외부 과제: 같은 과제의 다른 책임자를 참여연구원으로. 과제명을 나중에 고쳐 아직 묻지 않았으면 여기서 물음
    const demote: ExternalParticipation[] = [];
    for (const x of parsedExts) {
      const old = props.externals.find((y) => y.id === x.id);
      if (x.role !== 'PI' || (old?.role === 'PI' && old.title === x.title && old.organization === x.organization)) continue;
      const others = otherExternalLeads(dataset.externalParticipations, x);
      if (!confirmLead(x.title, others.filter((y) => !replaced.has(y.id)).map((y) => nameOf(y.personId)), p.name)) return;
      demote.push(...others);
    }
    upsertPerson(result.data!);
    setAssignments(withLeads);
    for (const x of demote) upsertExternal({ ...x, role: 'member' });
    const keep = new Set(parsedExts.map((x) => x.id));
    for (const x of props.externals) if (!keep.has(x.id)) deleteExternal(x.id);
    for (const x of parsedExts) upsertExternal(x);
    props.onClose();
  };

  const sorted = sortedHistory(p.salaryHistory);
  const untilLabel = (r: SalaryRecord) => {
    const next = sorted[sorted.indexOf(r) + 1];
    return next && isYearMonth(next.effectiveFrom) ? `~ ${addMonths(next.effectiveFrom, -1)}` : '~ 계속';
  };
  const notice = estimateNotice(p);

  /** 급여 항목 한 줄: 금액 + 포함 체크 (+ 이전 버전의 추정 표시) */
  const payItem = (r: SalaryRecord, i: number, k: keyof SalaryComponents['include']) => {
    const s = r.components;
    return (
      <div key={k} className="contents">
        <span className="text-slate-600">{FIELD_LABELS[k]}</span>
        <span className="flex items-center gap-2">
          <SalaryInput
            ariaLabel={`${r.effectiveFrom} ${FIELD_LABELS[k]}`}
            value={s[k] || undefined}
            placeholder={k === 'insuranceEmployer' || k === 'severanceReserve' ? '미입력' : '0'}
            onChange={(v) => editComponent(i, r, k, v ?? 0)}
          />
          <label className="flex items-center gap-1 text-slate-600">
            <input
              type="checkbox"
              checked={s.include[k]}
              onChange={(e) => setRecord(i, { ...r, components: { ...s, include: { ...s.include, [k]: e.target.checked } } })}
            />
            포함
          </label>
          {(k === 'insuranceEmployer' || k === 'severanceReserve') && r.estimated?.includes(k) && (
            <EstimateBadge
              title={`${ESTIMATED_FIELD_LABEL[k]} 추정값 (이전 버전에서 자동 입력) · 직접 고치거나 '확인'을 누르면 해제`}
              onConfirm={() => setRecord(i, dropEstimate(r, k))}
            />
          )}
        </span>
        {k === 'bonus' && (
          <span className="col-start-2 text-[13px] text-slate-600" data-testid="bonus-note">
            연구수당·연구개발능률성과급은 넣지 마세요 (고시 제65조③)
          </span>
        )}
      </div>
    );
  };

  return (
    <SidePanel
      title={props.person.name || '인력'}
      onClose={props.onClose}
      footer={
        <div className="space-y-2">
          <ErrorList errors={errors} />
          <div className="flex gap-2">
            <button className={cx(btn.base, btn.primary)} onClick={save}>
              저장
            </button>
            <button className={cx(btn.base, btn.secondary)} onClick={props.onClose}>
              취소
            </button>
            <button className={cx(btn.base, btn.danger, 'ml-auto')} onClick={() => setRemoving(true)}>
              인력 삭제
            </button>
          </div>
          {removing && <RemovePeopleDialog personIds={[p.id]} onClose={() => setRemoving(false)} onRemoved={props.onClose} />}
        </div>
      }
    >
      <Section title="기본 정보">
        <div className="grid grid-cols-2 gap-2">
          <Field label="이름">
            <input className={inputCls} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
          </Field>
          <Field label="직급">
            <input className={inputCls} value={p.position} onChange={(e) => setP({ ...p, position: e.target.value })} />
          </Field>
          <Field
            label={
              <span className="flex items-center gap-1">
                입사일
                {p.hireDateEstimated && (
                  <EstimateBadge title="빠른 추가 기본값 (가장 이른 과제 시작월). 직접 입력하거나 '확인'을 누르면 해제" onConfirm={() => setP({ ...p, hireDateEstimated: false })} />
                )}
              </span>
            }
            hint={p.hireDateEstimated || !p.hireDate ? '입사일 확인 필요 (비우면 입사 전 배정·신규채용을 판정하지 않음)' : undefined}
          >
            <DateTextInput ariaLabel="입사일" value={p.hireDate ?? ''} onChange={(v) => setP({ ...p, hireDate: v || undefined, hireDateEstimated: false })} />
          </Field>
          <Field label="퇴사일 (선택)" hint="퇴사월까지 계상 · YYYY-MM이면 말일">
            <DateTextInput ariaLabel="퇴사일" placeholder="재직 중" value={p.resignDate ?? ''} onChange={(v) => setP({ ...p, resignDate: v || undefined })} />
          </Field>
          <label className="col-span-2 flex items-center gap-1.5 text-sm">
            <input type="checkbox" checked={isResearcher(p)} onChange={(e) => setP(setResearcher(p, e.target.checked))} />
            연구 인력 <span className="text-[13px] text-slate-500">(끄면 참여율 현황의 '연구 인력만 보기'에서 빠짐)</span>
          </label>
          <label className="col-span-2 flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              checked={p.piCapable === true}
              onChange={(e) => {
                const { piCapable: _old, ...rest } = p;
                setP(e.target.checked ? { ...rest, piCapable: true } : rest);
              }}
            />
            연구책임자 가능 <span className="text-[13px] text-slate-500">(선택 · 신규 과제 검토의 책임자 후보 맨 위에 보임)</span>
          </label>
          <p className="col-span-2 text-[13px] text-slate-500">재원(현물·현금)은 과제 배정마다 정함</p>
        </div>
      </Section>

      <Section title="연구책임자인 과제">
        <p className="flex flex-wrap items-center gap-1 text-[13px] text-slate-600" data-testid="person-limit">
          3책5공 <LimitTip presets={dataset.presets} /> <LimitCount s={limits} /> <span className="text-slate-500">({basis} 기준)</span>
        </p>
        {myProjects.length === 0 && exts.length === 0 ? (
          <p className="text-[13px] text-slate-500">참여 중인 과제 없음</p>
        ) : (
          <ul className="space-y-1 text-sm" aria-label="연구책임자인 과제">
            {myProjects.map((x) => (
              <li key={x.id}>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={isLead(x.id)} onChange={(e) => pickLead(x, e.target.checked)} />
                  {projectName(x)}
                  {!x.countsTowardLimit && <span className="text-[13px] text-slate-500">3책5공 미산입</span>}
                </label>
              </li>
            ))}
            {exts.map((x, i) => (
              <li key={x.id}>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={x.role === 'PI'} onChange={(e) => pickExtLead(i, e.target.checked)} />
                  {x.title || '(과제명 없음)'} <span className="text-[13px] text-slate-500">외부 과제</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[13px] text-slate-500">연구책임자는 과제당 1명 · 과제 화면의 참여 인원에서도 지정 가능</p>
      </Section>

      <Section
        id="person-panel-salary"
        title="급여 이력 (연간, 원)"
        action={
          <div className="flex gap-1">
            <RevealAllButton className="py-0.5 text-xs" />
            <button type="button" className={cx(btn.base, btn.secondary, 'py-0.5 text-xs')} onClick={addRecord}>
              {p.salaryHistory.length === 0 ? '+ 연봉 입력' : '+ 급여 변경'}
            </button>
          </div>
        }
      >
        <p className="text-[13px] text-slate-600">연봉을 바꾸면 참여율 현황과 기존 과제 계산에도 반영됩니다</p>
        <ul className="list-disc pl-4 text-xs text-slate-500">
          <li>각 월에는 그 월 이전(같은 달 포함)에 시작된 가장 최근 급여 적용</li>
          <li>계상 기준 연간총액 = 기본급 + '포함' 체크 항목 · 월 단가 = 연간총액 ÷ 12</li>
        </ul>
        {notice && (
          <p className="text-[13px] text-orange-800" data-testid="estimate-notice">
            {notice.replace(' — 인력 상세에서 확인', '')} · 아래 '추가 설정'에서 값을 확인하세요 (기본급을 고쳐도 다시 추정하지 않음)
          </p>
        )}
        {p.salaryHistory.length === 0 &&
          (!settlement ? (
            <p className="text-sm text-slate-500">연봉 미입력(참고) · 추가 가능 인건비는 연봉을 넣으면 계산</p>
          ) : assignments.some((a) => a.personId === p.id) ? (
            <p className="text-sm text-orange-700">연봉 미입력 · 금액은 계산하지 않고 참여율만 점검</p>
          ) : (
            <p className="text-sm text-slate-500">연봉 미입력(참고) · 과제 배정이 없어 계산할 금액이 없음</p>
          ))}
        {p.salaryHistory.map((r, i) => {
          const s = r.components;
          return (
            <div key={i} className="space-y-1.5 rounded border border-slate-200 p-2">
              <div className="flex items-center gap-2">
                {r.openStart ? (
                  <span className="flex items-center gap-1.5 text-xs text-slate-600" title="언제부터의 급여인지 정하지 않음 · 앞선 급여가 없는 달에도 적용">
                    처음부터 적용
                    <button
                      type="button"
                      className="text-brand-700 hover:underline"
                      onClick={() => {
                        const { openStart: _open, ...rest } = r;
                        setRecord(i, { ...rest, effectiveFrom: hireYmOf(p) ?? thisMonth() });
                      }}
                    >
                      시작월 정하기
                    </button>
                  </span>
                ) : (
                  <YmInput ariaLabel="적용 시작월" value={r.effectiveFrom} onChange={(v) => setRecord(i, { ...r, effectiveFrom: v })} />
                )}
                <span className="text-xs text-slate-500 tabular-nums">{untilLabel(r)}</span>
                <span className="ml-auto text-xs text-slate-600 tabular-nums">
                  연간총액 {annualTotal(s) === 0 ? '0원' : <Secret text={`${fmtNum(annualTotal(s))}원`} label={`${r.effectiveFrom} 연간총액`} />}
                </span>
                <button
                  type="button"
                  className="text-xs text-red-700 hover:underline"
                  onClick={() => setP({ ...p, salaryHistory: p.salaryHistory.filter((_, j) => j !== i) })}
                >
                  삭제
                </button>
              </div>
              <div className="grid grid-cols-[7rem_1fr] items-center gap-x-2 gap-y-1 text-xs">
                <span className="text-slate-600">기본급</span>
                <SalaryInput
                  ariaLabel={`${r.effectiveFrom} 기본급`}
                  value={s.baseSalary || undefined}
                  placeholder="0"
                  onChange={(v) => editComponent(i, r, 'baseSalary', v ?? 0)}
                />
                {PAY_ITEMS.map((k) => payItem(r, i, k))}
              </div>
              <details data-testid={`salary-extra-${i}`} open={(props.person.salaryHistory[i]?.estimated?.length ?? 0) > 0 || undefined}>
                <summary className="cursor-pointer text-xs text-slate-600">
                  추가 설정 · 4대보험·퇴직급여충당금
                  {EXTRA_ITEMS.every((k) => s[k] === 0) ? ' (비어 있음)' : ` (${EXTRA_ITEMS.some((k) => s.include[k] && s[k] > 0) ? '연간총액에 포함' : '연간총액에 미포함'})`}
                </summary>
                <div className="mt-1 grid grid-cols-[7rem_1fr] items-center gap-x-2 gap-y-1 text-xs">{EXTRA_ITEMS.map((k) => payItem(r, i, k))}</div>
              </details>
            </div>
          );
        })}
      </Section>

      <Section
        title="휴직"
        action={
          <button
            type="button"
            className={cx(btn.base, btn.secondary, 'py-0.5 text-xs')}
            onClick={() => {
              const m = thisMonth();
              setP({ ...p, leaves: [...p.leaves, { start: m, end: m, type: '육아휴직' }] });
            }}
          >
            + 휴직
          </button>
        }
      >
        {p.leaves.length === 0 ? (
          <p className="text-xs text-slate-500">휴직 없음 · 출산전후휴가는 월 지급액으로 계상, 그 밖의 휴직과 겹치는 배정 월은 오류·계상 제외</p>
        ) : (
          p.leaves.map((l, i) => (
            <div key={i} className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="휴직 유형"
                className={inputCls}
                value={l.type}
                onChange={(e) => {
                  const type = e.target.value as LeaveType;
                  const { monthlyPay, ...rest } = l;
                  setLeave(i, type === '출산전후휴가' ? { ...rest, type, ...(monthlyPay !== undefined ? { monthlyPay } : {}) } : { ...rest, type });
                }}
              >
                {LEAVE_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <YmInput ariaLabel="휴직 시작월" value={l.start} onChange={(v) => setLeave(i, { ...l, start: v })} />
              <span>~</span>
              <YmInput ariaLabel="휴직 종료월" value={l.end} onChange={(v) => setLeave(i, { ...l, end: v })} />
              {l.type === '출산전후휴가' && (
                <label className="flex items-center gap-1 text-[13px] text-slate-600">
                  월 지급액
                  <SalaryInput
                    ariaLabel="출산전후휴가 월 지급액"
                    placeholder="미입력"
                    value={l.monthlyPay}
                    onChange={(v) => {
                      const { monthlyPay: _old, ...rest } = l;
                      setLeave(i, v === undefined ? rest : { ...rest, monthlyPay: v });
                    }}
                  />
                </label>
              )}
              <button type="button" className="ml-auto text-xs text-red-700 hover:underline" onClick={() => setP({ ...p, leaves: p.leaves.filter((_, j) => j !== i) })}>
                삭제
              </button>
            </div>
            <p className={cx('text-xs', l.type === '출산전후휴가' && l.monthlyPay === undefined ? 'text-red-700' : 'text-slate-500')} data-testid="leave-note">
              {l.type === '출산전후휴가' && l.monthlyPay === undefined ? '월 지급액 미입력: 계상 제외 · ' : ''}
              {LEAVE_NOTE[l.type]}
            </p>
            </div>
          ))
        )}
      </Section>

      <Section
        id="person-panel-externals"
        title="외부 참여 과제"
        action={
          <button type="button" className={cx(btn.base, btn.secondary, 'py-0.5 text-xs')} onClick={addExternal}>
            + 외부 과제
          </button>
        }
      >
        <p className="text-xs text-slate-500">다른 기관 과제 · 금액 계산 없이 참여율 합계·과제 수 검증에만 반영</p>
        {exts.map((x, i) => (
          <div key={x.id} className="space-y-1 rounded border border-slate-200 p-2">
            <div className="flex gap-1.5">
              <input aria-label="외부 과제명" placeholder="과제명" className={cx(inputCls, 'min-w-0 flex-1')} value={x.title} onChange={(e) => setExt(i, { title: e.target.value })} />
              <input aria-label="외부 기관" placeholder="기관" className={cx(inputCls, 'w-28')} value={x.organization} onChange={(e) => setExt(i, { organization: e.target.value })} />
            </div>
            <div className="flex items-center gap-1.5">
              <select aria-label="외부 과제 역할" className={inputCls} value={x.role} onChange={(e) => pickExtLead(i, e.target.value === 'PI')}>
                <option value="member">참여연구원</option>
                <option value="PI">연구책임자</option>
              </select>
              <YmInput ariaLabel="외부 과제 시작월" value={x.start} onChange={(v) => setExt(i, { start: v })} />
              <span>~</span>
              <YmInput ariaLabel="외부 과제 종료월" value={x.end} onChange={(v) => setExt(i, { end: v })} />
              <input
                aria-label="외부 과제 참여율"
                inputMode="decimal"
                className={cx(inputCls, 'w-14 text-right tabular-nums')}
                value={x.rateText}
                onChange={(e) => setExt(i, { rateText: e.target.value })}
              />
              <span className="text-xs">%</span>
              <button type="button" className="ml-auto text-xs text-red-700 hover:underline" onClick={() => setExts(exts.filter((_, j) => j !== i))}>
                삭제
              </button>
            </div>
          </div>
        ))}
      </Section>
    </SidePanel>
  );
}

function dropEstimate(r: SalaryRecord, field: EstimatedField): SalaryRecord {
  const estimated = (r.estimated ?? []).filter((f) => f !== field);
  return { ...r, estimated };
}
