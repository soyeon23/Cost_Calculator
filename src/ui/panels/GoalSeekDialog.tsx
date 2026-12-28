/**
 * 목표 금액 역산 도우미 창 (B2, D42). 계산은 engine/goalSeek.ts, 이 창은 입력과 미리보기만.
 * 입력을 바꾸면 바로 다시 계산하고, [적용]과 확인창을 거쳐야 배정에 반영한다 (자동 확정 없음).
 */
import { useMemo, useState } from 'react';
import { readDate } from '../../domain/dateInput';
import type { FundType } from '../../domain/types';
import { startDateOf, endDateOf } from '../../domain/yearMonth';
import { goalSeek, seekParticipants, type SeekMode } from '../../engine/goalSeek';
import { appStore, useApp } from '../../store';
import { thisMonth } from '../calculator/model';
import { DateTextInput, OptionalMoneyInput } from '../components/inputs';
import { navStore, useNav } from '../nav';
import { btn, cx, fmtNum, getReport, inputCls, newId } from '../util';

const pct = (bp: number) => `${(bp / 100).toFixed(2)}%`;
const MODE_LABEL: Record<SeekMode, string> = {
  designated: '지정한 사람에게 배분',
  proportional: '기존 비율대로',
  manual: '사람별 직접 지정',
};
export const RATE_BASIS_NOTE = '참여율은 실제 업무 비중으로 정하세요(고시 제65조②: 기관과 참여연구자가 협의하여 산출)';

export function GoalSeekDialog() {
  const req = useNav((s) => s.goalSeek);
  if (!req) return null;
  return <GoalSeekForm key={`${req.projectId}-${req.projectYear}`} projectId={req.projectId} projectYear={req.projectYear} target={req.target} />;
}

function GoalSeekForm(props: { projectId: string; projectYear: number; target?: number }) {
  const dataset = useApp((s) => s.dataset);
  const project = dataset.projects.find((p) => p.id === props.projectId);
  const period = project?.periods.find((p) => p.year === props.projectYear);
  const close = () => navStore.getState().openGoalSeek(undefined);
  const report = getReport(dataset);
  const yearAmount = (ft: FundType) =>
    report.ok ? report.report.cells.filter((c) => c.projectId === props.projectId && c.projectYear === props.projectYear && c.fundType === ft).reduce((s, c) => s + c.amount, 0) : 0;

  const defaultFrom = () => {
    if (!period) return '';
    const m = thisMonth();
    return startDateOf(m) > startDateOf(period.start) && startDateOf(m) <= endDateOf(period.end) ? m : period.start;
  };
  const [fromText, setFrom] = useState(defaultFrom);
  const from = readDate(fromText).ok ? fromText : ''; // 없는 날짜(2027-02-30)로는 계산하지 않음
  const [fundType, setFundType] = useState<FundType>(() => (period && seekParticipants(dataset, props.projectId, props.projectYear, 'cash', period.start).length > 0 ? 'cash' : 'inKind'));
  const [target, setTarget] = useState<number | undefined>(() => props.target ?? yearAmount(fundType));
  const [mode, setMode] = useState<SeekMode>('designated');
  const [designated, setDesignated] = useState<string[]>([]);
  const [adjust, setAdjust] = useState<string | undefined>();
  const [maxText, setMaxText] = useState<Record<string, string>>({});
  const [manualText, setManualText] = useState<Record<string, string>>({});

  const participants = useMemo(() => (period ? seekParticipants(dataset, props.projectId, props.projectYear, fundType, from) : []), [dataset, period, props.projectId, props.projectYear, fundType, from]);
  const num = (t: string | undefined) => (t !== undefined && t.trim() !== '' && Number.isFinite(Number(t)) ? Number(t) : undefined);
  const result = useMemo(() => {
    if (!period || target === undefined) return undefined;
    const maxRates = Object.fromEntries(Object.entries(maxText).flatMap(([k, v]) => (num(v) !== undefined ? [[k, num(v)!]] : [])));
    const manualRates = Object.fromEntries(Object.entries(manualText).flatMap(([k, v]) => (num(v) !== undefined ? [[k, num(v)!]] : [])));
    return goalSeek(
      dataset,
      { projectId: props.projectId, projectYear: props.projectYear, fundType, from, target, mode, designated, ...(adjust ? { adjustPersonId: adjust } : {}), maxRates, manualRates },
      () => newId('assignment'),
    );
  }, [dataset, period, props.projectId, props.projectYear, fundType, from, target, mode, designated, adjust, maxText, manualText]);

  if (!project || !period) return null;
  const byId = result?.ok ? new Map(result.people.map((p) => [p.personId, p])) : undefined;
  const adjustName = result?.ok && result.adjustPersonId ? participants.find((p) => p.personId === result.adjustPersonId)?.name : undefined;
  const yearAdjust = project.finalRateAdjust?.[props.projectYear];

  const apply = () => {
    if (!result?.ok) return;
    const changed = result.people.filter((p) => p.proposedBp !== p.currentBp).length;
    const split = result.assignments.length - dataset.assignments.length;
    const msg = [
      `참여율 ${changed}명 변경${split > 0 ? ` · 배정 ${split}건 나눔(적용 시작일·연차 끝)` : ''}`,
      `합계 ${fmtNum(result.currentTotal)}원 → ${fmtNum(result.proposedTotal)}원 (목표 ${fmtNum(result.target)}원)`,
      ...(result.clearsFinalRateAdjust ? [`${props.projectYear}차년도 끝자리 조정을 해제합니다`] : []),
      '',
      '적용할까요?',
    ].join('\n');
    if (!window.confirm(msg)) return;
    const cur = appStore.getState().dataset;
    const projects = result.clearsFinalRateAdjust
      ? cur.projects.map((p) => {
          if (p.id !== project.id || !p.finalRateAdjust) return p;
          const rest = Object.fromEntries(Object.entries(p.finalRateAdjust).filter(([k]) => Number(k) !== props.projectYear));
          const { finalRateAdjust: _drop, ...others } = p;
          return Object.keys(rest).length > 0 ? { ...others, finalRateAdjust: rest } : others;
        })
      : cur.projects;
    appStore.getState().replaceDataset({ ...cur, projects, assignments: result.assignments });
    close();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/20 py-12" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div role="dialog" aria-label="목표 금액 맞추기" className="w-[52rem] max-w-[95vw] space-y-3 rounded-2xl bg-white p-5 shadow-xl" onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="text-lg font-bold">
          목표 금액 맞추기 <span className="text-base font-normal text-slate-600">· {project.name || project.code} · {props.projectYear}차년도 ({period.start}~{period.end})</span>
        </h2>

        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-0.5 text-xs text-slate-600">
            재원
            <select aria-label="재원" className={inputCls} value={fundType} onChange={(e) => { setFundType(e.target.value as FundType); setTarget(yearAmount(e.target.value as FundType)); }}>
              <option value="cash">현금</option>
              <option value="inKind">현물</option>
            </select>
          </label>
          <label className="flex flex-col gap-0.5 text-xs text-slate-600">
            적용 시작일
            <DateTextInput ariaLabel="적용 시작일" value={fromText} onChange={setFrom} />
          </label>
          <label className="flex flex-col gap-0.5 text-xs text-slate-600">
            목표 금액 (연차 전체, 원)
            <OptionalMoneyInput ariaLabel="목표 금액" value={target} onChange={setTarget} className="w-40" />
          </label>
          <span className="pb-1.5 text-xs text-slate-500">지금 {fmtNum(yearAmount(fundType))}원 · 지난 구간 포함</span>
        </div>

        <fieldset className="flex flex-wrap gap-3 text-sm">
          <legend className="sr-only">나누는 방식</legend>
          {(Object.keys(MODE_LABEL) as SeekMode[]).map((m) => (
            <label key={m} className="flex items-center gap-1">
              <input type="radio" name="seek-mode" checked={mode === m} onChange={() => setMode(m)} />
              {MODE_LABEL[m]}
            </label>
          ))}
        </fieldset>
        {mode === 'designated' && <p className="text-[13px] font-medium text-brand-800" data-testid="same-step-note">지정 인원의 참여율을 같은 폭(%p)으로 올립니다</p>}
        {mode === 'proportional' && <p className="text-[13px] text-slate-600">모든 인원의 참여율에 같은 배율을 곱합니다</p>}

        {participants.length === 0 ? (
          <p className="text-[13px] text-slate-500">적용 기간에 이 재원으로 배정된 사람이 없음</p>
        ) : (
          <table className="w-full text-sm" data-testid="seek-people">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                {mode === 'designated' && <th className="font-normal">지정</th>}
                <th className="font-normal">이름</th>
                <th className="text-right font-normal">지금 참여율</th>
                <th className="text-right font-normal">참여율 여유</th>
                <th className="text-right font-normal">최대 참여율</th>
                {mode === 'manual' && <th className="text-right font-normal">참여율 지정</th>}
                {mode !== 'manual' && <th className="text-center font-normal">조정 인원</th>}
                <th className="text-right font-normal">제안 참여율</th>
                <th className="text-right font-normal">금액 (지금 → 제안)</th>
              </tr>
            </thead>
            <tbody>
              {participants.map((p) => {
                const r = byId?.get(p.personId);
                const canAdjust = mode === 'proportional' || designated.includes(p.personId);
                return (
                  <tr key={p.personId} className="border-t border-sage-100 tabular-nums" data-testid={`seek-row-${p.personId}`}>
                    {mode === 'designated' && (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`${p.name} 지정`}
                          checked={designated.includes(p.personId)}
                          onChange={(e) => setDesignated(e.target.checked ? [...designated, p.personId] : designated.filter((x) => x !== p.personId))}
                        />
                      </td>
                    )}
                    <td className="py-1">{p.name}</td>
                    <td className="text-right">{pct(p.currentBp)}</td>
                    <td className="text-right text-slate-600">{pct(p.headroomBp)}</td>
                    <td className="text-right">
                      <input
                        aria-label={`${p.name} 최대 참여율`}
                        inputMode="decimal"
                        placeholder="실제 업무 기준"
                        className={cx(inputCls, 'w-28 text-right')}
                        value={maxText[p.personId] ?? ''}
                        onChange={(e) => setMaxText({ ...maxText, [p.personId]: e.target.value })}
                      />
                    </td>
                    {mode === 'manual' && (
                      <td className="text-right">
                        <input
                          aria-label={`${p.name} 참여율 지정`}
                          inputMode="decimal"
                          className={cx(inputCls, 'w-20 text-right')}
                          value={manualText[p.personId] ?? String(p.currentBp / 100)}
                          onChange={(e) => setManualText({ ...manualText, [p.personId]: e.target.value })}
                        />
                      </td>
                    )}
                    {mode !== 'manual' && (
                      <td className="text-center">
                        <input
                          type="radio"
                          name="seek-adjust"
                          aria-label={`${p.name} 조정 인원`}
                          disabled={!canAdjust}
                          checked={result?.ok === true && result.adjustPersonId === p.personId}
                          onChange={() => setAdjust(p.personId)}
                        />
                      </td>
                    )}
                    <td className={cx('text-right font-semibold', r && r.proposedBp !== p.currentBp && 'text-brand-800')}>
                      {r ? pct(r.proposedBp) : '—'}
                      {r?.capped && <span className="block text-xs font-normal text-orange-800">상한</span>}
                    </td>
                    <td className="text-right">{r ? `${fmtNum(r.currentAmount)} → ${fmtNum(r.proposedAmount)}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {mode !== 'manual' && adjustName && (
          <p className="text-[13px] text-slate-600" data-testid="adjust-note">
            조정 인원: {adjustName} {result?.ok && result.defaultAdjust ? '(기본값: 여유가 가장 큰 사람)' : '(직접 지정)'} · 끝자리를 맞춥니다
          </p>
        )}

        {result && !result.ok && <p className="rounded border border-orange-300 bg-orange-50 px-2 py-1 text-[13px] text-orange-900" role="alert">{result.reason}</p>}
        {result?.ok && (
          <p className="rounded border border-sage-200 bg-sage-50 px-3 py-2 text-sm tabular-nums" data-testid="seek-summary">
            목표 {fmtNum(result.target)}원 · 제안 합계 {fmtNum(result.proposedTotal)}원 ·{' '}
            {result.residual >= 0 ? `잔액 ${fmtNum(result.residual)}원` : <span className="font-semibold text-red-700">목표 초과 {fmtNum(-result.residual)}원</span>}
          </p>
        )}
        {yearAdjust && <p className="text-[13px] text-orange-800">이 연차의 끝자리 조정(목표 {fmtNum(yearAdjust.target)}원)은 적용할 때 해제됩니다 — 구간 참여율로 목표를 맞추기 때문</p>}

        <ul className="list-disc pl-4 text-xs text-slate-500">
          <li className="font-medium text-slate-700">{RATE_BASIS_NOTE}</li>
          <li>0.01% 단위 · 목표 금액 이하 + 잔액 최소 (정확히 맞지 않는 잔액은 정상)</li>
          <li>적용 시작일 앞 구간과 다음 연차는 바꾸지 않음 (그 날에서 배정을 나눔) · 한 사람의 적용 기간 참여율은 하나</li>
          <li>참여율 여유 = 월 참여율 상한 − 다른 과제 합계(외부 과제 포함), 적용 기간 중 남은 참여율이 가장 적은 달 기준</li>
        </ul>

        <div className="flex justify-end gap-2">
          <button type="button" className={cx(btn.base, btn.secondary)} onClick={close}>
            취소
          </button>
          <button type="button" className={cx(btn.base, btn.primary)} disabled={!result?.ok} onClick={apply}>
            적용
          </button>
        </div>
      </div>
    </div>
  );
}
