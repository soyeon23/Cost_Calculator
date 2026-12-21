import type { ComponentType } from 'react';
import { useApp } from '../store';
import { CalculatorPage } from './calculator/CalculatorPage';
import { IssueBar } from './components/IssueBar';
import { SaveStatus } from './components/SaveStatus';
import { navStore, useNav, type TabId } from './nav';
import { DetailPage } from './pages/DetailPage';
import { SettingsPage } from './pages/SettingsPage';
import { PersonPanel } from './panels/PersonPanel';
import { ProjectPanel } from './panels/ProjectPanel';
import { cx } from './util';

const TABS = [
  { id: 'calc', label: '계산기', Page: CalculatorPage },
  { id: 'detail', label: '상세 결과', Page: DetailPage },
  { id: 'settings', label: '설정', Page: SettingsPage },
] as const satisfies readonly { id: TabId; label: string; Page: ComponentType }[];

export function App() {
  const ready = useApp((s) => s.ready);
  const loadError = useApp((s) => s.loadError);
  const tab = useNav((s) => s.tab);
  const panel = useNav((s) => s.panel);
  const Page = TABS.find((t) => t.id === tab)!.Page;

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      {/* 상단 57px: 패널 위치(top-[57px])와 맞춤 */}
      <header className="sticky top-0 z-30 h-[57px] border-b border-slate-300 bg-white">
        <div className="flex h-9 items-center gap-4 px-3">
          <h1 className="font-bold text-navy-900">인건비 계산기</h1>
          <nav className="flex gap-0.5" aria-label="화면">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => navStore.getState().setTab(t.id)}
                aria-current={tab === t.id ? 'page' : undefined}
                className={cx('rounded px-3 py-1 text-sm font-medium', tab === t.id ? 'bg-navy-700 text-white' : 'text-slate-600 hover:bg-slate-100')}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <div className="ml-auto">{ready && <IssueBar />}</div>
        </div>
        <p role="note" className="flex h-5 items-center gap-2 px-3 text-xs text-slate-500">
          입력한 데이터는 이 브라우저에만 저장되며 서버로 전송되지 않습니다
          <span className="text-slate-300">·</span>
          {ready && <SaveStatus />}
        </p>
      </header>

      {loadError && (
        <div className="mx-3 mt-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800" role="alert">
          <p className="font-medium">저장된 데이터를 읽을 수 없음 · 자동저장 중지 (저장된 원본은 그대로 보존)</p>
          <p className="text-xs">새로 시작: 설정 → '모든 데이터 삭제' 또는 '예시 데이터 불러오기'</p>
          <details className="mt-1 text-xs">
            <summary className="cursor-pointer">상세 사유</summary>
            <ul className="mt-1 list-disc pl-5">
              {loadError.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </details>
        </div>
      )}

      <main className="px-3 pt-1.5 pb-3">{ready ? <Page /> : <p className="text-slate-500">불러오는 중…</p>}</main>

      {ready && panel?.kind === 'person' && <PersonPanel personId={panel.id} section={panel.section} />}
      {ready && panel?.kind === 'project' && <ProjectPanel projectId={panel.id} />}
    </div>
  );
}
