/** 예시 데이터를 보는 중 안내 (C1). 인원·참여율, 계산기 맨 위 */
import type { Dataset } from '../../domain/types';
import { appStore, emptyDataset } from '../../store';
import { isSampleView, isUnmodifiedSample } from '../sampleState';

export function SampleBanner({ d }: { d: Dataset }) {
  if (!isSampleView(d)) return null;
  return (
    <p role="note" data-testid="sample-banner" className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2 text-[13px] text-brand-900">
      <span aria-hidden>ⓘ</span>
      <span>예시 데이터를 보고 있습니다 (가상 인력·과제)</span>
      <button
        type="button"
        className="ml-auto rounded-full border border-brand-600 bg-white px-3 py-0.5 font-semibold text-brand-800 hover:bg-brand-100"
        onClick={() => {
          if (!isUnmodifiedSample(d) && !window.confirm('예시 데이터에서 고친 내용이 있습니다.\n모두 지우고 처음 화면으로 돌아갈까요? (되돌릴 수 없음)')) return;
          appStore.getState().replaceDataset(emptyDataset());
        }}
      >
        예시 지우고 시작하기
      </button>
    </p>
  );
}
