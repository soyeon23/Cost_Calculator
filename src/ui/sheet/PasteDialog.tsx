/** 붙여넣기 미리보기 (수정 묶음 3, D62): 바뀌는 칸·새로 만들 사람·못 읽은 값을 보고 [반영]을 눌러야 저장된다 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Dataset, Project } from '../../domain/types';
import { useSettlement } from '../../store';
import { thisMonth } from '../calculator/model';
import { MASK, Secret } from '../components/Secret';
import { parseClipboard } from '../people/model';
import { btn, cx, newId } from '../util';
import { fullRange } from '../calculator/tags';
import { MissingProjects } from './MissingProjects';
import { rateColumn, type SheetCol } from './model';
import { aliasKey, planPaste, type PastePlan, type RatioMode } from './paste';
import type { SalaryOnly } from './salaryPaste';

/** 연봉만 수정 (D90). 무엇이 바뀌는지 확인하는 자리라 연봉을 가린 상태여도 금액을 보임. 창을 닫으면 화면은 가린 그대로 */
function SalaryPreview({ plan, info }: { plan: PastePlan; info: SalaryOnly }) {
  return (
    <>
      <p data-testid="paste-summary" className="font-medium">
        연봉만 수정 · 바뀌는 사람 {plan.changes.length}명
        <span className="font-normal text-slate-600">
          {' '}
          · 변경 없음 {info.unchanged}명{info.kept > 0 && ` · 빈칸 → 유지 ${info.kept}명`}
        </span>
        {info.notFound.length > 0 && <span className="text-orange-700"> · 찾을 수 없음 {info.notFound.length}명</span>}
      </p>
      <p className="text-[13px] text-slate-600">참여율·지급구분 등은 그대로 · 이 창에서만 금액을 보이고 닫으면 다시 가림</p>
      {plan.changes.length > 0 && (
        <div className="max-h-64 overflow-auto rounded-lg border border-sage-200">
          <table className="w-full text-[13px]" data-testid="paste-changes" aria-label="바뀌는 연봉">
            <thead className="sticky top-0 bg-sage-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-1 font-normal">이름</th>
                <th className="px-3 py-1 font-normal">이전 → 새 연봉</th>
                <th className="px-3 py-1 font-normal">적용</th>
              </tr>
            </thead>
            <tbody>
              {plan.changes.map((c) => (
                <tr key={c.person} className="border-t border-sage-100">
                  <td className="px-3 py-1">{c.person}</td>
                  <td className={cx('px-3 py-1 whitespace-nowrap tabular-nums', c.down && 'font-semibold text-orange-700')}>
                    {c.from || '미입력'} → {c.to}
                    {c.down && ' (내림)'}
                  </td>
                  <td className="px-3 py-1 text-slate-600">{c.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {info.notFound.length > 0 && (
        <p data-testid="paste-not-found" className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-[13px] text-orange-800">
          찾을 수 없음: {info.notFound.join(', ')} · 반영하지 않음 <span className="text-slate-600">(새로 넣으려면 표 맨 아래 '+ 사람 추가' 칸에 붙여넣기)</span>
        </p>
      )}
    </>
  );
}

export function PasteDialog(props: {
  dataset: Dataset;
  cols: readonly SheetCol[];
  /** 칸에 바로 붙여넣은 글자. 없으면 붙여넣을 자리를 먼저 보임 */
  text?: string;
  at?: { col: number; personId?: string };
  colsWithAnnual?: readonly SheetCol[];
  onApply: (plan: PastePlan) => void;
  onClose: () => void;
}) {
  const { dataset, cols, at, colsWithAnnual, onClose } = props;
  const [text, setText] = useState(props.text);
  const [mode, setMode] = useState<RatioMode>('ratio');
  const [overwrite, setOverwrite] = useState(false);
  /** 여기서 만든 과제. [반영]을 눌러야 함께 저장된다 */
  const [drafts, setDrafts] = useState<Project[]>([]);
  const [aliases, setAliases] = useState<Record<string, string>>({});
  const ref = useRef<HTMLDivElement>(null);
  const settlement = useSettlement();
  const plans = useMemo(() => {
    if (text === undefined) return undefined;
    const withDrafts = (d: Dataset): Dataset => (drafts.length > 0 ? { ...d, projects: [...d.projects, ...drafts] } : d);
    const make = (all: boolean): PastePlan => {
      const p = planPaste(withDrafts(dataset), { cells: parseClipboard(text), cols, at, colsWithAnnual, mode, overwrite: all, aliases, settlement, ym: thisMonth(), newId: () => newId('id') });
      return { ...p, apply: (now) => p.apply(withDrafts(now)) };
    };
    const base = make(false);
    // 목록은 선택을 켜도 그대로 보여 준다 (무엇이 바뀌는지 알 수 있게)
    return { held: base.held, plan: overwrite && base.held.length > 0 ? make(true) : base };
  }, [dataset, cols, text, at, colsWithAnnual, mode, overwrite, settlement, drafts, aliases]);
  const plan = plans?.plan;
  const held = plans?.held ?? [];
  useEffect(() => ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), [text]);
  const checks = plan?.changes.filter((c) => c.check).length ?? 0;
  const empty = !plan || (plan.changes.length === 0 && plan.newPeople.length === 0 && drafts.length === 0);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/20 py-12" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label="붙여넣기 미리보기" className="w-[46rem] max-w-[95vw] space-y-3 rounded-2xl bg-white p-5 text-sm shadow-xl" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <h2 className="text-lg font-bold">붙여넣기 미리보기</h2>
        {!plan ? (
          <>
            <textarea
              data-autofocus
              aria-label="엑셀에서 복사한 내용"
              placeholder="여기를 누르고 Ctrl+V"
              className="h-24 w-full rounded-md border border-dashed border-sage-300 p-3 focus:border-brand-500 focus:outline-none"
              value=""
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                e.preventDefault();
                setText(e.clipboardData.getData('text/plain'));
              }}
            />
            <ul className="list-disc pl-5 text-[13px] text-slate-600">
              <li>회사 시트를 머리글까지 복사 · 이름, 과제명(또는 과제번호) 열을 이름으로 맞춤 · 연봉, 직급, 입사일, 퇴사일, 연구 인력(O/X, 선택)도 읽음</li>
              <li>연봉만 고칠 때: 이름·연봉 열만 복사(선택: '적용 시작 월' 열, YYYY-MM) · 참여율 등은 그대로</li>
              <li>지급구분(현금/현물) 열은 옆 과제에 붙임 · 과제명 아래 '지급구분 · 참여율' 두 줄 머리글도 읽음</li>
              <li>이름 열이 꼭 있어야 함 · 머리글이 없으면 표에 보이는 순서: {(colsWithAnnual ?? cols).map((c) => c.label).join(' · ')}</li>
              <li>표의 칸을 고르고 Ctrl+V를 눌러도 됨 (첫 열은 이름, 나머지는 그 칸부터)</li>
            </ul>
          </>
        ) : plan.needsName ? (
          <div role="alert" className="space-y-1 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2">
            <p className="font-semibold text-orange-800">이름 열이 필요합니다</p>
            <p className="text-[13px] text-slate-700">표는 정렬할 수 있어 줄 순서로는 사람을 맞추지 않음 · 엑셀에서 이름 열까지 함께 복사하세요</p>
            <button type="button" data-autofocus className={btn.link} onClick={() => setText(undefined)}>
              다시 붙여넣기
            </button>
          </div>
        ) : (
          <>
            {plan.missing.length > 0 && (
              <MissingProjects
                missing={plan.missing}
                presetId={dataset.presets[0]?.id ?? 'default'}
                onCreate={(p) => setDrafts((x) => [...x, p])}
                onPick={(name, id) => setAliases((x) => ({ ...x, [aliasKey(name)]: id }))}
              />
            )}
            {drafts.length > 0 && (
              <ul data-testid="paste-drafts" className="space-y-1 rounded-lg border border-sage-200 bg-sage-50 px-3 py-2 text-[13px]">
                {drafts.map((p) => (
                  <li key={p.id}>
                    새 과제: <span className="font-medium">{p.name}</span> · {fullRange(rateColumn(p, '').span!)} · {p.countsTowardLimit ? '3책5공 산입' : '3책5공 미산입'} · [반영]을 누르면 함께 저장{' '}
                    <button type="button" className={btn.link} aria-label={`${p.name} 만들기 취소`} onClick={() => setDrafts((x) => x.filter((y) => y.id !== p.id))}>
                      만들기 취소
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {plan.salaryOnly ? (
              <SalaryPreview plan={plan} info={plan.salaryOnly} />
            ) : (
            <p data-testid="paste-summary" className="font-medium">
              바뀌는 칸 {plan.changes.length} · 새로 만들 사람 {plan.newPeople.length}명 · 못 읽은 값 {plan.problems.length}
              {plan.held.length > 0 && <span className="text-orange-700"> · 바꾸지 않는 칸 {plan.held.length}</span>}
              {checks > 0 &&<span className="text-orange-700"> · 확인 필요 {checks}</span>}
              {plan.kept > 0 && <span className="font-normal text-slate-600"> · 빈칸 {plan.kept}개는 기존 값 유지</span>}
            </p>
            )}
            {plan.newPeople.length > 0 && <p className="text-[13px] text-slate-700">새 사람: {plan.newPeople.join(', ')}</p>}
            {plan.ratioChoice && (
              <fieldset className="flex flex-wrap items-center gap-4 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-[13px]">
                <legend className="sr-only">참여율 숫자 읽기</legend>
                <span>참여율 숫자가 모두 0~1 사이:</span>
                {(
                  [
                    ['ratio', '비율로 읽기 (0.51 → 51%)'],
                    ['asis', '그대로 읽기 (0.51 → 0.51%)'],
                  ] as const
                ).map(([m, label]) => (
                  <label key={m} className="flex items-center gap-1">
                    <input type="radio" name="ratio-mode" checked={mode === m} onChange={() => setMode(m)} />
                    {label}
                  </label>
                ))}
              </fieldset>
            )}
            {plan.changes.length > 0 && !plan.salaryOnly && (
              <div className="max-h-64 overflow-auto rounded-lg border border-sage-200">
                <table className="w-full text-[13px]" data-testid="paste-changes">
                  <thead className="sticky top-0 bg-sage-50 text-left text-slate-600">
                    <tr>
                      <th className="px-3 py-1 font-normal">이름</th>
                      <th className="px-3 py-1 font-normal">열</th>
                      <th className="px-3 py-1 font-normal">지금 → 붙여넣은 뒤</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.changes.map((c, i) => (
                      <tr key={i} className="border-t border-sage-100">
                        <td className="px-3 py-1">{c.person}</td>
                        <td className="px-3 py-1">{c.column}</td>
                        <td className="px-3 py-1 tabular-nums">
                          {c.secret ? <Secret text={`${c.from || '미입력'} → ${c.to}`} maskedText={`${c.from ? MASK : '미입력'} → ${MASK}`} label={`${c.person} 연봉`} /> : `${c.from || '-'} → ${c.to}`}
                          {c.check && <span className="ml-2 rounded bg-orange-100 px-1 text-orange-800">확인 필요 · {c.check}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {held.length > 0 && (
              <div className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-[13px]">
                <label className="flex items-center gap-1.5 font-medium">
                  <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
                  전체 기간 값으로 바꾸기
                </label>
                <p className="mb-2 text-slate-600">켜면 아래 {held.length}칸의 기간별 배정을 지우고, 붙여넣은 값 하나(과제 기간 중 재직 기간)로 바꿈</p>
                <div className="max-h-48 overflow-auto rounded border border-orange-200 bg-white">
                  <table className="w-full" data-testid="paste-held" aria-label="바꾸지 않는 칸">
                    <caption className="px-3 py-1 text-left font-medium text-orange-800">{overwrite ? '전체 기간 값으로 바꾸는 칸' : '바꾸지 않는 칸'}</caption>
                    <thead className="bg-sage-50 text-left text-slate-600">
                      <tr>
                        {['이름', '과제', '지금 값', '붙여넣을 값', '이유'].map((h) => (
                          <th key={h} className="px-3 py-1 font-normal whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {held.map((h, i) => (
                        <tr key={i} className="border-t border-sage-100">
                          <td className="px-3 py-1 whitespace-nowrap">{h.person}</td>
                          <td className="px-3 py-1">{h.column}</td>
                          <td className="px-3 py-1 tabular-nums">{h.now}</td>
                          <td className="px-3 py-1 tabular-nums">{h.to}</td>
                          <td className="px-3 py-1 text-slate-600">{h.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {plan.problems.length > 0 && (
              <div className="max-h-40 overflow-auto rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">
                <p className="font-medium">넣을 수 없는 값</p>
                <ul data-testid="paste-problems" className="list-disc pl-5">
                  {plan.problems.map((x, i) => (
                    <li key={i}>
                      {x.line}번째 줄 · {x.column} {x.text && <>'{x.secret ? <Secret text={x.text} label={`${x.line}번째 줄 값`} /> : x.text}'</>} · {x.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {empty && <p className="text-[13px] text-slate-600">바뀌는 값이 없음</p>}
          </>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={cx(btn.base, btn.secondary)} onClick={onClose}>
            취소
          </button>
          {plan && !plan.needsName && (
            <button type="button" data-autofocus disabled={empty} className={cx(btn.base, btn.primary)} onClick={() => props.onApply(plan)}>
              반영
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
