/** 상세 결과: 결과 계상표 · 참여율 현황(히트맵) · 검증 목록 */
import { navStore, useNav, type DetailView } from '../nav';
import { cx } from '../util';
import { AgreementPage } from './AgreementPage';
import { HeatmapPage } from './HeatmapPage';
import { IssuesPage } from './IssuesPage';
import { ResultsPage } from './ResultsPage';

const VIEWS: { id: DetailView; label: string }[] = [
  { id: 'table', label: '계상표' },
  { id: 'heatmap', label: '참여율 현황' },
  { id: 'issues', label: '검증 목록' },
  { id: 'agreement', label: '협약 비교' },
];

export function DetailPage() {
  const view = useNav((s) => s.detailView);
  return (
    <div className="space-y-2">
      <div role="tablist" aria-label="상세 결과 보기" className="inline-flex rounded-full border border-sage-200 bg-white p-1">
        {VIEWS.map((v) => (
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
