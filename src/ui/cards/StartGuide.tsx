/** 첫 화면 안내: 사람 등록 → 과제 추가 → 참여율 입력 (수정 묶음 3, D61). 과제가 있어야 참여율 열이 생김. 아직 안 한 첫 단계의 버튼만 채운 버튼 */
import type { Dataset } from '../../domain/types';
import { navStore } from '../nav';
import { NEW_PROJECT } from '../panels/ProjectPanel';
import { loadSample } from '../pages/SettingsPage';
import { cx } from '../util';

export function StartGuide({ d }: { d: Dataset }) {
  const nav = navStore.getState();
  /** 참여율 현황 표의 칸으로 (표가 그려진 뒤) */
  const toSheet = (selector: string) => {
    nav.setTab('sheet');
    requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus());
  };
  const steps = [
    { title: '사람 등록', note: '참여율 현황 표에 이름을 입력하거나 엑셀에서 붙여넣기 (연봉은 선택)', done: d.persons.length > 0 && `${d.persons.length}명`, action: '사람 등록', run: () => toSheet('[aria-label="사람 추가: 이름"]') },
    { title: '과제 추가', note: '과제명과 사업기간을 넣으면 표에 과제 열이 생김', done: d.projects.length > 0 && `${d.projects.length}개`, action: '+ 과제', run: () => nav.openPanel({ kind: 'project', id: NEW_PROJECT }) },
    { title: '참여율 입력', note: '사람 × 과제 칸에 총 사업기간 참여율 하나를 입력하거나 회사 시트를 붙여넣기 → 잔여 참여율', done: false, action: '참여율 입력', run: () => toSheet('input[aria-label$="참여율"]') },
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
