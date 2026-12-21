/** 초과 구간 보기: 상한을 넘은 달과 그 달에 겹친 배정. 데이터는 바꾸지 않고, 배정 기간 팝오버로 이동만 */
import { useCallback, useRef } from 'react';
import type { Dataset, Person } from '../../domain/types';
import type { CostReport } from '../../engine/report';
import { useDismiss } from '../components/inputs';
import { bpToPct, exceedGroups, fmtRange, projectColor } from './model';

export function ExceedPopover(props: {
  dataset: Dataset;
  report: CostReport;
  person: Person;
  anchor: DOMRect;
  onClose: () => void;
  onEditPeriod: (projectId: string, anchor: DOMRect) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { onClose } = props;
  const close = useCallback(() => onClose(), [onClose]);
  useDismiss(true, close, ref);
  const groups = exceedGroups(props.dataset, props.report, props.person.id);
  const width = 460;
  const left = Math.max(8, Math.min(props.anchor.left, window.innerWidth - width - 8));
  const top = Math.min(props.anchor.bottom + 6, window.innerHeight - 120);

  return (
    <div
      ref={ref}
      data-popover
      role="dialog"
      aria-label={`${props.person.name} 초과 구간`}
      className="fixed z-50 max-h-[60vh] space-y-2 overflow-y-auto rounded-xl border border-red-200 bg-white p-3 text-sm shadow-lg"
      style={{ left, top, width }}
    >
      <div className="flex items-center justify-between">
        <span className="font-semibold">{props.person.name} · 월 참여율 합계 상한 초과 구간</span>
        <button type="button" aria-label="닫기" className="px-1 text-slate-500 hover:text-slate-800" onClick={close}>
          ×
        </button>
      </div>
      <p className="text-xs text-slate-500">참여율은 배정 기간 전체에 적용 · 초과 구간만 줄이려면 배정 기간을 나눠 입력</p>
      {groups.map((g, k) => (
        <div key={k} className="rounded-lg bg-red-50 p-2" data-testid="exceed-group">
          <div className="num mb-1 flex justify-between text-xs font-medium text-red-800">
            <span>{fmtRange(g)}</span>
            <span>합계 {bpToPct(g.totalBp)}</span>
          </div>
          <ul className="space-y-0.5">
            {g.items.map((x, j) => (
              <li key={j} className="flex items-center gap-2 text-xs">
                {x.item.kind === 'project' ? (
                  <>
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: projectColor(props.dataset, x.item.id) }} />
                    <span className="min-w-0 flex-1 truncate">{x.project?.name ?? x.item.id}</span>
                    <span className="num text-slate-500">
                      {x.assignment ? `${x.assignment.start}~${x.assignment.end}` : ''}
                    </span>
                    <span className="num w-12 text-right font-medium">{bpToPct(x.item.rateBp)}</span>
                    <button
                      type="button"
                      className="text-brand-700 hover:underline"
                      onMouseDown={(e) => e.nativeEvent.stopPropagation()}
                      onClick={(e) => props.onEditPeriod(x.item.id, (e.currentTarget.closest('[role=dialog]') as HTMLElement).getBoundingClientRect())}
                    >
                      기간 수정
                    </button>
                  </>
                ) : (
                  <>
                    <span className="hatch h-2 w-2 shrink-0 rounded-full bg-slate-300" />
                    <span className="min-w-0 flex-1 truncate">[외부] {x.external?.title ?? x.item.id}</span>
                    <span className="num text-slate-500">{x.external ? `${x.external.start}~${x.external.end}` : ''}</span>
                    <span className="num w-12 text-right font-medium">{bpToPct(x.item.rateBp)}</span>
                    <span className="w-[3.25rem] text-slate-400">외부</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
