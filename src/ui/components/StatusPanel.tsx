import type { IssueCode, IssueLevel } from '../../domain/types';
import { useApp } from '../../store';
import { cx, getReport, ISSUE_LABEL } from '../util';
import { navStore } from '../nav';

const openIssues = (level?: IssueLevel) => navStore.getState().go('issues', undefined, level ? { issueLevel: level } : undefined);

const hms = (t: number) => {
  const d = new Date(t);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
};

export function SaveStatus() {
  const save = useApp((s) => s.save);
  switch (save.kind) {
    case 'idle':
      return <span className="text-slate-500">자동저장 켜짐</span>;
    case 'saving':
      return <span className="text-slate-500">저장 중…</span>;
    case 'saved':
      return (
        <span className="text-green-700">자동저장됨 {hms(save.at)}</span>
      );
    case 'error':
      return <span className="text-red-700">저장 실패: {save.message}</span>;
    case 'off':
      return <span className="text-amber-700">자동저장 꺼짐</span>;
    case 'blocked':
      return <span className="text-red-700">자동저장 중지 (저장 데이터 손상)</span>;
  }
}

const LEVEL_STYLE: Record<IssueLevel, string> = {
  error: 'text-red-700',
  warning: 'text-amber-700',
  info: 'text-sky-700',
};

/** 입력 중 실시간 검증 요약 (상세 결과 화면은 별도) */
export function StatusPanel() {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);

  return (
    <aside className="space-y-3 rounded-md border border-slate-200 bg-white p-4 text-sm">
      <h2 className="font-semibold">검증 현황</h2>
      {!result.ok ? (
        <p className="text-red-700">계산 오류: {result.message}</p>
      ) : (
        (() => {
          const r = result.report;
          const byCode = new Map<IssueCode, { level: IssueLevel; count: number }>();
          for (const i of r.issues) {
            const e = byCode.get(i.code);
            if (e) e.count++;
            else byCode.set(i.code, { level: i.level, count: 1 });
          }
          const order: IssueLevel[] = ['error', 'warning', 'info'];
          const rows = [...byCode].sort((a, b) => order.indexOf(a[1].level) - order.indexOf(b[1].level));
          return (
            <>
              <div
                className={cx(
                  'rounded-md px-3 py-2 font-medium',
                  r.isComplete ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800',
                )}
                role="status"
              >
                {r.isComplete ? '오류 없음' : `미완성 · 오류 ${r.errorCount}건 (금액 확정 불가)`}
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <button
                  type="button"
                  onClick={() => openIssues('error')}
                  title="검증 목록에서 오류만 보기"
                  className="rounded-md bg-red-50 py-2 hover:ring-2 hover:ring-red-300"
                >
                  <span className="block text-xs text-red-700">오류</span>
                  <span className="block text-lg font-semibold text-red-800 tabular-nums">{r.errorCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openIssues('warning')}
                  title="검증 목록에서 경고만 보기"
                  className="rounded-md bg-amber-50 py-2 hover:ring-2 hover:ring-amber-300"
                >
                  <span className="block text-xs text-amber-700">경고</span>
                  <span className="block text-lg font-semibold text-amber-800 tabular-nums">{r.warningCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openIssues('info')}
                  title="검증 목록에서 참고만 보기"
                  className="rounded-md bg-sky-50 py-2 hover:ring-2 hover:ring-sky-300"
                >
                  <span className="block text-xs text-sky-700">참고</span>
                  <span className="block text-lg font-semibold text-sky-800 tabular-nums">{r.infoCount}</span>
                </button>
              </div>
              {rows.length > 0 && (
                <ul className="space-y-1">
                  {rows.map(([code, { level, count }]) => (
                    <li key={code} className={cx('flex justify-between', LEVEL_STYLE[level])}>
                      <span>{ISSUE_LABEL[code]}</span>
                      <span className="tabular-nums">{count}건</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-slate-500">참고(info)는 오류·경고 수와 완성 여부에 영향 없음</p>
              <button type="button" className="text-xs text-blue-700 hover:underline" onClick={() => openIssues()}>
                검증 목록 전체 보기 →
              </button>
            </>
          );
        })()
      )}
      <div className="border-t border-slate-100 pt-2 text-xs text-slate-600">
        인력 {dataset.persons.length}명 · 과제 {dataset.projects.length}개 · 배정 {dataset.assignments.length}건 · 외부 과제{' '}
        {dataset.externalParticipations.length}건
      </div>
      <div className="text-xs">
        <SaveStatus />
      </div>
    </aside>
  );
}
