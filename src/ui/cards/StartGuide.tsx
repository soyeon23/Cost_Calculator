/** 첫 화면 안내: 조직 인원 등록 → 과제 추가 → 과제에서 인원 불러오기 (수정 묶음 A2, D54). 아직 안 한 첫 단계의 버튼만 채운 버튼 */
import type { Dataset } from '../../domain/types';
import { navStore } from '../nav';
import { NEW_PROJECT } from '../panels/ProjectPanel';
import { loadSample } from '../pages/SettingsPage';
import { cx } from '../util';

export function StartGuide({ d }: { d: Dataset }) {
  const nav = navStore.getState();
  const first = d.projects[0];
  const steps = [
    { title: '조직 인원 등록', note: '이름 · 연봉 · 입사일을 표에 입력하거나 엑셀에서 붙여넣기', done: d.persons.length > 0 && `${d.persons.length}명`, action: '조직 인원 등록', run: () => nav.setTab('people') },
    { title: '과제 추가', note: '협약 기간을 넣으면 연차가 나뉨', done: d.projects.length > 0 && `${d.projects.length}개`, action: '+ 과제', run: () => nav.openPanel({ kind: 'project', id: NEW_PROJECT }) },
    { title: '과제에서 인원 불러오기', note: '연차별 참여율 입력 → 인건비 계산', done: false, action: '과제 열기', run: () => first && nav.openPanel({ kind: 'project', id: first.id }) },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <div className="rounded-2xl border border-dashed border-sage-300 bg-white px-6 py-8" data-testid="start-guide">
      <ol className="mx-auto max-w-2xl space-y-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex items-center gap-3" aria-current={i === next ? 'step' : undefined}>
            <span aria-hidden className={cx('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold', s.done ? 'bg-brand-100 text-brand-800' : i === next ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-500')}>
              {s.done ? '✓' : i + 1}
            </span>
            <span className="min-w-0">
              <span className={cx('font-semibold', i > next && 'text-slate-500')}>{s.title}</span>
              {s.done && <span className="ml-2 text-[13px] text-slate-600">{s.done}</span>}
              <span className="block text-[13px] text-slate-600">{s.note}</span>
            </span>
            <button
              type="button"
              disabled={i > next && i === 2}
              className={cx(
                'ml-auto shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold disabled:opacity-40',
                i === next ? 'bg-brand-700 text-white hover:bg-brand-800' : 'border border-sage-300 bg-white text-slate-700 hover:bg-sage-100',
              )}
              onClick={s.run}
            >
              {s.action}
            </button>
          </li>
        ))}
      </ol>
      {d.projects.length === 0 && d.persons.length === 0 && (
        <p className="mt-5 text-center">
          <button type="button" className="text-[13px] text-slate-500 underline underline-offset-2 hover:text-brand-700" onClick={loadSample}>
            예시 데이터로 둘러보기
          </button>
        </p>
      )}
    </div>
  );
}
