/**
 * 설정 › 백업·엑셀: 엑셀 가져오기 (양식 내려받기 → 채운 파일 불러오기 → 미리보기 → 덮어쓰기 확인).
 * 파일은 브라우저 안에서만 읽는다. 검증에 실패하면 현재 데이터는 그대로 두고 시트·행·열·사유를 보여준다.
 */
import { useRef, useState } from 'react';
import type { Dataset } from '../../domain/types';
import type { ImportError, ImportPreview } from '../../io/excelImport';
import { appStore, hasUserData } from '../../store';
import { IMPORT_TEMPLATE_URL, readExcelImport } from '../fileActions';
import { ExportButton } from '../components/ExportDialog';
import { More } from '../components/More';
import { btn, cx } from '../util';

type State =
  | { kind: 'idle' }
  | { kind: 'reading'; name: string }
  | { kind: 'errors'; name: string; errors: ImportError[] }
  | { kind: 'preview'; name: string; dataset: Dataset; companyProvided: boolean; preview: ImportPreview }
  | { kind: 'done'; text: string };

const counts = (d: Pick<Dataset, 'persons' | 'projects' | 'assignments' | 'externalParticipations'>) =>
  `인력 ${d.persons.length}명 · 과제 ${d.projects.length}개 · 배정 ${d.assignments.length}건 · 외부 과제 ${d.externalParticipations.length}건`;

export function ExcelImport() {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const fileRef = useRef<HTMLInputElement>(null);
  const undecided = state.kind === 'preview' ? state.dataset.assignments.filter((a) => a.rate === null).length : 0;

  const read = async (file: File) => {
    setState({ kind: 'reading', name: file.name });
    try {
      const r = await readExcelImport(file, appStore.getState().dataset.company);
      setState(r.ok ? { kind: 'preview', name: file.name, dataset: r.dataset, companyProvided: r.companyProvided, preview: r.preview } : { kind: 'errors', name: file.name, errors: r.errors });
    } catch {
      setState({ kind: 'errors', name: file.name, errors: [{ sheet: '(파일)', reason: '파일을 읽지 못함' }] });
    }
  };

  const apply = () => {
    if (state.kind !== 'preview') return;
    const cur = appStore.getState().dataset;
    // 엑셀 양식에는 협약 기준(D41)·가상 과제(D44)가 없어서 덮어쓰면 사라짐
    const snaps = cur.projects.reduce((n, p) => n + (p.agreements?.length ?? 0), 0);
    const scenarios = cur.capacityScenarios?.length ?? 0;
    const lost = [snaps > 0 ? `협약 기준 ${snaps}건` : '', scenarios > 0 ? `신규 과제 검토안 ${scenarios}건` : ''].filter(Boolean).join(' · ');
    const snapLine = lost ? `\n- ${lost}도 지워집니다 (엑셀 양식에 없음). JSON 백업을 먼저 받으세요.` : '';
    const ok = window.confirm(
      `현재 데이터를 덮어씁니다.\n\n- 현재: ${hasUserData(cur) ? counts(cur) : '데이터 없음'}\n- 불러올 파일: ${counts(state.dataset)}${snapLine}\n- 되돌릴 수 없습니다. 필요하면 먼저 JSON 백업을 내려받으세요.\n\n계속할까요?`,
    );
    if (!ok) return;
    // 파일의 '회사' 시트에 행이 있으면 그 값, 없으면(이전 양식·빈 시트) 지금 회사 설정을 유지. 현물 우선 직급은 양식에 없어 늘 유지 (D77)
    const { inKindPositions } = cur.company;
    const company = state.companyProvided ? { ...state.dataset.company, ...(inKindPositions ? { inKindPositions } : {}) } : cur.company;
    appStore.getState().replaceDataset({ ...state.dataset, company });
    setState({ kind: 'done', text: `불러옴: ${state.name} (${counts(state.dataset)})` });
  };

  return (
    <div className="space-y-2" aria-label="엑셀 가져오기">
      <div className="flex flex-wrap items-center gap-2">
        <a className={cx(btn.base, btn.secondary)} href={IMPORT_TEMPLATE_URL} download="import-template.xlsx">
          양식 내려받기
        </a>
        <button className={cx(btn.base, btn.secondary)} disabled={state.kind === 'reading'} onClick={() => fileRef.current?.click()}>
          {state.kind === 'reading' ? '읽는 중…' : '엑셀 불러오기'}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          aria-label="엑셀 파일 선택"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void read(f);
          }}
        />
        <ExportButton />
      </div>
      <p className="text-slate-600" role="note">
        파일은 이 브라우저 안에서만 읽히며 서버로 전송되지 않습니다. 사용 후 모든 데이터 삭제를 권장합니다
      </p>
      <More>
        <li>내보내기: 참여율 현황 · 저장한 검토안 (급여 정산 기능을 켜면 계상표 등도) · 내보낼 때 연봉을 뺄 수 있음</li>
        <li>양식: 인력 · 급여 · 과제 · 배정 · 휴직 · 외부참여 시트, 이름과 과제번호로 연결 (머리글에 마우스를 올리면 형식)</li>
        <li>배정의 연차별 참여율: 빈칸 = 미참여 · 미정(또는 ?) = 참여율 모름 · 0 = 불참 (참여율 현황 표와 같음)</li>
        <li>배정의 재원: 전문연구사업자로 신고했으면 '현금'만 적어도 됨 (신규채용 요건에 맞으면 현금-신규채용, 아니면 현금-전문연구사업자)</li>
        <li>급여 시트는 비워도 됨: 연봉 미입력 인원은 금액 없이 참여율만 점검</li>
      </More>

      {state.kind === 'errors' && (
        <div role="alert" className="space-y-1 rounded border border-red-300 bg-red-50 px-2 py-1.5 text-[13px] text-red-900">
          <p className="font-medium">
            '{state.name}'을(를) 불러오지 못함 · 현재 데이터는 그대로 · 오류 {state.errors.length}건
          </p>
          <div className="max-h-64 overflow-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="text-red-800">
                  <th className="pr-2 font-medium">시트</th>
                  <th className="pr-2 font-medium">행</th>
                  <th className="pr-2 font-medium">열</th>
                  <th className="font-medium">사유</th>
                </tr>
              </thead>
              <tbody>
                {state.errors.map((e, i) => (
                  <tr key={i} className="align-top">
                    <td className="pr-2 whitespace-nowrap">{e.sheet}</td>
                    <td className="num pr-2">{e.row ?? ''}</td>
                    <td className="pr-2 whitespace-nowrap">{e.col ?? ''}</td>
                    <td>{e.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {state.kind === 'preview' && (
        <div role="status" aria-label="불러오기 미리보기" className="space-y-1.5 rounded border border-brand-200 bg-brand-50 px-3 py-2 text-[13px] text-slate-800">
          <p className="font-medium">미리보기: {state.name} (아직 반영 안 됨)</p>
          <dl className="num grid grid-cols-[9rem_1fr] gap-y-0.5">
            <dt className="text-slate-600">인력</dt>
            <dd data-testid="preview-persons">{state.preview.persons}명</dd>
            <dt className="text-slate-600">과제</dt>
            <dd data-testid="preview-projects">{state.preview.projects}개</dd>
            <dt className="text-slate-600">배정</dt>
            <dd data-testid="preview-assignments">
              {state.preview.assignments}건{undecided > 0 && ` · 참여율 미정 ${undecided}건 (금액 제외)`}
            </dd>
            <dt className="text-slate-600">연봉 미입력 인원</dt>
            <dd data-testid="preview-nosalary" className={cx(state.preview.noSalaryPersons > 0 && 'font-medium text-orange-800')}>
              {state.preview.noSalaryPersons}명{state.preview.noSalaryPersons > 0 && ' (금액 계산 안 함, 참여율은 점검)'}
            </dd>
            <dt className="text-slate-600">휴직 · 외부 과제</dt>
            <dd>
              {state.preview.leaves}건 · {state.preview.externals}건
            </dd>
            <dt className="text-slate-600">급여 이력</dt>
            <dd>
              {state.preview.salaryRecords}건{state.preview.noInsurancePersons > 0 && ` · 4대보험·퇴직급여충당금 미입력 ${state.preview.noInsurancePersons}명 (빼고 계산)`}
            </dd>
          </dl>
          <div className="flex gap-2 pt-1">
            <button className={cx(btn.base, btn.primary)} onClick={apply}>
              불러오기
            </button>
            <button className={cx(btn.base, btn.secondary)} onClick={() => setState({ kind: 'idle' })}>
              취소
            </button>
          </div>
        </div>
      )}

      {state.kind === 'done' && (
        <p role="status" className="rounded border border-sage-200 bg-sage-50 px-2 py-1.5 text-[13px] text-slate-700">
          {state.text}
        </p>
      )}
    </div>
  );
}
