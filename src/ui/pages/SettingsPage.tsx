import { useApp } from '../../store';
import { btn, cx } from '../util';
import { SaveStatus } from '../components/StatusPanel';

const ROUNDING_MODE = { floor: '절사', round: '반올림', ceil: '올림' } as const;

export function SettingsPage() {
  const autoSave = useApp((s) => s.settings.autoSave);
  const setAutoSave = useApp((s) => s.setAutoSave);
  const clearAllData = useApp((s) => s.clearAllData);
  const presets = useApp((s) => s.dataset.presets);

  const toggleAutoSave = (on: boolean) => {
    if (
      !on &&
      !window.confirm(
        '자동저장을 끌까요?\n\n- 이 브라우저에 저장된 데이터가 삭제됩니다.\n- 이후 입력 내용은 탭을 닫거나 새로고침하면 사라집니다.\n- 지금 화면의 데이터는 유지됩니다.',
      )
    )
      return;
    void setAutoSave(on);
  };

  const clearAll = () => {
    if (
      window.confirm(
        '모든 데이터를 삭제할까요?\n\n- 인력·과제·참여 배정과 설정이 이 브라우저에서 삭제됩니다.\n- 되돌릴 수 없습니다.',
      )
    )
      void clearAllData();
  };

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">설정</h2>

      <section className="space-y-2 rounded-md border border-slate-200 bg-white p-4">
        <h3 className="font-medium">자동저장</h3>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={autoSave} onChange={(e) => toggleAutoSave(e.target.checked)} />
          입력 내용을 이 브라우저(IndexedDB)에 자동저장
        </label>
        <ul className="list-disc pl-5 text-xs text-slate-500">
          <li>저장 위치: 이 브라우저 안 (서버 전송 없음)</li>
          <li>끄면 저장된 데이터 삭제 · 공용 PC에서 사용 시 권장</li>
        </ul>
        <div className="text-sm">
          현재 상태: <SaveStatus />
        </div>
      </section>

      <section className="space-y-2 rounded-md border border-slate-200 bg-white p-4">
        <h3 className="font-medium">규정 프리셋 (읽기 전용)</h3>
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          수치는 해당 연도 연구개발비 사용 기준·전담기관 지침으로 확인 필요
        </p>
        {presets.map((p) => (
          <dl key={p.id} className="grid grid-cols-[12rem_1fr] gap-y-1 text-sm">
            <dt className="text-slate-500">이름</dt>
            <dd>{p.label}</dd>
            <dt className="text-slate-500">월 참여율 합계 상한</dt>
            <dd>{p.maxTotalRate}%</dd>
            <dt className="text-slate-500">동시수행 과제 수 상한</dt>
            <dd>{p.maxConcurrentProjects}개</dd>
            <dt className="text-slate-500">책임자 과제 수 상한</dt>
            <dd>{p.maxPIProjects}개</dd>
            <dt className="text-slate-500">금액 처리</dt>
            <dd>
              {p.rounding.unit.toLocaleString('ko-KR')}원 미만 {ROUNDING_MODE[p.rounding.mode]}
            </dd>
          </dl>
        ))}
        <p className="text-xs text-slate-500">수치 변경: 소스의 src/rules/presets/default.json 직접 수정</p>
      </section>

      <section className="space-y-2 rounded-md border border-red-200 bg-white p-4">
        <h3 className="font-medium text-red-800">모든 데이터 삭제</h3>
        <p className="text-sm text-slate-600">인력·과제·참여 배정·설정을 이 브라우저에서 모두 삭제 (되돌릴 수 없음)</p>
        <button className={cx(btn.base, btn.danger)} onClick={clearAll}>
          모든 데이터 삭제
        </button>
      </section>
    </div>
  );
}
