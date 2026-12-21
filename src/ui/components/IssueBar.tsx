/** 상단 한 줄 검증 요약 '오류 N · 경고 N · 참고 N'. 누르면 목록이 펼쳐지고, 항목을 누르면 고칠 곳으로 이동 */
import { useCallback, useRef, useState } from 'react';
import type { IssueLevel } from '../../domain/types';
import { useApp } from '../../store';
import { issueTarget, navStore } from '../nav';
import { cx, getReport, ISSUE_LABEL, LEVEL_BADGE, LEVEL_LABEL } from '../util';
import { useDismiss } from './inputs';

const ORDER: IssueLevel[] = ['error', 'warning', 'info'];

/** inline: 오른쪽 패널 안에서 아래로 펼침 (기본은 상단 드롭다운) */
export function IssueBar({ inline }: { inline?: boolean } = {}) {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open && !inline, close, ref);

  if (!result.ok) return <span className="text-sm text-red-700">계산 오류</span>;
  const r = result.report;
  const personOf = (id: string) => dataset.assignments.find((a) => a.id === id)?.personId;
  const sorted = [...r.issues].sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
  const SHOWN = 200;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label="검증 결과 목록 펼치기"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded px-2 py-1 text-sm hover:bg-slate-100"
      >
        <span className={r.errorCount > 0 ? 'font-semibold text-red-700' : 'text-slate-600'}>오류 {r.errorCount}</span>
        <span className="text-slate-300">·</span>
        <span className={r.warningCount > 0 ? 'font-semibold text-orange-700' : 'text-slate-600'}>경고 {r.warningCount}</span>
        <span className="text-slate-300">·</span>
        <span className="text-slate-600">참고 {r.infoCount}</span>
        <span className="text-xs text-slate-500">{open ? '▴' : '▾'}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="검증 결과"
          className={inline ? 'mt-1 rounded-lg border border-sage-300 bg-white' : 'absolute right-0 z-50 mt-1 w-[42rem] max-w-[90vw] rounded border border-slate-300 bg-white shadow-lg'}
        >
          {sorted.length === 0 ? (
            <p className="p-3 text-sm text-slate-500">검증 항목 없음</p>
          ) : (
            <ul className={cx('divide-y divide-slate-100 overflow-y-auto', inline ? 'max-h-72 text-xs' : 'max-h-[60vh] text-sm')}>
              {sorted.slice(0, SHOWN).map((i, k) => {
                const t = issueTarget(i, personOf);
                return (
                  <li key={k}>
                    <button
                      type="button"
                      disabled={!t}
                      onClick={() => {
                        t?.go();
                        close();
                      }}
                      className="flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-brand-50 disabled:cursor-default disabled:hover:bg-white"
                    >
                      <span className={cx('mt-px shrink-0 rounded px-1 text-xs', LEVEL_BADGE[i.level])}>{LEVEL_LABEL[i.level]}</span>
                      <span className="shrink-0 text-xs text-slate-500">{ISSUE_LABEL[i.code]}</span>
                      <span className="min-w-0 flex-1">{i.message}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex justify-between border-t border-slate-200 px-3 py-1.5 text-xs text-slate-500">
            <span>{sorted.length > SHOWN ? `처음 ${SHOWN}건 표시 · ` : ''}항목을 누르면 고칠 곳으로 이동</span>
            <button
              type="button"
              className="text-brand-600 hover:underline"
              onClick={() => {
                navStore.getState().showDetail('issues');
                close();
              }}
            >
              상세 결과에서 거르기 →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
