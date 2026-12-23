/** 추가 과제 여력 › 부족할 때 필요한 연봉 인상률 (A7, D56). 값은 모두 engine/raiseNeeded.ts. 참고치, 실제 데이터는 바꾸지 않는다. */
import { useMemo, useState } from 'react';
import type { CapacityScenario, Dataset } from '../../domain/types';
import type { CapacityResult } from '../../engine/capacity';
import { computeNeededRaise } from '../../engine/raiseNeeded';
import { MASK, RevealAllButton, Secret } from '../components/Secret';
import { fmtNum, fmtWon } from '../util';
import { excludedText, FUND_LABEL, impactYearTexts, NO_RAISE_TEXT, UNDECIDED_TAG } from './model';

export function NeededRaiseCard({ dataset, draft, result }: { dataset: Dataset; draft: CapacityScenario; result: CapacityResult }) {
  /** 대상에서 뺀 사람. 처음에는 추가 가능 금액이 있는 사람 모두 */
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const need = useMemo(() => {
    const chosen = new Set(result.persons.map((p) => p.personId).filter((id) => !off.has(id)));
    return computeNeededRaise(dataset, draft, result, chosen);
  }, [dataset, draft, result, off]);
  if (!need) return null;
  const toggle = (id: string) =>
    setOff((cur) => {
      const next = new Set(cur);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const excluded = excludedText(need.excluded);
  return (
    <section className="rounded-xl border border-sage-200 bg-white p-3" aria-label="필요 인상률">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">부족할 때 필요한 연봉 인상률 (참고치 · 자동으로 반영하지 않음)</h3>
        <RevealAllButton className="py-0.5 text-xs" />
      </div>
      <div className="space-y-4 text-sm">
        {need.sides.map((side) => (
          <div key={side.fund} data-testid={`raise-${side.fund}`}>
            <p>
              <span className="font-medium">{FUND_LABEL[side.fund]}</span> 부족 {fmtWon(side.shortage)} →{' '}
              {side.rate !== undefined ? (
                <>
                  필요 인상률 <strong className="text-base">{side.rate.toFixed(2)}%</strong> (인상 후 가능액 {fmtWon(side.after!)})
                </>
              ) : (
                <span className="text-orange-700">{NO_RAISE_TEXT}</span>
              )}
              {side.undecided > 0 && <span className="text-[13px] text-slate-500"> · 참여율 {UNDECIDED_TAG} {side.undecided}명 (0%로 보고 계산)</span>}
            </p>
            {side.candidates.length > 0 && (
              <table className="mt-1 w-full tabular-nums">
                <thead className="text-[13px] text-slate-500">
                  <tr>
                    <th className="text-left font-medium">인상 대상</th>
                    <th className="text-right font-medium">현재 연봉 → 인상 후 연봉</th>
                    <th className="text-right font-medium">인상액</th>
                    <th className="text-right font-medium">추가 가능 금액</th>
                  </tr>
                </thead>
                <tbody>
                  {side.candidates.map((c) => {
                    const p = side.persons.find((x) => x.personId === c.personId);
                    return (
                      <tr key={c.personId} className="border-t border-sage-100" data-testid={`raise-person-${c.personId}`}>
                        <td className="py-0.5">
                          <label className="flex items-center gap-1.5">
                            <input type="checkbox" aria-label={`${c.name} 인상 대상`} checked={!off.has(c.personId)} onChange={() => toggle(c.personId)} />
                            {c.name}
                          </label>
                        </td>
                        <td className="text-right">{p ? <Secret text={`${fmtNum(p.salaryBefore)} → ${fmtNum(p.salaryAfter)}`} maskedText={`${MASK} → ${MASK}`} label={`${c.name} 연봉`} /> : '-'}</td>
                        <td className="text-right">{p ? <Secret text={`+${fmtNum(p.salaryAfter - p.salaryBefore)}`} label={`${c.name} 인상액`} /> : '-'}</td>
                        <td className="text-right">{p ? `${fmtNum(p.amountBefore)} → ${fmtNum(p.amountAfter)}` : '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        ))}
        {need.noEffect.length > 0 && (
          <p className="text-slate-600" data-testid="raise-no-effect">
            인상해도 추가 가능 금액 없음: {need.noEffect.map((p) => p.name).join(', ')}
          </p>
        )}
        {excluded && (
          <p className="text-orange-700" data-testid="raise-excluded">
            계산에서 뺀 인원: {excluded}
          </p>
        )}
        {need.sides.some((s) => s.rate !== undefined) && (
          <div data-testid="raise-existing">
            <p className="font-medium">기존 과제 영향 (같은 인상률을 {result.months[0]}부터 적용)</p>
            {need.existing.length === 0 ? (
              <p className="text-slate-500">계상액이 늘어나는 기존 과제 없음</p>
            ) : (
              <ul className="mt-1 space-y-0.5">
                {need.existing.map((e) => (
                  <li key={e.projectId}>
                    {e.name} <span className="tabular-nums">+{fmtWon(e.after - e.before)}</span>
                    {impactYearTexts(e).map((t) => (
                      <span key={t.text} className={t.over ? 'text-orange-700' : 'text-slate-500'}>
                        {' · '}
                        {t.text}
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
