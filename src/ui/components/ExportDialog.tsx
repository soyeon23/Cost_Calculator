/** 엑셀 내보내기 창 (개편 4차, D69): 들어갈 시트를 보여 주고, 내려받기 직전에 연봉을 넣을지 고른다. 어느 화면의 버튼이든 이 창을 연다 */
import { useEffect, useRef, useState } from 'react';
import { assumedScenarios } from '../../engine/assumptions';
import { includesSettlement, type ColumnChoice, type SalaryChoice } from '../../io/rateExcel';
import { useApp, useSettlement } from '../../store';
import { downloadExcel } from '../fileActions';
import { navStore, useNav } from '../nav';
import { OPTIONAL_COLUMNS, OPTIONAL_LABEL } from '../sheet/model';
import { basisDate } from '../sheet/RateSheetPage';
import { screenSort } from '../sheet/screen';
import { btn, cx } from '../util';

export function ExportButton({ className }: { className?: string }) {
  return (
    <button type="button" className={cx(btn.base, btn.secondary, className)} onClick={() => navStore.getState().setExport(true)}>
      엑셀 내보내기
    </button>
  );
}

export function ExportDialog() {
  const open = useNav((s) => s.exportOpen);
  return open ? <Dialog /> : null;
}

function Dialog() {
  const dataset = useApp((s) => s.dataset);
  const settlement = useSettlement();
  const view = useNav((s) => s.sheet);
  const showPay = useNav((s) => s.showSecrets);
  const [salary, setSalary] = useState<SalaryChoice>('all');
  const [columns, setColumns] = useState<ColumnChoice>('screen');
  const [state, setState] = useState<{ busy?: boolean; msg?: string; error?: boolean }>({});
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLElement>('input')?.focus(), []);
  const close = () => navStore.getState().setExport(false);
  const date = basisDate(view.date);
  const reviews = dataset.capacityScenarios?.length ?? 0;
  const assumed = assumedScenarios(dataset).length;
  const withCost = includesSettlement({ settlement, salary });

  const run = () => {
    setState({ busy: true });
    downloadExcel(dataset, { date, settlement, salary, columns, shown: view.shown, sort: screenSort(dataset, view, { date, showPay }), ...(view.showEnded ? { showEnded: true } : {}), ...(view.assumed ? { assumed: true } : {}) }).then(
      (name) => setState({ msg: `내려받음: ${name}` }),
      () => setState({ msg: '엑셀 파일을 만들지 못함', error: true }),
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/20 py-20" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label="엑셀 내보내기" className="w-[34rem] max-w-[95vw] space-y-3 rounded-2xl bg-white p-5 text-sm shadow-xl" onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="text-lg font-bold">엑셀 내보내기</h2>
        <ul className="list-disc pl-5 text-slate-700" aria-label="들어갈 시트">
          <li>참여율 현황 · 기준 시점 {date} · 과제 필터와 관계없이 전체 과제{view.showEnded || columns === 'all' ? '' : '(기준 시점에 끝난 과제는 뺌)'} · 전체 인원, 화면의 정렬 순서{view.assumed && assumed > 0 ? ` · 가정 ${assumed}건 포함` : ''}</li>
          <li>{reviews > 0 ? `신규 과제 검토 · 저장한 검토안 ${reviews}건` : '신규 과제 검토 · 저장한 검토안 없음'}</li>
          {withCost && <li>급여 정산 · 계상표 · 인원별 · 검증결과 · 협약 양식 · 정보</li>}
          {settlement && !withCost && <li className="list-none text-orange-700">급여 정산 시트는 사람별 금액이 들어 있어 뺌</li>}
        </ul>
        <fieldset className="space-y-1.5 rounded-lg border border-sage-200 p-3">
          <legend className="px-1 text-[13px] font-medium text-slate-600">열 (참여율 현황)</legend>
          <p className="text-[13px] text-slate-500">열 설정에서 고른 열이 함께 내보내집니다</p>
          {(
            [
              ['screen', '화면에 보이는 열', `켠 열: ${OPTIONAL_COLUMNS.filter((c) => view.shown.includes(c)).map((c) => OPTIONAL_LABEL[c]).join(' · ') || '없음'}`],
              ['all', '모든 열', `${OPTIONAL_COLUMNS.map((c) => OPTIONAL_LABEL[c]).join(' · ')}, 끝난 과제까지`],
            ] as const
          ).map(([v, label, note]) => (
            <label key={v} className="flex items-start gap-2">
              <input
                type="radio"
                name="export-columns"
                className="mt-1"
                checked={columns === v}
                onChange={() => {
                  setColumns(v);
                  setState({});
                }}
              />
              <span>
                {label}
                <span className="block text-[13px] text-slate-500">{note}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="space-y-1.5 rounded-lg border border-sage-200 p-3">
          <legend className="px-1 text-[13px] font-medium text-slate-600">연봉</legend>
          <p className="text-[13px] text-slate-500">연봉·추가 가능 인건비 열은 화면에서 보이는지와 관계없이 여기서 고른 대로</p>
          {(
            [
              ['all', '연봉 포함', ''],
              ['noSalary', '연봉 빼고 내보내기', '인건비 금액은 남음 · 금액과 참여율로 연봉을 계산할 수 있음'],
              ['noAmounts', '연봉과 사람별 인건비 금액 빼고 내보내기', '회사 밖에 보낼 때 권장'],
            ] as const
          ).map(([v, label, note]) => (
            <label key={v} className="flex items-start gap-2">
              <input
                type="radio"
                name="export-salary"
                className="mt-1"
                checked={salary === v}
                onChange={() => {
                  setSalary(v);
                  setState({});
                }}
              />
              <span>
                {label}
                {note && <span className="block text-[13px] text-slate-500">{note}</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="flex items-center gap-2">
          {state.msg && (
            <span role={state.error ? 'alert' : 'status'} className={cx('text-[13px]', state.error ? 'text-red-700' : 'text-brand-700')}>
              {state.msg}
            </span>
          )}
          <button type="button" className={cx(btn.base, btn.secondary, 'ml-auto')} onClick={close}>
            닫기
          </button>
          <button type="button" className={cx(btn.base, btn.primary)} disabled={state.busy} onClick={run}>
            {state.busy ? '만드는 중…' : '내려받기'}
          </button>
        </div>
      </div>
    </div>
  );
}
