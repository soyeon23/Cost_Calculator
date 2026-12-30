import { useRef, useState, type ReactNode } from 'react';
import { parseBackupJson } from '../../io/backup';
import { appStore, hasUserData, useApp, useSettlement } from '../../store';
import { downloadBackup } from '../fileActions';
import { ExcelImport } from './ExcelImport';
import { createSampleDataset } from '../../sample/sampleData';
import { DEFAULT_NEW_MIN_RATE } from '../capacity/model';
import { PercentInput } from '../components/inputs';
import { More } from '../components/More';
import { SaveStatus } from '../components/SaveStatus';
import { HIDE_NOTE, RevealAllButton, useAmountsHidden } from '../components/Secret';
import { btn, cx, inputCls } from '../util';
import { inKindPositions } from '../../engine/fundKind';
import { COMPANY_SIZE_LABEL, NEW_HIRE_NOTICE, SPECIALIST_NOTICE } from '../../engine/suggest';
import type { CompanySize } from '../../domain/types';
import { DEFAULT_PRESET } from '../../rules';
const ROUNDING_MODE = { floor: '절사', round: '반올림', ceil: '올림' } as const;
const card = 'rounded-2xl border border-sage-200 bg-white p-5 shadow-sm';
const head = 'text-base font-semibold';

/** 설정 카드: 제목 + 한 줄 설명 (D83) */
function Card({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <section className={cx(card, 'space-y-3')} aria-label={title}>
      <div>
        <h3 className={head}>{title}</h3>
        <p className="text-slate-600">{desc}</p>
      </div>
      {children}
    </section>
  );
}
/** 카드 안의 소제목 */
const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="space-y-2 border-t border-sage-200 pt-3">
    <h4 className="font-medium">{title}</h4>
    {children}
  </div>
);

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
  const hideAmounts = useAmountsHidden();
  const setHideAmounts = useApp((s) => s.setHideAmounts);
  const newMinRate = useApp((s) => s.settings.newMinRate);
  const setNewMinRate = useApp((s) => s.setNewMinRate);
  const settlement = useSettlement();
  const setSettlement = useApp((s) => s.setSettlement);
  const clearAllData = useApp((s) => s.clearAllData);
  const presets = useApp((s) => s.dataset.presets);

  const [confirmOff, setConfirmOff] = useState(false);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; lines: string[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const toggleAutoSave = (on: boolean) => {
    if (on) void setAutoSave(true);
    else setConfirmOff(true);
  };
  const turnOff = (backup: boolean) => {
    if (backup) downloadBackup(appStore.getState().dataset);
    setConfirmOff(false);
    void setAutoSave(false);
  };

  const backup = () => {
    const name = downloadBackup(appStore.getState().dataset);
    setImportMsg({ ok: true, lines: [`내려받음: ${name}`] });
  };

  const importFile = async (file: File) => {
    const text = await file.text();
    const r = parseBackupJson(text);
    // 실패하면 기존 데이터는 그대로 두고 오류만 보여준다
    if (!r.ok) {
      setImportMsg({ ok: false, lines: [`'${file.name}'을(를) 불러오지 못함 · 현재 데이터는 그대로`, ...r.errors] });
      return;
    }
    const cur = appStore.getState().dataset;
    const next = r.data;
    const curText = hasUserData(cur)
      ? `현재: 인력 ${cur.persons.length}명 · 과제 ${cur.projects.length}개 · 배정 ${cur.assignments.length}건 · 외부 과제 ${cur.externalParticipations.length}건`
      : '현재: 데이터 없음';
    if (
      !window.confirm(
        `현재 데이터를 덮어씁니다.\n\n- ${curText}\n- 불러올 파일: 인력 ${next.persons.length}명 · 과제 ${next.projects.length}개 · 배정 ${next.assignments.length}건 · 외부 과제 ${next.externalParticipations.length}건\n- 되돌릴 수 없습니다. 필요하면 먼저 JSON 백업을 내려받으세요.\n\n계속할까요?`,
      )
    ) {
      setImportMsg({ ok: true, lines: ['불러오기 취소 · 현재 데이터는 그대로'] });
      return;
    }
    appStore.getState().replaceDataset(next);
    setImportMsg({
      ok: true,
      lines: [
        `불러옴: ${file.name}`,
        ...(r.migratedFrom !== undefined ? [`이전 형식(version ${r.migratedFrom})을 최신 형식(version ${next.version})으로 변환`] : []),
        ...(r.notes ?? []),
      ],
    });
  };

  const clearAll = () => {
    if (window.confirm('모든 데이터를 삭제할까요?\n\n- 인력·과제·참여 배정과 설정이 이 브라우저에서 삭제됩니다.\n- 되돌릴 수 없습니다.')) void clearAllData();
  };

  const autoSavePart = (
        <Part title="자동저장">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={autoSave} onChange={(e) => toggleAutoSave(e.target.checked)} />
            입력 내용을 이 브라우저(IndexedDB)에 자동저장
          </label>
          <p className="text-slate-600">
            현재 상태: <SaveStatus />
          </p>
          <More>
            <li>저장 위치: 이 브라우저 안 (서버 전송 없음)</li>
            <li>끄면 저장된 데이터 삭제 · 공용 PC에서 사용 시 권장</li>
          </More>
        </Part>
  );
  const settlementPart = (
        <Part title="급여 정산 기능">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settlement} onChange={(e) => void setSettlement(e.target.checked)} />
            급여 정산 기능 사용
          </label>
          <More>
            <li>켜면 보이는 것: 월 단가 내역 · 일할·반월 · 반올림 · 재원별 계상표 · 협약 기준·별지 제3호서식 · 목표 금액 맞추기</li>
            <li>꺼도 데이터는 지우지 않음 · 연봉 입력과 추가 가능 인건비는 그대로 보임 · 이 선택은 브라우저에 저장</li>
          </More>
        </Part>
  );
  const minRatePart = (
        <Part title="신규 과제 검토">
          <label className="flex flex-wrap items-center gap-2">
            새 검토안의 최소 참여율 기본값
            <PercentInput ariaLabel="새 검토안의 최소 참여율 기본값" placeholder={String(DEFAULT_NEW_MIN_RATE)} value={newMinRate} onChange={(v) => void setNewMinRate(v)} />%
          </label>
          <p className="text-slate-600">비우면 {DEFAULT_NEW_MIN_RATE}% · 과제별 값은 공고에 맞춰 검토안의 '① 과제 정보'에서 정함 · 저장한 검토안과 기존 과제는 바뀌지 않음</p>
        </Part>
  );
  const hidePart = (
        <Part title="연봉 가리기">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={hideAmounts} onChange={(e) => void setHideAmounts(e.target.checked)} />
            인건비 금액도 가리기
          </label>
          <RevealAllButton />
          <More>
            <li>연봉과 사람별 추가 가능 인건비·최대 인건비는 늘 가린 상태로 시작 · 눈 버튼으로 그 사람만 보기 · 새로고침하면 다시 가림 · 합계는 늘 표시</li>
            <li>'인건비 금액도 가리기'는 급여 정산 화면에만 적용: 계산기 목록·과제별 표·합계, 과제 화면의 연차별 계상액 · 상세 결과와 '월별 금액·필요 인상률'의 금액은 그대로 · 이 선택은 브라우저에 저장</li>
            <li>켜면 화면 맨 위 눈 버튼으로 모든 화면의 연봉·금액을 한 번에 보거나 가림</li>
            <li>{HIDE_NOTE}</li>
          </More>
        </Part>
  );
  const samplePart = (
        <Part title="예시 데이터">
          <p className="text-slate-600">가상 인력 7명 · 과제 3개 (실존 인물·기관 아님) · 현재 데이터를 덮어씀</p>
          <button className={cx(btn.base, btn.secondary)} onClick={loadSample}>
            예시 데이터 불러오기
          </button>
        </Part>
  );
  const backupPart = (
        <Part title="백업">
          <div className="flex flex-wrap gap-2">
            <button className={cx(btn.base, btn.secondary)} onClick={backup}>
              JSON 백업 내려받기
            </button>
            <button className={cx(btn.base, btn.secondary)} onClick={() => fileRef.current?.click()}>
              JSON 불러오기
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              aria-label="백업 파일 선택"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void importFile(f);
              }}
            />
          </div>
          <p className="font-medium text-orange-800" data-testid="backup-salary-note">
            백업 파일에는 협약 기준 시점의 연봉도 포함됩니다. 공유하지 마세요
          </p>
          <More>
            <li>백업 파일: rnd-rate-backup-YYYYMMDD-HHmm.json (인력·급여 포함, 보관 주의) · 이전 이름(rnd-cost-backup-…)의 파일도 불러올 수 있음</li>
            <li>불러오기: 형식 검사 후 현재 데이터를 덮어씀 · 이전 버전 백업은 자동 변환</li>
          </More>
          {importMsg && (
            <div
              role={importMsg.ok ? 'status' : 'alert'}
              className={cx('rounded border px-2 py-1.5', importMsg.ok ? 'border-sage-200 bg-sage-50 text-slate-700' : 'border-red-300 bg-red-50 text-red-800')}
            >
              <p className={cx(!importMsg.ok && 'font-medium')}>{importMsg.lines[0]}</p>
              {importMsg.lines.length > 1 && (
                <ul className="mt-1 max-h-48 list-disc overflow-auto pl-5">
                  {importMsg.lines.slice(1).map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Part>
  );

  return (
    <div className="mx-auto max-w-[760px] space-y-4 text-sm">
      <CompanySection />
      <Card title="화면 표시" desc="무엇을 보이고 가릴지 정합니다 · 데이터는 바뀌지 않음">
        {hidePart}
        {settlementPart}
      </Card>
      <Card title="기본값" desc="새로 만들 때 처음 채워지는 값입니다">
        {minRatePart}
      </Card>
      <Card title="데이터" desc="모든 데이터는 이 브라우저 안에만 있습니다 · 중요한 데이터는 파일로 백업하세요">
        {backupPart}
        <Part title="엑셀">
          <ExcelImport />
        </Part>
        {samplePart}
        {autoSavePart}
      </Card>
      {confirmOff && <AutoSaveOffDialog onCancel={() => setConfirmOff(false)} onOff={turnOff} />}

      <details className={card} aria-label="규정 참고값">
        <summary className="cursor-pointer">
          <h3 className={cx(head, 'inline')}>규정 참고값 (읽기 전용)</h3>
          <span className="block text-slate-600">참여율 상한·3책5공 등 점검에 쓰는 수치와 근거</span>
        </summary>
        <div className="mt-3 space-y-3">
        <p className="rounded border border-orange-300 bg-orange-50 px-2 py-1 text-orange-900">
          수치는 해당 연도 연구개발비 사용 기준·전문기관 지침으로 확인 필요
        </p>
        {presets.map((p) => (
          <dl key={p.id} className="grid grid-cols-[13rem_1fr] gap-y-1">
            <dt className="text-slate-500">이름</dt>
            <dd>{p.label}</dd>
            <dt className="text-slate-500">월 참여율 합계 상한</dt>
            <dd>
              {p.maxTotalRate}%<Basis>연구개발비 사용 기준 제65조⑦</Basis>
            </dd>
            <dt className="text-slate-500">동시수행 과제 수 상한</dt>
            <dd>
              {p.maxConcurrentProjects}개<Basis>3책5공 · 국가연구개발혁신법 시행령</Basis>
            </dd>
            <dt className="text-slate-500">책임자 과제 수 상한</dt>
            <dd>
              {p.maxPIProjects}개<Basis>3책5공 · 국가연구개발혁신법 시행령</Basis>
            </dd>
            <dt className="text-slate-500">금액 처리</dt>
            <dd>
              {p.rounding.unit.toLocaleString('ko-KR')}원 미만 {ROUNDING_MODE[p.rounding.mode]}
              <Basis>기본값(이전 과제) · 새 과제는 과제마다 '천 원 · 구간 행별' · 전문기관 지침 확인</Basis>
            </dd>
            <dt className="text-slate-500">최종 참여율 자릿수</dt>
            <dd>
              {(() => {
                const f = p.finalRateRounding ?? DEFAULT_PRESET.finalRateRounding!;
                return `소수 ${f.decimals}자리 ${ROUNDING_MODE[f.mode]}`;
              })()}
              <Basis>최종 참여율 방식 과제에만 사용 · 임시 기본값 · 전문기관 지침 확인</Basis>
            </dd>
            <dt className="text-slate-500">연구수당 계상 한도</dt>
            <dd>
              연차 인건비 × {Math.round((p.researchAllowanceRate ?? DEFAULT_PRESET.researchAllowanceRate!) * 1000) / 10}%
              <Basis>연구개발비 사용 기준 제26조①: 수정인건비의 20% 이내 (미지급 인건비가 있으면 제외)</Basis>
            </dd>
            <dt className="text-slate-500">급여 갱신 알림 기준</dt>
            <dd>{p.salaryStaleMonths}개월</dd>
            <dt className="text-slate-500">4대보험 기관부담 추정 요율</dt>
            <dd>
              {Math.round(p.insuranceEmployerRate * 10000) / 100}%
              <Basis>이전 버전이 넣은 추정값의 요율 · 새로 추정하지 않음</Basis>
            </dd>
          </dl>
        ))}
        <div className="space-y-0.5 text-slate-600" data-testid="basis-notes">
          <p>과제마다 정하는 값의 근거</p>
          <ul className="list-disc pl-4">
            <li>현금 최소 비율 · 신규채용 인정 시작(기본 공고일 6개월 전): 사업별 공고 (과제 패널 › 추가 설정)</li>
            <li>재원 '현금' 인정 (신규채용 · 전문연구사업자 · 중앙행정기관 인정): 연구개발비 사용 기준 제65조④</li>
            <li>월 중 계산 '반월': 고시 기준이 아닌 기관 관행 — 전문기관 지침 확인</li>
          </ul>
          <p>수치 변경은 프리셋 파일(JSON)을 수정해야 합니다</p>
        </div>
        </div>
      </details>

      <section className={cx(card, 'space-y-3 border-red-400!')} aria-label="모든 데이터 삭제">
        <div>
          <h3 className={cx(head, 'text-red-800')}>모든 데이터 삭제</h3>
          <p className="text-slate-600">인력·과제·참여 배정·설정을 이 브라우저에서 모두 삭제하고 처음 화면으로 돌아갑니다 (되돌릴 수 없음)</p>
        </div>
        <button className={cx(btn.base, btn.danger)} onClick={clearAll}>
          모든 데이터 삭제
        </button>
      </section>
    </div>
  );
}

/** 프리셋 항목의 근거 조항 (C14) */
function Basis({ children }: { children: ReactNode }) {
  return <span className="block text-slate-500">근거: {children}</span>;
}

function AutoSaveOffDialog(props: { onCancel: () => void; onOff: (backup: boolean) => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30" onClick={props.onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="autosave-off-title"
        className="w-[26rem] space-y-3 rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && props.onCancel()}
      >
        <h3 id="autosave-off-title" className="text-base font-semibold">
          자동저장을 끌까요?
        </h3>
        <ul className="list-disc pl-5 text-sm text-slate-700">
          <li>이 브라우저에 저장된 데이터가 삭제됨</li>
          <li>이후 입력 내용은 탭을 닫거나 새로고침하면 사라짐</li>
          <li>지금 화면의 데이터는 유지</li>
        </ul>
        <div className="flex justify-end gap-2 pt-1">
          <button className={cx(btn.base, btn.secondary)} onClick={props.onCancel} autoFocus>
            취소
          </button>
          <button className={cx(btn.base, btn.secondary)} onClick={() => props.onOff(false)}>
            끄기
          </button>
          <button className={cx(btn.base, btn.primary)} onClick={() => props.onOff(true)}>
            JSON 백업 후 끄기
          </button>
        </div>
      </div>
    </div>
  );
}

/** 회사 설정: 재원 제안(신규채용 현금·전문연구사업자)에 쓰임 (D35) */
function CompanySection() {
  const company = useApp((s) => s.dataset.company);
  const setCompany = useApp((s) => s.setCompany);
  return (
    <Card title="회사 정보" desc="현금·현물 제안과 서식의 기관명에 쓰입니다">
      <label className="flex items-center gap-2">
        <span className="w-28 text-slate-600">회사명 (선택)</span>
        <input
          aria-label="회사명"
          className={inputCls}
          placeholder="별지 제3호서식의 연구개발기관명"
          value={company.name ?? ''}
          onChange={(e) => {
            const { name: _old, ...rest } = company;
            setCompany(e.target.value.trim() ? { ...rest, name: e.target.value } : rest);
          }}
        />
      </label>
      <label className="flex items-center gap-2">
        <span className="w-28 text-slate-600">기업 유형</span>
        <select
          aria-label="기업 유형"
          className={inputCls}
          value={company.size}
          onChange={(e) => setCompany({ ...company, size: e.target.value as CompanySize })}
        >
          {(Object.keys(COMPANY_SIZE_LABEL) as CompanySize[]).map((k) => (
            <option key={k} value={k}>
              {COMPANY_SIZE_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={company.specialistRegistered}
          onChange={(e) => setCompany({ ...company, specialistRegistered: e.target.checked })}
        />
        전문연구사업자 신고
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex flex-1 items-center gap-2">
          <span className="w-28 text-slate-600">현물 우선 직급</span>
          <input
            key={inKindPositions(company).join()}
            aria-label="현물 우선 직급"
            className={cx(inputCls, 'min-w-72 flex-1')}
            placeholder="쉼표로 구분 (비우면 직급이 있는 사람은 모두 현금 제안)"
            defaultValue={inKindPositions(company).join(', ')}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => {
              const list = [...new Set(e.target.value.split(/[,、·\n]/).map((t) => t.trim()).filter(Boolean))];
              if (list.join() !== inKindPositions(company).join()) setCompany({ ...company, inKindPositions: list });
              else e.target.value = list.join(', ');
            }}
          />
        </label>
        {company.inKindPositions && (
          <button
            type="button"
            className={btn.link}
            onClick={() => {
              const { inKindPositions: _old, ...rest } = company;
              setCompany(rest);
            }}
          >
            기본값으로
          </button>
        )}
      </div>
      <More>
        <li>중소·중견기업: 신규채용 인정 기간 안에 입사한 인원의 배정에 '현금-신규채용' 제안 · 대기업은 제안 안 함</li>
        <li>신고 시 모든 배정에서 '현금-전문연구사업자' 선택 가능 (기본은 현물) · {SPECIALIST_NOTICE}</li>
        <li>현물 우선 직급: 신규 과제 검토에서 지급구분을 현물로 제안하는 직급 · 관행일 뿐 규정이 아니며 사람마다 바꿀 수 있음</li>
        <li>{NEW_HIRE_NOTICE}</li>
      </More>
    </Card>
  );
}
