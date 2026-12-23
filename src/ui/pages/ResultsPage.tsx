/**
 * 결과 계상표: 과제 → 연차 → 인원.
 * 모든 금액·합계는 computeReport가 돌려준 값을 그대로 표시한다 (화면에서 다시 더하지 않음).
 */
import { useState, type ReactNode } from 'react';
import type { ExcludeReason, ExcludedMonth } from '../../engine/cost';
import type { CostSummary } from '../../engine/aggregate';
import { useApp } from '../../store';
import { downloadExcel } from '../fileActions';
import { HIDE_NOTE } from '../components/Secret';
import { navStore } from '../nav';
import { cx, EXCLUDE_LABEL, fmtNum, getReport } from '../util';

/** 제외 달 요약: "계상 제외 3개월 (휴직 2, 퇴사 후 1)" */
function excludedNote(list: readonly ExcludedMonth[]): string {
  const counts = new Map<ExcludeReason, number>();
  for (const e of list) counts.set(e.reason, (counts.get(e.reason) ?? 0) + 1);
  const parts = [...counts].map(([r, n]) => `${EXCLUDE_LABEL[r]} ${n}`);
  return `계상 제외 ${list.length}개월 (${parts.join(', ')})`;
}

function Amounts({ s, strong }: { s: CostSummary; strong?: boolean }) {
  const cls = cx('px-3 py-1 text-right tabular-nums', strong && 'font-semibold');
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
        <td key={k} className="px-3 py-1 text-right text-slate-400">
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
  // 과제 필터 (계산기에서 옮겨 옴). 걸러도 금액은 엔진 값 그대로
  const [filter, setFilter] = useState<string | undefined>();
  const [excel, setExcel] = useState<{ busy?: boolean; msg?: string; error?: boolean }>({});
  const exportExcel = () => {
    setExcel({ busy: true });
    downloadExcel(dataset).then(
      (name) => setExcel({ msg: `내려받음: ${name}` }),
      () => setExcel({ msg: '엑셀 파일을 만들지 못함', error: true }),
    );
  };

  if (!result.ok) return <p className="text-red-700">계산 오류: {result.message}</p>;
  const r = result.report;

  const goIssues = () => navStore.getState().showDetail('issues', { issueLevel: 'error' });

  let body: ReactNode;
  if (dataset.projects.length === 0) {
    body = (
      <p className="rounded-md border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
        등록된 과제 없음
      </p>
    );
  } else {
    body = (
      <div className="rounded-xl border border-sage-200 bg-white">
        <table className="w-full text-sm">
          <caption className="px-3 py-1.5 text-left text-sm font-medium text-slate-700">
            과제별·연차별·인원별 인건비 계상액 (원)
            {!r.isComplete && (
              <button type="button" onClick={goIssues} className="ml-2 text-xs font-medium text-red-700 hover:underline" title="오류 목록 보기">
                미완성 · 오류 {r.errorCount}건
              </button>
            )}
          </caption>
          <thead className="bg-sage-50 text-slate-600">
            <tr>
              <th className="sticky top-16 z-10 border-b border-sage-200 bg-sage-50 px-3 py-1.5 text-left">과제 / 연차 / 인원</th>
              <th className="sticky top-16 z-10 border-b border-sage-200 bg-sage-50 px-3 py-1.5 text-right">현금</th>
              <th className="sticky top-16 z-10 border-b border-sage-200 bg-sage-50 px-3 py-1.5 text-right">현물</th>
              <th className="sticky top-16 z-10 border-b border-sage-200 bg-sage-50 px-3 py-1.5 text-right">합계</th>
              <th className="sticky top-16 z-10 border-b border-sage-200 bg-sage-50 px-3 py-1.5 text-left">비고</th>
            </tr>
          </thead>
          {r.projects.filter((pr) => !filter || pr.projectId === filter).map((pr) => {
            const project = dataset.projects.find((p) => p.id === pr.projectId)!;
            const excludedHere = r.excluded.filter((e) => e.projectId === pr.projectId);
            const outOfPeriod = excludedHere.filter((e) => e.projectYear === undefined);
            return (
              <tbody key={pr.projectId} className="border-t-2 border-slate-300">
                <tr className="bg-sage-100">
                  <th colSpan={5} className="px-3 py-1.5 text-left">
                    <button
                      type="button"
                      className="font-semibold hover:text-brand-700 hover:underline"
                      title="눌러서 과제 정보 수정"
                      onClick={() => navStore.getState().openPanel({ kind: 'project', id: project.id })}
                    >
                      {project.name || '(과제명 없음)'}
                    </button>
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
                      <th colSpan={5} className="px-3 py-1 pl-6 text-left font-medium text-slate-700">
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
                          <td className="px-3 py-1 pl-10">{personName.get(b.personId) ?? b.personId}</td>
                          <Amounts s={b.total} />
                          <td className="px-3 py-1 text-xs text-red-700">{ex && excludedNote(ex)}</td>
                        </tr>
                      );
                    }),
                    ...onlyExcluded.map((pid) => (
                      <tr key={`y${y.projectYear}-${pid}-ex`} className="border-t border-slate-100 bg-red-50/60">
                        <td className="px-3 py-1 pl-10">{personName.get(pid) ?? pid}</td>
                        <NoAmounts />
                        <td className="px-3 py-1 text-xs text-red-700">{excludedNote(exByPerson.get(pid)!)} · 계상액 없음</td>
                      </tr>
                    )),
                    <tr key={`y${y.projectYear}-sub`} className="border-t border-slate-200 bg-sage-50">
                      <td className="px-3 py-1 pl-6 font-medium">{y.projectYear}차년도 소계</td>
                      <Amounts s={y.total} strong />
                      <td />
                    </tr>,
                  ];
                })}
                {outOfPeriod.length > 0 && (
                  <tr className="border-t border-slate-100 bg-red-50/60">
                    <td colSpan={5} className="px-3 py-1 pl-6 text-xs text-red-700">
                      과제 기간 밖 배정 (연차 없음, 계상 제외):{' '}
                      {[...new Set(outOfPeriod.map((e) => e.personId))]
                        .map((pid) => `${personName.get(pid)} ${outOfPeriod.filter((e) => e.personId === pid).length}개월`)
                        .join(', ')}
                    </td>
                  </tr>
                )}
                <tr className="border-t border-slate-300 bg-sage-100">
                  <td className="px-3 py-1.5 font-semibold">과제 합계{!r.isComplete && ' (미완성)'}</td>
                  <Amounts s={pr.total} strong />
                  <td />
                </tr>
              </tbody>
            );
          })}
          {!filter && <tfoot className="border-t-2 border-slate-400 bg-slate-200">
            <tr>
              <td className="px-3 py-1.5 font-bold">전체 합계{!r.isComplete && ' (미완성)'}</td>
              <Amounts s={r.total} strong />
              <td />
            </tr>
          </tfoot>}
        </table>
      </div>
    );
  }

  return (
    <div className="max-w-[1200px] space-y-2" data-testid="results-page">
      <ul className="flex flex-wrap gap-x-4 text-xs text-slate-500">
        <li>결과 화면에는 개인별 인건비가 그대로 표시됩니다</li>
        <li>{HIDE_NOTE}</li>
        <li>반올림: 인원 × 연차 × 현금/현물 단위에서 1회 · 소계·합계는 반올림된 금액의 단순 합</li>
        <li>빨간 행: 오류로 계상에서 빠진 달이 있는 인원</li>
      </ul>
      {dataset.projects.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            disabled={excel.busy}
            onClick={exportExcel}
            className="rounded-full border border-brand-700 bg-white px-4 py-1.5 text-sm font-semibold text-brand-800 hover:bg-brand-50 disabled:opacity-50"
          >
            {excel.busy ? '만드는 중…' : '엑셀 내려받기'}
          </button>
          <span className="text-[13px] text-slate-500">과제 필터와 관계없이 항상 전체 과제 · 시트: 계상표 · 인원별 · 검증결과 · 정보</span>
          {excel.msg && (
            <span role={excel.error ? 'alert' : 'status'} className={cx('text-[13px]', excel.error ? 'text-red-700' : 'text-brand-700')}>
              {excel.msg}
            </span>
          )}
        </div>
      )}
      {dataset.projects.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="과제 필터">
          <span className="mr-1 text-[13px] text-slate-500">과제</span>
          {[{ id: undefined, name: `전체 (${dataset.projects.length})` }, ...dataset.projects.map((p) => ({ id: p.id as string | undefined, name: p.name || '(과제명 없음)' }))].map((c) => (
            <button
              key={c.id ?? 'all'}
              type="button"
              aria-pressed={filter === c.id}
              title={c.name}
              onClick={() => setFilter(c.id)}
              className={cx(
                'max-w-[220px] truncate rounded-full px-3 py-1 text-[13px]',
                filter === c.id ? 'bg-brand-700 font-medium text-white' : 'bg-sage-100 text-slate-700 hover:bg-sage-200',
              )}
            >
              {c.name}
            </button>
          ))}
          {filter && <span className="text-[13px] text-slate-500">· 선택한 과제만 표시 (전체 합계는 '전체'에서)</span>}
        </div>
      )}
      {body}
    </div>
  );
}
