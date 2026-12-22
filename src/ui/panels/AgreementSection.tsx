/**
 * 과제 패널 › 협약 기준 (B1, D41): 저장 · 목록(마지막 = 기준) · 기준 대비 연차별 비교.
 * 저장하는 값은 저장소의 데이터로 계산한 결과(패널에서 고치고 아직 '저장'하지 않은 값은 들어가지 않음).
 */
import { useState } from 'react';
import type { Project } from '../../domain/types';
import { compareAgreement, createAgreementSnapshot, PRIOR_APPROVAL, type AgreementAmounts } from '../../engine/agreement';
import { useApp } from '../../store';
import { btn, cx, fmtNum, getReport, inputCls, newId } from '../util';

const nowLocal = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const defaultLabel = (n: number) => (n === 0 ? '최초 협약' : `${n}차 변경 승인`);
const sumBy = (cells: { fundSource: string; amount: number }[], cash: boolean) =>
  cells.filter((c) => (cash ? c.fundSource !== 'inKind' : true)).reduce((s, c) => s + c.amount, 0);
const diffText = (n: number) => (n === 0 ? '' : `${n > 0 ? '+' : '−'}${fmtNum(Math.abs(n))}`);

export function AgreementSection({ project }: { project: Project }) {
  const dataset = useApp((s) => s.dataset);
  const upsertProject = useApp((s) => s.upsertProject);
  const stored = dataset.projects.find((p) => p.id === project.id) ?? project;
  const snaps = stored.agreements ?? [];
  const [label, setLabel] = useState('');
  const result = getReport(dataset);
  if (!result.ok) return null;
  const { report } = result;
  const diff = compareAgreement(stored, report.cells);

  const save = () => {
    const errors = report.issues.filter((i) => i.level === 'error' && i.projectId === stored.id).length;
    if (errors > 0 && !window.confirm(`이 과제에 오류 ${errors}건이 있는 상태로 협약 기준을 저장합니다.\n오류가 있는 달은 금액에서 빠져 있습니다. 계속할까요?`)) return;
    const snap = createAgreementSnapshot(dataset, report, stored.id, { id: newId('agreement'), label: label.trim() || defaultLabel(snaps.length), savedAt: nowLocal() });
    upsertProject({ ...stored, agreements: [...snaps, snap] });
    setLabel('');
  };
  const remove = (id: string, name: string) => {
    const isBase = snaps.at(-1)?.id === id;
    const extra = isBase && snaps.length > 1 ? `\n기준이 '${snaps.at(-2)!.label}'(으)로 바뀝니다.` : isBase ? '\n협약 기준이 없어집니다 (원래계획 금액 빈칸).' : '';
    if (window.confirm(`'${name}' 협약 기준을 삭제할까요?${extra}`)) upsertProject({ ...stored, agreements: snaps.filter((s) => s.id !== id) });
  };

  return (
    <div className="space-y-3" data-testid="agreement-section">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-0.5 text-xs text-slate-600">
          이름
          <input aria-label="협약 기준 이름" className={cx(inputCls, 'w-40')} placeholder={defaultLabel(snaps.length)} value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <button type="button" className={cx(btn.base, btn.primary)} onClick={save}>
          협약 기준으로 저장
        </button>
      </div>
      <ul className="list-disc pl-4 text-xs text-slate-500">
        <li>지금 계산된 배정·금액을 원래계획(별지 제3호서식 '원래계획 금액')으로 고정 · 여러 번 저장하면 마지막이 기준, 이전 것은 이력</li>
        <li>저장된 값 기준 — 이 패널에서 고친 내용은 '저장'을 누른 뒤 반영</li>
      </ul>

      {snaps.length === 0 ? (
        <p className="text-[13px] text-slate-500" data-testid="agreement-none">
          협약 기준 미저장 · 협약을 맺으면 저장하세요
        </p>
      ) : (
        <table className="w-full text-sm" data-testid="agreement-list">
          <thead className="text-left text-xs text-slate-500">
            <tr>
              <th className="font-normal">이름</th>
              <th className="font-normal">저장 시각</th>
              <th className="text-right font-normal">현금</th>
              <th className="text-right font-normal">합계</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {[...snaps].reverse().map((s, i) => (
              <tr key={s.id} className="border-t border-sage-100">
                <td className="py-1">
                  {s.label}
                  {i === 0 && <span className="ml-1.5 rounded-full bg-brand-100 px-1.5 text-xs font-semibold text-brand-800">기준</span>}
                  {s.errorCount && <span className="ml-1.5 text-xs text-red-700">오류 {s.errorCount}건 상태에서 저장</span>}
                </td>
                <td className="tabular-nums text-slate-600">{s.savedAt.replace('T', ' ')}</td>
                <td className="text-right tabular-nums">{fmtNum(sumBy(s.cells, true))}</td>
                <td className="text-right tabular-nums">{fmtNum(sumBy(s.cells, false))}</td>
                <td className="text-right">
                  <button type="button" className="text-xs text-slate-500 hover:text-red-700" aria-label={`${s.label} 삭제`} onClick={() => remove(s.id, s.label)}>
                    삭제
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {diff && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-slate-600">기준 대비 지금 (원)</p>
          <table className="w-full text-sm" data-testid="agreement-diff">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="font-normal">연차</th>
                <th className="text-right font-normal">현금 (기준 → 지금)</th>
                <th className="text-right font-normal">신규채용 현금</th>
                <th className="text-right font-normal">합계</th>
              </tr>
            </thead>
            <tbody>
              {diff.map((d) => {
                const cashChanged = d.base.cash !== d.current.cash;
                const newHireDown = d.current.newHire < d.base.newHire;
                return (
                  <tr key={d.projectYear} className={cx('border-t border-sage-100 align-top', (cashChanged || newHireDown) && 'bg-orange-50')} data-testid={`agreement-diff-${d.projectYear}`}>
                    <td className="py-1">
                      {d.projectYear}차년도
                      {(cashChanged || newHireDown) && <span className="block text-xs font-medium text-orange-800">{PRIOR_APPROVAL}</span>}
                    </td>
                    <Cell base={d.base} current={d.current} k="cash" warn={cashChanged} />
                    <Cell base={d.base} current={d.current} k="newHire" warn={newHireDown} />
                    <Cell base={d.base} current={d.current} k="total" warn={false} />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Cell(props: { base: AgreementAmounts; current: AgreementAmounts; k: keyof AgreementAmounts; warn: boolean }) {
  const b = props.base[props.k];
  const c = props.current[props.k];
  return (
    <td className="py-1 text-right tabular-nums">
      {b === c ? fmtNum(c) : `${fmtNum(b)} → ${fmtNum(c)}`}
      {b !== c && <span className={cx('block text-xs', props.warn ? 'font-medium text-orange-800' : 'text-slate-500')}>{diffText(c - b)}</span>}
    </td>
  );
}
