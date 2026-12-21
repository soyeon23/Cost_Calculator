/**
 * 결과 계상표: 과제 → 연차 → 인원.
 * 모든 금액·합계는 computeReport가 돌려준 값을 그대로 표시한다 (화면에서 다시 더하지 않음).
 */
import type { ReactNode } from 'react';
import type { ExcludeReason, ExcludedMonth } from '../../engine/cost';
import type { CostSummary } from '../../engine/aggregate';
import { useApp } from '../../store';
import { navStore } from '../nav';
import { btn, cx, EXCLUDE_LABEL, fmtNum, getReport } from '../util';

/** 제외 달 요약: "계상 제외 3개월 (휴직 2, 퇴사 후 1)" */
function excludedNote(list: readonly ExcludedMonth[]): string {
  const counts = new Map<ExcludeReason, number>();
  for (const e of list) counts.set(e.reason, (counts.get(e.reason) ?? 0) + 1);
  const parts = [...counts].map(([r, n]) => `${EXCLUDE_LABEL[r]} ${n}`);
  return `계상 제외 ${list.length}개월 (${parts.join(', ')})`;
}

function Amounts({ s, strong }: { s: CostSummary; strong?: boolean }) {
  const cls = cx('px-3 py-1.5 text-right tabular-nums', strong && 'font-semibold');
  return (
    <>
      <td className={cls}>{fmtNum(s.cash)}</td>
      <td className={cls}>{fmtNum(s.inKind)}</td>
      <td className={cx(cls, 'font-medium')}>{fmtNum(s.total)}</td>
    </>
  );
}

function NoAmounts() {
  return (
    <>
      {[0, 1, 2].map((k) => (
        <td key={k} className="px-3 py-1.5 text-right text-slate-400">
          —
        </td>
      ))}
    </>
  );
}

export function ResultsPage() {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);
  const personName = new Map(dataset.persons.map((p) => [p.id, p.name]));

  if (!result.ok) return <p className="text-red-700">계산 오류: {result.message}</p>;
  const r = result.report;

  const goIssues = () => navStore.getState().go('issues', undefined, { issueLevel: 'error' });

  let body: ReactNode;
  if (dataset.projects.length === 0) {
    body = (
      <p className="rounded-md border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
        등록된 과제 없음
      </p>
    );
  } else {
    body = (
      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <caption className="px-3 py-2 text-left text-sm font-medium text-slate-700">
            과제별·연차별·인원별 인건비 계상액 (원)
            {!r.isComplete && (
              <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">미완성</span>
            )}
          </caption>
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-3 py-2 text-left">과제 / 연차 / 인원</th>
              <th className="px-3 py-2 text-right">현금</th>
              <th className="px-3 py-2 text-right">현물</th>
              <th className="px-3 py-2 text-right">합계</th>
              <th className="px-3 py-2 text-left">비고</th>
            </tr>
          </thead>
          {r.projects.map((pr) => {
            const project = dataset.projects.find((p) => p.id === pr.projectId)!;
            const excludedHere = r.excluded.filter((e) => e.projectId === pr.projectId);
            const outOfPeriod = excludedHere.filter((e) => e.projectYear === undefined);
            return (
              <tbody key={pr.projectId} className="border-t-2 border-slate-300">
                <tr className="bg-slate-100">
                  <th colSpan={5} className="px-3 py-2 text-left">
                    {project.name || '(과제명 없음)'}
                    <span className="ml-2 text-xs font-normal text-slate-500">{project.code}</span>
                  </th>
                </tr>
                {pr.byYear.map((y) => {
                  const period = project.periods.find((p) => p.year === y.projectYear);
                  const exYear = excludedHere.filter((e) => e.projectYear === y.projectYear);
                  const exByPerson = new Map<string, ExcludedMonth[]>();
                  for (const e of exYear) exByPerson.set(e.personId, [...(exByPerson.get(e.personId) ?? []), e]);
                  const listed = new Set(y.byPerson.map((b) => b.personId));
                  const onlyExcluded = [...exByPerson.keys()].filter((id) => !listed.has(id));
                  return [
                    <tr key={`y${y.projectYear}`} className="border-t border-slate-200">
                      <th colSpan={5} className="px-3 py-1.5 pl-6 text-left font-medium text-slate-700">
                        {y.projectYear}차년도
                        <span className="ml-2 text-xs font-normal text-slate-500 tabular-nums">
                          {period?.start} ~ {period?.end}
                        </span>
                      </th>
                    </tr>,
                    ...y.byPerson.map((b) => {
                      const ex = exByPerson.get(b.personId);
                      return (
                        <tr key={`y${y.projectYear}-${b.personId}`} className={cx('border-t border-slate-100', ex && 'bg-red-50/60')}>
                          <td className="px-3 py-1.5 pl-10">{personName.get(b.personId) ?? b.personId}</td>
                          <Amounts s={b.total} />
                          <td className="px-3 py-1.5 text-xs text-red-700">{ex && excludedNote(ex)}</td>
                        </tr>
                      );
                    }),
                    ...onlyExcluded.map((pid) => (
                      <tr key={`y${y.projectYear}-${pid}-ex`} className="border-t border-slate-100 bg-red-50/60">
                        <td className="px-3 py-1.5 pl-10">{personName.get(pid) ?? pid}</td>
                        <NoAmounts />
                        <td className="px-3 py-1.5 text-xs text-red-700">{excludedNote(exByPerson.get(pid)!)} · 계상액 없음</td>
                      </tr>
                    )),
                    <tr key={`y${y.projectYear}-sub`} className="border-t border-slate-200 bg-slate-50">
                      <td className="px-3 py-1.5 pl-6 font-medium">{y.projectYear}차년도 소계</td>
                      <Amounts s={y.total} strong />
                      <td />
                    </tr>,
                  ];
                })}
                {outOfPeriod.length > 0 && (
                  <tr className="border-t border-slate-100 bg-red-50/60">
                    <td colSpan={5} className="px-3 py-1.5 pl-6 text-xs text-red-700">
                      과제 기간 밖 배정 (연차 없음, 계상 제외):{' '}
                      {[...new Set(outOfPeriod.map((e) => e.personId))]
                        .map((pid) => `${personName.get(pid)} ${outOfPeriod.filter((e) => e.personId === pid).length}개월`)
                        .join(', ')}
                    </td>
                  </tr>
                )}
                <tr className="border-t border-slate-300 bg-slate-100">
                  <td className="px-3 py-2 font-semibold">과제 합계{!r.isComplete && ' (미완성)'}</td>
                  <Amounts s={pr.total} strong />
                  <td />
                </tr>
              </tbody>
            );
          })}
          <tfoot className="border-t-2 border-slate-400 bg-slate-200">
            <tr>
              <td className="px-3 py-2 font-bold">전체 합계{!r.isComplete && ' (미완성)'}</td>
              <Amounts s={r.total} strong />
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">결과 계상표</h2>
      {!r.isComplete && (
        <div
          role="alert"
          className="sticky top-[37px] z-20 flex flex-wrap items-center gap-3 rounded-md border border-red-300 bg-red-50 px-4 py-2 text-sm font-medium text-red-800 shadow-sm"
        >
          <span>오류 {r.errorCount}건이 있어 확정값이 아닙니다</span>
          <button className={cx(btn.base, btn.danger, 'py-1')} onClick={goIssues}>
            오류 목록 보기
          </button>
        </div>
      )}
      <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        결과 화면에는 개인별 인건비가 그대로 표시됩니다
      </p>
      <ul className="list-disc pl-5 text-xs text-slate-500">
        <li>반올림: 인원 × 연차 × 현금/현물 단위에서 1회 · 소계·합계는 반올림된 금액의 단순 합</li>
        <li>빨간 행: 오류로 계상에서 빠진 달이 있는 인원</li>
      </ul>
      {body}
    </div>
  );
}
