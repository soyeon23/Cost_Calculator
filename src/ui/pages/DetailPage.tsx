/** 상세 결과: 계상표 · 월별 히트맵 · 검증 목록 · 협약 비교. 급여 정산 기능을 끄면 월별 히트맵과 검증 목록만 (D70) */
import { useSettlement } from '../../store';
import { navStore, useNav, type DetailView } from '../nav';
import { cx } from '../util';
import { AgreementPage } from './AgreementPage';
import { HeatmapPage } from './HeatmapPage';
import { IssuesPage } from './IssuesPage';
import { ResultsPage } from './ResultsPage';

const VIEWS: { id: DetailView; label: string; settlement?: true }[] = [
  { id: 'table', label: '계상표', settlement: true },
  { id: 'heatmap', label: '월별 히트맵' },
  { id: 'issues', label: '검증 목록' },
  { id: 'agreement', label: '협약 비교', settlement: true },
];

export function DetailPage() {
  const settlement = useSettlement();
  const views = VIEWS.filter((v) => settlement || !v.settlement);
  const wanted = useNav((s) => s.detailView);
  const view = (views.find((v) => v.id === wanted) ?? views[0]!).id;
  return (
    <div className="space-y-2">
      <div role="tablist" aria-label="상세 결과 보기" className="inline-flex rounded-full border border-sage-200 bg-white p-1">
        {views.map((v) => (
          <button
            key={v.id}
            role="tab"
            aria-selected={view === v.id}
            onClick={() => navStore.getState().showDetail(v.id)}
            className={cx('rounded-full px-4 py-1 text-sm font-medium', view === v.id ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-sage-100')}
          >
            {v.label}
          </button>
        ))}
      </div>
      {view === 'table' && <ResultsPage />}
      {view === 'heatmap' && <HeatmapPage />}
      {view === 'issues' && <IssuesPage />}
      {view === 'agreement' && <AgreementPage />}
    </div>
  );
}
