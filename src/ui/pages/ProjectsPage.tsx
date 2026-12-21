import { useEffect, useState } from 'react';
import type { Project, ProjectPeriod, ProjectType } from '../../domain/types';
import { projectSchema } from '../../domain/schema';
import { indexToYm, isYearMonth, ymToIndex } from '../../domain/yearMonth';
import { useApp } from '../../store';
import { ErrorList, Field, OptionalMoneyInput } from '../components/inputs';
import { btn, cx, fmtNum, inputCls, newId } from '../util';
import { zodMessages } from '../zodMessages';
import { focusRing, scrollToElement, useNav } from '../nav';

const FIELD_LABELS: Record<string, string> = {
  code: '과제번호',
  name: '과제명',
  agency: '전담기관',
  periods: '연차',
  start: '시작월',
  end: '종료월',
  rulePresetId: '적용 프리셋',
  laborCostCapByYear: '연차별 한도',
  laborCostCap: '전체 기간 한도',
  cashRatioMin: '현금 최소 비율',
  projectType: '과제 유형',
};

const PROJECT_TYPE_LABEL: Record<ProjectType, string> = { rnd: 'R&D', voucher: '바우처', other: '기타' };

interface PeriodRow extends ProjectPeriod {
  cap: number | undefined;
}

interface Draft {
  project: Project;
  rows: PeriodRow[];
  cashRatioText: string;
}

function toDraft(p: Project): Draft {
  return {
    project: p,
    rows: [...p.periods]
      .sort((a, b) => a.year - b.year)
      .map((period) => ({ ...period, cap: p.laborCostCapByYear?.[period.year] })),
    cashRatioText: p.cashRatioMin === undefined ? '' : String(p.cashRatioMin),
  };
}

function newProject(presetId: string): Project {
  const now = new Date();
  const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return {
    id: newId('project'),
    code: '',
    name: '',
    agency: '',
    periods: [{ year: 1, start, end: indexToYm(ymToIndex(start) + 11) }],
    rulePresetId: presetId,
    projectType: 'rnd',
    countsTowardLimit: true,
  };
}

/** 스키마 외 연차 구성 검사: 연차 1부터 연속, 기간이 앞 연차 뒤에 오도록 */
function periodErrors(rows: PeriodRow[]): string[] {
  const errs: string[] = [];
  if (rows.length === 0) errs.push('연차: 1개 이상 필요');
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    if (prev && isYearMonth(r.start) && isYearMonth(prev.end) && ymToIndex(r.start) <= ymToIndex(prev.end)) {
      errs.push(`${r.year}차년도: 시작월이 ${prev.year}차년도 종료월(${prev.end})보다 뒤여야 함`);
    }
  });
  return errs;
}

export function ProjectsPage() {
  const projects = useApp((s) => s.dataset.projects);
  const presets = useApp((s) => s.dataset.presets);
  const assignments = useApp((s) => s.dataset.assignments);
  const upsertProject = useApp((s) => s.upsertProject);
  const deleteProject = useApp((s) => s.deleteProject);
  const [draft, setDraft] = useState<Project | null>(null);
  const focus = useNav((s) => s.focus);
  const focusedId = focus?.kind === 'project' ? focus.id : undefined;

  // 검증 목록에서 이동: 편집 중이 아니면 해당 과제 수정 폼을 연다
  useEffect(() => {
    if (focus?.kind !== 'project') return;
    const p = projects.find((x) => x.id === focus.id);
    if (p && draft === null) {
      setDraft(structuredClone(p));
      scrollToElement('project-form');
    } else scrollToElement(`project-row-${focus.id}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.seq]);

  const remove = (p: Project) => {
    const n = assignments.filter((a) => a.projectId === p.id).length;
    const extra = n > 0 ? `\n이 과제의 참여 배정 ${n}건도 함께 삭제됩니다.` : '';
    if (window.confirm(`'${p.name || p.code || '이름 없음'}' 과제를 삭제할까요?${extra}`)) {
      deleteProject(p.id);
      if (draft?.id === p.id) setDraft(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">과제</h2>
        <button
          className={cx(btn.base, btn.primary)}
          onClick={() => setDraft(newProject(presets[0]?.id ?? 'default'))}
          disabled={draft !== null}
        >
          + 과제 추가
        </button>
      </div>

      {projects.length === 0 && !draft ? (
        <p className="rounded-md border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          등록된 과제 없음 · '과제 추가' 또는 상단의 '예시 데이터 불러오기'로 시작
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-2">과제번호</th>
                <th className="px-3 py-2">과제명</th>
                <th className="px-3 py-2">전담기관</th>
                <th className="px-3 py-2">유형</th>
                <th className="px-3 py-2">전체 기간</th>
                <th className="px-3 py-2">연차별 인건비 한도</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => {
                const sorted = [...p.periods].sort((a, b) => a.year - b.year);
                return (
                  <tr
                    key={p.id}
                    id={`project-row-${p.id}`}
                    className={cx('border-t border-slate-100 align-top', draft?.id === p.id && 'bg-blue-50', focusedId === p.id && focusRing)}
                  >
                    <td className="px-3 py-2 tabular-nums">{p.code}</td>
                    <td className="px-3 py-2 font-medium">{p.name}</td>
                    <td className="px-3 py-2">{p.agency}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {PROJECT_TYPE_LABEL[p.projectType]}
                      <div className={cx('text-xs', p.countsTowardLimit ? 'text-slate-500' : 'text-amber-700')}>
                        3책5공 {p.countsTowardLimit ? '산입' : '미산입'}
                      </div>
                    </td>
                    <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                      {sorted[0]?.start} ~ {sorted.at(-1)?.end} ({sorted.length}개 연차)
                    </td>
                    <td className="px-3 py-2 tabular-nums">
                      {sorted.map((period) => {
                        const cap = p.laborCostCapByYear?.[period.year];
                        return (
                          <div key={period.year}>
                            {period.year}차년도:{' '}
                            {cap === undefined ? <span className="text-amber-700">미입력</span> : `${fmtNum(cap)}원`}
                          </div>
                        );
                      })}
                    </td>
                    <td className="space-x-2 px-3 py-2 text-right whitespace-nowrap">
                      <button className={btn.link} onClick={() => setDraft(structuredClone(p))} disabled={draft !== null}>
                        수정
                      </button>
                      <button className="text-sm text-red-700 hover:underline" onClick={() => remove(p)}>
                        삭제
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {draft && (
        <ProjectForm
          key={draft.id}
          initial={draft}
          presetIds={presets.map((x) => ({ id: x.id, label: x.label }))}
          isNew={!projects.some((p) => p.id === draft.id)}
          onCancel={() => setDraft(null)}
          onSave={(p) => {
            upsertProject(p);
            setDraft(null);
          }}
        />
      )}
    </div>
  );
}

function ProjectForm(props: {
  initial: Project;
  presetIds: { id: string; label: string }[];
  isNew: boolean;
  onSave: (p: Project) => void;
  onCancel: () => void;
}) {
  const [d, setD] = useState<Draft>(() => toDraft(props.initial));
  const [errors, setErrors] = useState<string[]>([]);
  const p = d.project;
  const setProject = (patch: Partial<Project>) => setD({ ...d, project: { ...p, ...patch } });
  const setRow = (i: number, patch: Partial<PeriodRow>) =>
    setD({ ...d, rows: d.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  const addRow = () => {
    const last = d.rows.at(-1);
    const start = last && isYearMonth(last.end) ? indexToYm(ymToIndex(last.end) + 1) : p.periods[0]?.start ?? '';
    const end = isYearMonth(start) ? indexToYm(ymToIndex(start) + 11) : '';
    setD({ ...d, rows: [...d.rows, { year: d.rows.length + 1, start, end, cap: undefined }] });
  };

  const save = () => {
    const errs: string[] = [];
    if (p.name.trim() === '') errs.push('과제명: 입력 필요');
    errs.push(...periodErrors(d.rows));

    let cashRatioMin: number | undefined;
    if (d.cashRatioText.trim() !== '') {
      cashRatioMin = Number(d.cashRatioText);
      if (!Number.isFinite(cashRatioMin)) errs.push('현금 최소 비율: 숫자여야 함');
    }
    const caps: Record<number, number> = {};
    for (const r of d.rows) if (r.cap !== undefined) caps[r.year] = r.cap;

    const candidate: Project = {
      id: p.id,
      code: p.code.trim(),
      name: p.name.trim(),
      agency: p.agency.trim(),
      periods: d.rows.map(({ year, start, end }) => ({ year, start, end })),
      rulePresetId: p.rulePresetId,
      projectType: p.projectType,
      countsTowardLimit: p.countsTowardLimit,
      ...(Object.keys(caps).length > 0 ? { laborCostCapByYear: caps } : {}),
      ...(p.laborCostCap !== undefined ? { laborCostCap: p.laborCostCap } : {}),
      ...(cashRatioMin !== undefined && Number.isFinite(cashRatioMin) ? { cashRatioMin } : {}),
    };
    const result = projectSchema.safeParse(candidate);
    if (!result.success) errs.push(...zodMessages(result.error, FIELD_LABELS));
    if (errs.length > 0) return setErrors([...new Set(errs)]);
    props.onSave(result.data!);
  };

  return (
    <section id="project-form" className="space-y-4 rounded-md border border-blue-200 bg-white p-4">
      <h3 className="font-semibold">{props.isNew ? '과제 추가' : '과제 수정'}</h3>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Field label="과제번호">
          <input className={inputCls} value={p.code} onChange={(e) => setProject({ code: e.target.value })} />
        </Field>
        <Field label="과제명">
          <input className={inputCls} value={p.name} onChange={(e) => setProject({ name: e.target.value })} />
        </Field>
        <Field label="전담기관">
          <input className={inputCls} value={p.agency} onChange={(e) => setProject({ agency: e.target.value })} />
        </Field>
        <Field label="과제 유형">
          <select
            className={inputCls}
            value={p.projectType}
            onChange={(e) => setProject({ projectType: e.target.value as ProjectType })}
          >
            {(Object.keys(PROJECT_TYPE_LABEL) as ProjectType[]).map((t) => (
              <option key={t} value={t}>
                {PROJECT_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="3책5공 산입" hint="해제 시 동시수행·책임자 과제 수에서 제외 (참여율 합계에는 포함) · 해당 여부는 지침 확인">
          <label className="flex items-center gap-2 py-1">
            <input
              type="checkbox"
              checked={p.countsTowardLimit}
              onChange={(e) => setProject({ countsTowardLimit: e.target.checked })}
            />
            과제 수 산정에 포함
          </label>
        </Field>
        <Field label="적용 프리셋" hint="기본 프리셋 1개 제공 · 수치는 설정 화면에서 확인">
          <select className={inputCls} value={p.rulePresetId} onChange={(e) => setProject({ rulePresetId: e.target.value })}>
            {props.presetIds.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="현금 최소 비율 (%, 선택)" hint="비우면 검증 안 함">
          <input
            inputMode="decimal"
            className={inputCls}
            placeholder="미입력"
            value={d.cashRatioText}
            onChange={(e) => setD({ ...d, cashRatioText: e.target.value })}
          />
        </Field>
        <Field label="전체 기간 인건비 한도 (원, 선택)" hint="비우면 검증 안 함">
          <OptionalMoneyInput value={p.laborCostCap} onChange={(v) => setProject({ laborCostCap: v })} />
        </Field>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="font-medium">연차별 기간 · 인건비 한도</h4>
          <div className="space-x-2">
            <button type="button" className={cx(btn.base, btn.secondary)} onClick={addRow}>
              + 연차 추가
            </button>
            <button
              type="button"
              className={cx(btn.base, btn.secondary)}
              disabled={d.rows.length <= 1}
              onClick={() => setD({ ...d, rows: d.rows.slice(0, -1) })}
            >
              마지막 연차 삭제
            </button>
          </div>
        </div>
        <table className="text-sm">
          <thead className="text-left text-slate-600">
            <tr>
              <th className="px-2 py-1">연차</th>
              <th className="px-2 py-1">시작월</th>
              <th className="px-2 py-1">종료월</th>
              <th className="px-2 py-1">인건비 한도 (원, 선택)</th>
            </tr>
          </thead>
          <tbody>
            {d.rows.map((r, i) => (
              <tr key={r.year} className="border-t border-slate-100">
                <td className="px-2 py-2 font-medium">{r.year}차년도</td>
                <td className="px-2 py-2">
                  <input
                    type="month"
                    aria-label={`${r.year}차년도 시작월`}
                    className={inputCls}
                    value={r.start}
                    onChange={(e) => setRow(i, { start: e.target.value })}
                  />
                </td>
                <td className="px-2 py-2">
                  <input
                    type="month"
                    aria-label={`${r.year}차년도 종료월`}
                    className={inputCls}
                    value={r.end}
                    onChange={(e) => setRow(i, { end: e.target.value })}
                  />
                </td>
                <td className="px-2 py-2">
                  <OptionalMoneyInput
                    ariaLabel={`${r.year}차년도 인건비 한도`}
                    value={r.cap}
                    onChange={(v) => setRow(i, { cap: v })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-slate-500">한도를 비운 연차는 '연차 인건비 한도 미입력'(참고)으로 표시</p>
      </div>

      <ErrorList errors={errors} />
      <div className="flex gap-2">
        <button className={cx(btn.base, btn.primary)} onClick={save}>
          저장
        </button>
        <button className={cx(btn.base, btn.secondary)} onClick={props.onCancel}>
          취소
        </button>
      </div>
    </section>
  );
}
