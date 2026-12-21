/** 오른쪽 고정 패널: 전체 기간 총 인건비 · 과제별 배분 · 규정 상한 자동 점검 · 검증 목록 · 상세 결과 바로가기 */
import type { Dataset, IssueCode } from '../../domain/types';
import type { CostReport } from '../../engine/report';
import { DEFAULT_PRESET, resolvePreset } from '../../rules';
import { IssueBar } from '../components/IssueBar';
import { navStore } from '../nav';
import { cx, fmtNum } from '../util';
import { projectColor } from './model';

const ROUNDING_MODE = { floor: '절사', round: '반올림', ceil: '올림' } as const;

export function SummaryPanel({ dataset: d, report: r }: { dataset: Dataset; report: CostReport }) {
  const preset = resolvePreset(d.presets, DEFAULT_PRESET.id);
  const roundings = new Set(d.projects.map((p) => JSON.stringify(resolvePreset(d.presets, p.rulePresetId).rounding)));
  const rounding = roundings.size <= 1 ? (d.projects[0] ? resolvePreset(d.presets, d.projects[0].rulePresetId).rounding : preset.rounding) : undefined;
  const estimatedPeople = d.persons.filter((p) => p.salaryHistory.some((s) => (s.estimated?.length ?? 0) > 0)).length;
  const peopleWith = (code: IssueCode) => new Set(r.issues.filter((i) => i.code === code).map((i) => i.personId)).size;
  const otherErrors = r.issues.filter((i) => i.level === 'error' && i.code !== 'RATE_OVER').length;
  const projectWarnings = r.issues.filter((i) => i.code === 'CAP_OVER' || i.code === 'CASH_RATIO').length;
  const checks: { label: string; value: string; tone: 'ok' | 'error' | 'warning' }[] = [
    rateCheck(`월 참여율 합계 상한(${preset.maxTotalRate}%)`, peopleWith('RATE_OVER'), 'error'),
    rateCheck(`동시수행 과제 수 상한(${preset.maxConcurrentProjects}개)`, peopleWith('CONCURRENT_OVER'), 'warning'),
    rateCheck(`책임자 과제 수 상한(${preset.maxPIProjects}개)`, peopleWith('PI_OVER'), 'warning'),
    { label: '계상 제외 등 기타 오류', value: otherErrors ? `${otherErrors}건` : '없음', tone: otherErrors ? 'error' : 'ok' },
    { label: '인건비 한도·현금 비율', value: projectWarnings ? `경고 ${projectWarnings}건` : '모두 충족', tone: projectWarnings ? 'warning' : 'ok' },
  ];
  const needsCheck = checks.some((c) => c.tone !== 'ok');
  const total = r.total.total;

  return (
    <aside className="space-y-4 rounded-2xl border border-sage-200 bg-white p-5 shadow-sm" aria-label="계산 결과 요약">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-brand-700">실시간 계산 결과</p>
          <h2 className="text-lg font-bold">전체 기간 총 인건비</h2>
        </div>
        <span className="rounded-full bg-sage-100 px-2.5 py-0.5 text-xs text-slate-600">
          {rounding ? `${fmtNum(rounding.unit)}원 미만 ${ROUNDING_MODE[rounding.mode]}` : '과제별 반올림 규칙'}
        </span>
      </div>

      <div className="space-y-2 rounded-2xl bg-sage-100 p-4">
        <div className="flex justify-between text-xs text-slate-600">
          <span>계상 총액 (현금 + 현물)</span>
          <span className="num">
            연구원 {d.persons.length}명 · 과제 {d.projects.length}건
          </span>
        </div>
        <p className="num text-[1.7rem] leading-tight font-bold tracking-tight whitespace-nowrap text-brand-800">
          <span data-testid="panel-total">{fmtNum(total)}원</span>
          {!r.isComplete && <span className="ml-2 align-middle text-sm font-semibold whitespace-nowrap text-red-700">미완성</span>}
        </p>
        <p className="num text-xs text-slate-600" data-testid="panel-cash-inkind">
          현금 {fmtNum(r.total.cash)} · 현물 {fmtNum(r.total.inKind)}
        </p>
        <div className="border-t border-sage-300 pt-2 text-xs text-slate-600">
          4대보험 기관부담분·퇴직급여충당금은 인력별 '포함' 체크대로 계상
          {estimatedPeople > 0 && <span className="ml-1 font-medium text-orange-700">· {estimatedPeople}명 추정값</span>}
        </div>
      </div>

      <p className="text-xs text-slate-500">
        연차별 금액은{' '}
        <button type="button" className="text-brand-700 hover:underline" onClick={() => navStore.getState().showDetail('table')}>
          상세 결과 › 계상표
        </button>
        , 월별 참여율은{' '}
        <button type="button" className="text-brand-700 hover:underline" onClick={() => navStore.getState().showDetail('heatmap')}>
          상세 결과 › 참여율 현황
        </button>
      </p>

      <div className="space-y-2">
        <h3 className="font-semibold">과제별 인건비 배분</h3>
        {r.projects.map((pr) => {
          const p = d.projects.find((x) => x.id === pr.projectId)!;
          const share = total > 0 ? pr.total.total / total : 0;
          return (
            <div key={pr.projectId} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: projectColor(d, p.id) }} />
                  <span className="truncate">{p.name || '(과제명 없음)'}</span>
                </span>
                <span className="num shrink-0 text-xs text-slate-700" data-testid={`panel-project-${p.id}`}>
                  {fmtNum(pr.total.total)}원 ({Math.round(share * 100)}%)
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-sage-200">
                <div className="h-full rounded-full" style={{ width: `${share * 100}%`, background: projectColor(d, p.id) }} />
              </div>
            </div>
          );
        })}
        {r.projects.length === 0 && <p className="text-xs text-slate-500">등록된 과제 없음</p>}
      </div>

      <div className="space-y-1.5 rounded-2xl bg-sage-100 p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">규정 상한 자동 점검</h3>
          <span className={cx('rounded-full px-2 py-0.5 text-xs', needsCheck ? 'bg-red-100 text-red-800' : 'bg-brand-100 text-brand-800')}>
            {needsCheck ? '확인 필요' : '이상 없음'}
          </span>
        </div>
        <p className="text-[11px] text-slate-500">전체 기간 기준 · 수치는 설정의 기본 프리셋 (지침 확인 필요)</p>
        {checks.map((c) => (
          <div key={c.label} className="flex justify-between text-sm">
            <span className="text-slate-600">{c.label}</span>
            <span className={cx('num font-medium', c.tone === 'error' ? 'text-red-700' : c.tone === 'warning' ? 'text-orange-700' : 'text-brand-700')}>{c.value}</span>
          </div>
        ))}
        <div className="border-t border-sage-300 pt-1">
          <IssueBar inline />
        </div>
      </div>

      <button
        type="button"
        className="w-full rounded-full bg-brand-700 py-2.5 font-semibold text-white hover:bg-brand-800"
        onClick={() => navStore.getState().showDetail('table')}
      >
        상세 결과 및 내역 보기 →
      </button>
    </aside>
  );
}

function rateCheck(label: string, people: number, tone: 'error' | 'warning') {
  return { label, value: people > 0 ? `${people}명 초과` : '모두 충족', tone: people > 0 ? tone : ('ok' as const) };
}
