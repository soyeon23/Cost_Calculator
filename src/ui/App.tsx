import type { ComponentType } from 'react';
import { useApp, useSettlement } from '../store';
import { AddPersonDialog } from './cards/AddPersonDialog';
import { CalcPage } from './cards/CalcPage';
import { ExportDialog } from './components/ExportDialog';
import { SaveStatus } from './components/SaveStatus';
import { HeaderRevealButton } from './components/Secret';
import { navStore, useNav, type TabId } from './nav';
import { DetailPage } from './pages/DetailPage';
import { ReviewPage } from './pages/ReviewPage';
import { SettingsPage } from './pages/SettingsPage';
import { GoalSeekDialog } from './panels/GoalSeekDialog';
import { PersonPanel } from './panels/PersonPanel';
import { NEW_PROJECT, ProjectPanel } from './panels/ProjectPanel';
import { PersonAssignDialog } from './sheet/PersonAssignDialog';
import { RateSheetPage } from './sheet/RateSheetPage';
import { cx } from './util';

const TABS = [
  { id: 'sheet', label: '참여율 현황', Page: RateSheetPage },
  { id: 'capacity', label: '신규 과제 검토', Page: ReviewPage },
  { id: 'calc', label: '계산기', Page: CalcPage },
  { id: 'detail', label: '상세 결과', Page: DetailPage },
  { id: 'settings', label: '설정', Page: SettingsPage },
] as const satisfies readonly { id: TabId; label: string; Page: ComponentType }[];

export function App() {
  const ready = useApp((s) => s.ready);
  const loadError = useApp((s) => s.loadError);
  const tab = useNav((s) => s.tab);
  const panel = useNav((s) => s.panel);
  // 급여 정산 기능을 끄면 계산기를 숨긴다 (D70). 보던 탭이 사라지면 첫 화면으로
  const settlement = useSettlement();
  const tabs = TABS.filter((t) => settlement || t.id !== 'calc');
  const current = tabs.find((t) => t.id === tab) ?? tabs[0]!;
  const Page = current.Page;

  return (
    <div className="min-h-screen bg-sage-50 font-sans text-slate-900">
      {/* 상단 64px: 패널 위치(top-16)와 맞춤 */}
      <header className="sticky top-0 z-30 h-16 border-b border-sage-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-full max-w-[1240px] items-center gap-4 px-5 max-[900px]:gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white" aria-hidden>
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="4" y="3" width="16" height="18" rx="2" />
              <path d="M8 7h8M8 11h2M12 11h2M8 15h2M12 15h2M8 18h2M12 18h4" strokeLinecap="round" />
            </svg>
          </span>
          {/* 좁은 화면: 탭과 버튼이 한 줄에 들어가게 제목은 낭독만 (D95) */}
          <h1 className="shrink-0 text-lg font-bold max-[1040px]:sr-only">연구과제 참여율 계산기</h1>
          <nav className="flex shrink-0 gap-1 rounded-full border border-sage-200 bg-sage-100 p-1" aria-label="화면">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => navStore.getState().setTab(t.id)}
                aria-current={current.id === t.id ? 'page' : undefined}
                className={cx('rounded-full px-3 py-1 text-sm whitespace-nowrap font-semibold', current.id === t.id ? 'bg-brand-700 text-white shadow-sm' : 'text-slate-600 hover:bg-white')}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <p role="note" className="min-w-0 truncate text-[13px] text-slate-500" title="입력한 데이터는 이 브라우저에만 저장되며 서버로 전송되지 않습니다">
            데이터는 이 브라우저에만 저장됩니다{ready && <> · <SaveStatus /></>}
          </p>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <HeaderRevealButton />
            <button
              type="button"
              disabled={!ready}
              onClick={() => navStore.getState().openPanel({ kind: 'project', id: NEW_PROJECT })}
              className="rounded-full border border-brand-700 bg-white px-4 py-1.5 text-sm font-semibold text-brand-800 hover:bg-brand-50 disabled:opacity-50"
            >
              + 과제
            </button>
            <button
              type="button"
              disabled={!ready}
              onClick={() => navStore.getState().setAddPerson(true)}
              className="rounded-full border border-brand-700 bg-brand-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              + 사람 추가
            </button>
          </div>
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
      {ready && settlement && <GoalSeekDialog />}
      {ready && <PersonAssignDialog />}
      {ready && <AddPersonDialog />}
      {ready && <ExportDialog />}
    </div>
  );
}
