import type { ComponentType } from 'react';
import { useApp } from '../store';
import { CardsPage } from './cards/CardsPage';
import { SaveStatus } from './components/SaveStatus';
import { navStore, useNav, type TabId } from './nav';
import { DetailPage } from './pages/DetailPage';
import { SettingsPage } from './pages/SettingsPage';
import { PersonPanel } from './panels/PersonPanel';
import { ProjectPanel } from './panels/ProjectPanel';
import { cx } from './util';

const TABS = [
  { id: 'calc', label: '계산기', Page: CardsPage },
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
    <div className="min-h-screen bg-sage-50 font-sans text-slate-900">
      {/* 상단 64px: 패널 위치(top-16)와 맞춤 */}
      <header className="sticky top-0 z-30 grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-4 border-b border-sage-200 bg-white/95 px-5 backdrop-blur">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white" aria-hidden>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="4" y="3" width="16" height="18" rx="2" />
              <path d="M8 7h8M8 11h2M12 11h2M8 15h2M12 15h2M8 18h2M12 18h4" strokeLinecap="round" />
            </svg>
          </span>
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-lg font-bold leading-tight">
              인건비 계산기
              <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-medium text-brand-800">연구과제 인건비 계상</span>
            </h1>
            <p role="note" className="truncate text-xs text-slate-500">
              입력한 데이터는 이 브라우저에만 저장되며 서버로 전송되지 않습니다 · {ready && <SaveStatus />}
            </p>
          </div>
        </div>
        <nav className="flex gap-1 rounded-full border border-sage-200 bg-sage-100 p-1" aria-label="화면">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => navStore.getState().setTab(t.id)}
              aria-current={tab === t.id ? 'page' : undefined}
              className={cx('rounded-full px-5 py-1.5 text-sm font-semibold', tab === t.id ? 'bg-brand-700 text-white shadow-sm' : 'text-slate-600 hover:bg-white')}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={!ready}
            onClick={() => navStore.getState().setAddPerson(true)}
            className="flex items-center gap-1.5 rounded-full bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <circle cx="9" cy="8" r="3.5" />
              <path d="M3 20c.5-3.5 3-5.5 6-5.5s5.5 2 6 5.5M18 8v6M15 11h6" strokeLinecap="round" />
            </svg>
            연구원 추가
          </button>
        </div>
      </header>

      {loadError && (
        <div className="mx-5 mt-3 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800" role="alert">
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

      <main className="px-5 pt-3 pb-6">{ready ? <Page /> : <p className="text-slate-500">불러오는 중…</p>}</main>

      {ready && panel?.kind === 'person' && <PersonPanel personId={panel.id} section={panel.section} />}
      {ready && panel?.kind === 'project' && <ProjectPanel projectId={panel.id} />}
    </div>
  );
}
