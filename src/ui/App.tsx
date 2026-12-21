import type { ComponentType } from 'react';
import { appStore, hasUserData, useApp } from '../store';
import { createSampleDataset } from '../sample/sampleData';
import { StatusPanel } from './components/StatusPanel';
import { AssignmentsPage } from './pages/AssignmentsPage';
import { ExternalsPage } from './pages/ExternalsPage';
import { HeatmapPage } from './pages/HeatmapPage';
import { IssuesPage } from './pages/IssuesPage';
import { ResultsPage } from './pages/ResultsPage';
import { navStore, useNav, type TabId } from './nav';
import { PersonsPage } from './pages/PersonsPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { SettingsPage } from './pages/SettingsPage';
import { btn, cx } from './util';

const TABS = [
  { id: 'persons', label: '인력', Page: PersonsPage },
  { id: 'projects', label: '과제', Page: ProjectsPage },
  { id: 'assignments', label: '참여 배정', Page: AssignmentsPage },
  { id: 'externals', label: '외부 참여 과제', Page: ExternalsPage },
  { id: 'results', label: '결과', Page: ResultsPage },
  { id: 'heatmap', label: '참여율 현황', Page: HeatmapPage },
  { id: 'issues', label: '검증 목록', Page: IssuesPage },
  { id: 'settings', label: '설정', Page: SettingsPage },
] as const satisfies readonly { id: TabId; label: string; Page: ComponentType }[];

function loadSample() {
  const { dataset, loadError } = appStore.getState();
  if (loadError) {
    if (!window.confirm('손상된 저장 데이터를 예시 데이터로 덮어씁니다. 계속할까요?')) return;
  } else if (hasUserData(dataset)) {
    if (
      !window.confirm(
        `현재 데이터(인력 ${dataset.persons.length}명 · 과제 ${dataset.projects.length}개 · 배정 ${dataset.assignments.length}건 · 외부 과제 ${dataset.externalParticipations.length}건)를 예시 데이터로 덮어씁니다.\n되돌릴 수 없습니다. 계속할까요?`,
      )
    )
      return;
  }
  appStore.getState().replaceDataset(createSampleDataset());
}

export function App() {
  const ready = useApp((s) => s.ready);
  const autoSave = useApp((s) => s.settings.autoSave);
  const loadError = useApp((s) => s.loadError);
  const tab = useNav((s) => s.tab);
  const setTab = (t: TabId) => navStore.getState().go(t);
  const Page = TABS.find((t) => t.id === tab)!.Page;

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <div className="sticky top-0 z-30 border-b border-blue-200 bg-blue-50 px-4 py-2 text-center text-sm text-blue-900" role="note">
        입력한 데이터는 이 브라우저에만 저장되며 서버로 전송되지 않습니다
        {!autoSave && <span className="ml-2 font-medium text-amber-800">· 자동저장 꺼짐: 탭을 닫으면 입력 내용이 사라짐</span>}
      </div>

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center gap-4 px-4 py-3">
          <h1 className="text-lg font-bold">연구과제 인건비 계상 계산기</h1>
          <nav className="flex flex-wrap gap-1" aria-label="화면">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                aria-current={tab === t.id ? 'page' : undefined}
                className={cx(
                  'rounded-md px-3 py-1.5 text-sm font-medium',
                  tab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100',
                )}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <button className={cx(btn.base, btn.secondary, 'ml-auto')} onClick={loadSample} disabled={!ready}>
            예시 데이터 불러오기
          </button>
        </div>
      </header>

      {loadError && (
        <div className="mx-auto mt-4 max-w-screen-2xl px-4">
          <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800" role="alert">
            <p className="font-medium">저장된 데이터를 읽을 수 없음 · 자동저장 중지 (저장된 원본은 그대로 보존)</p>
            <ul className="mt-1 list-disc pl-5">
              <li>새로 시작: 설정 → '모든 데이터 삭제' 또는 '예시 데이터 불러오기'</li>
            </ul>
            <details className="mt-1">
              <summary className="cursor-pointer">상세 사유</summary>
              <ul className="mt-1 list-disc pl-5 text-xs">
                {loadError.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </details>
          </div>
        </div>
      )}

      <main className="mx-auto grid max-w-screen-2xl gap-4 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0">{ready ? <Page /> : <p className="text-sm text-slate-500">불러오는 중…</p>}</div>
        <div className="lg:sticky lg:top-12 lg:self-start">{ready && <StatusPanel />}</div>
      </main>
    </div>
  );
}
