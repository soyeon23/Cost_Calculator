import { appStore, hasUserData, useApp } from '../../store';
import { createSampleDataset } from '../../sample/sampleData';
import { SaveStatus } from '../components/SaveStatus';
import { navStore, useNav } from '../nav';
import { btn, cx } from '../util';

const ROUNDING_MODE = { floor: '절사', round: '반올림', ceil: '올림' } as const;
const section = 'space-y-1.5 rounded-2xl border border-sage-200 bg-white p-4 shadow-sm';

export function loadSample() {
  const { dataset, loadError } = appStore.getState();
  if (loadError) {
    if (!window.confirm('손상된 저장 데이터를 예시 데이터로 덮어씁니다. 계속할까요?')) return;
  } else if (hasUserData(dataset)) {
    if (
      !window.confirm(
        `현재 데이터(인력 ${dataset.persons.length}명 · 과제 ${dataset.projects.length}개 · 배정 ${dataset.assignments.length}건 · 외부 과제 ${dataset.externalParticipations.length}건)를 예시 데이터로 덮어씁니다.\n되돌릴 수 없습니다. 계속할까요?`,
      )
    )
      return;
  }
  appStore.getState().replaceDataset(createSampleDataset());
}

export function SettingsPage() {
  const autoSave = useApp((s) => s.settings.autoSave);
  const setAutoSave = useApp((s) => s.setAutoSave);
  const clearAllData = useApp((s) => s.clearAllData);
  const presets = useApp((s) => s.dataset.presets);
  const showSalary = useNav((s) => s.showSalary);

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
    if (window.confirm('모든 데이터를 삭제할까요?\n\n- 인력·과제·참여 배정과 설정이 이 브라우저에서 삭제됩니다.\n- 되돌릴 수 없습니다.')) void clearAllData();
  };

  return (
    <div className="grid max-w-5xl items-start gap-3 md:grid-cols-2">
      <div className="space-y-3">
        <section className={section}>
          <h3 className="font-medium">자동저장</h3>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={autoSave} onChange={(e) => toggleAutoSave(e.target.checked)} />
            입력 내용을 이 브라우저(IndexedDB)에 자동저장
          </label>
          <ul className="list-disc pl-5 text-xs text-slate-500">
            <li>저장 위치: 이 브라우저 안 (서버 전송 없음)</li>
            <li>끄면 저장된 데이터 삭제 · 공용 PC에서 사용 시 권장</li>
          </ul>
          <div className="text-xs text-slate-600">
            현재 상태: <SaveStatus />
          </div>
        </section>

        <section className={section}>
          <h3 className="font-medium">급여 표시</h3>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={showSalary} onChange={(e) => navStore.getState().setShowSalary(e.target.checked)} />
            인력 상세의 급여 금액을 처음부터 표시
          </label>
          <ul className="list-disc pl-5 text-xs text-slate-500">
            <li>기본은 ●●● (눌러서 표시)</li>
            <li>저장하지 않음 · 새로고침하면 다시 가림</li>
          </ul>
        </section>

        <section className={section}>
          <h3 className="font-medium">예시 데이터</h3>
          <p className="text-xs text-slate-500">가상 인력 7명 · 과제 3개 (실존 인물·기관 아님) · 현재 데이터를 덮어씀</p>
          <button className={cx(btn.base, btn.secondary)} onClick={loadSample}>
            예시 데이터 불러오기
          </button>
        </section>

        <section className={section}>
          <h3 className="font-medium">백업 · 엑셀</h3>
          <p className="text-xs text-slate-500">JSON 백업/복원, 엑셀 내보내기 (M4에서 추가 예정)</p>
        </section>

        <section className={cx(section, 'border-red-200')}>
          <h3 className="font-medium text-red-800">모든 데이터 삭제</h3>
          <p className="text-xs text-slate-500">인력·과제·참여 배정·설정을 이 브라우저에서 모두 삭제 (되돌릴 수 없음)</p>
          <button className={cx(btn.base, btn.danger)} onClick={clearAll}>
            모든 데이터 삭제
          </button>
        </section>
      </div>

      <section className={section}>
        <h3 className="font-medium">규정 프리셋 (읽기 전용)</h3>
        <p className="rounded border border-orange-300 bg-orange-50 px-2 py-1 text-orange-900">
          수치는 해당 연도 연구개발비 사용 기준·전담기관 지침으로 확인 필요
        </p>
        {presets.map((p) => (
          <dl key={p.id} className="grid grid-cols-[13rem_1fr] gap-y-1">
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
            <dt className="text-slate-500">급여 갱신 알림 기준</dt>
            <dd>{p.salaryStaleMonths}개월</dd>
            <dt className="text-slate-500">4대보험 기관부담 추정 요율</dt>
            <dd>
              {Math.round(p.insuranceEmployerRate * 10000) / 100}%
              <span className="ml-1 text-xs text-slate-500">(빠른 추가 인력의 추정값에만 사용)</span>
            </dd>
          </dl>
        ))}
        <p className="text-xs text-slate-500">수치 변경은 프리셋 파일(JSON)을 수정해야 합니다</p>
      </section>
    </div>
  );
}
