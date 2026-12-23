/**
 * 계산기 요약 (C10, D40): 왼쪽 과제별 표(현재 연차 계상액 · 협약 인건비 · 연구수당 한도), 오른쪽 '확인 필요'.
 * 총액은 표 아래 작은 한 줄 '등록 과제 전체 기간 합계 · 현금 · 현물 · 상태'.
 */
import type { Dataset } from '../../domain/types';
import { missingText, type CostReport } from '../../engine/report';
import { projectTags } from '../calculator/tags';
import { MASK, Secret, useAmountsHidden } from '../components/Secret';
import { TagList } from '../components/Tag';
import { navStore } from '../nav';
import { cx, fmtNum } from '../util';
import type { summarize } from './model';
import { agreedDetail, agreedText, allowanceRateOf, projectTable, type ProjectTableRow } from './projectTable';

const card = 'rounded-2xl border bg-white p-5 text-left';
const pct = (x: number) => `${Math.floor(x * 10) / 10}%`;

function yearLabel(row: ProjectTableRow): string {
  const y = row.current;
  if (!y) return '기간 미입력';
  const range = `${y.start}~${y.end}`;
  if (row.state === 'before') return `시작 전 · ${y.year}차년도 ${range}`;
  if (row.state === 'after') return `종료 · ${y.year}차년도 ${range}`;
  return `${y.year}차년도 ${range}`;
}

export function SummaryCards(props: {
  d: Dataset;
  r: CostReport;
  sum: ReturnType<typeof summarize>;
  today: string;
  hasAssignments: boolean;
  projectFilter: string;
  onCheck: () => void;
  onProject: (projectId: string) => void;
}) {
  const { d, r, sum } = props;
  const check = sum.errorPersons + sum.warningPersons;
  const amountsHidden = useAmountsHidden();
  const missing = missingText(sum.missing);
  const rows = projectTable(d, r, props.today);
  const rates = [...new Set(d.projects.map((p) => allowanceRateOf(d, p)))];
  const ratePct = rates.length === 1 ? `${Math.round(rates[0]! * 1000) / 10}%` : '프리셋 비율';

  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(220px,1fr)]">
      <section className={cx(card, 'border-sage-200')} aria-label="과제별 인건비">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-[13px] text-slate-600">과제별 인건비 · 현재 연차 (오늘 {props.today} 기준)</p>
          <button type="button" className="text-[13px] text-brand-700 hover:underline" onClick={() => navStore.getState().showDetail('table')}>
            계상표 ›
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500" data-testid="project-summary">
            과제 없음
          </p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm" data-testid="project-summary">
              <thead>
                <tr className="border-b border-sage-200 text-left text-[13px] text-slate-500">
                  <th className="py-1.5 pr-3 font-normal">과제</th>
                  <th className="py-1.5 pr-3 font-normal">현재 연차 (기간)</th>
                  <th className="py-1.5 pr-3 text-right font-normal">계상액</th>
                  <th className="py-1.5 pr-3 text-right font-normal">협약 인건비</th>
                  <th className="py-1.5 pr-3 text-right font-normal">협약 대비</th>
                  <th className="py-1.5 text-right font-normal" title="고시 제26조①: 수정인건비의 20% 이내(미지급 인건비가 있으면 제외)">
                    연구수당 한도
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const y = row.current;
                  const p = d.projects.find((x) => x.id === row.projectId)!;
                  const selected = props.projectFilter === row.projectId;
                  return (
                    <tr
                      key={row.projectId}
                      data-testid={`project-row-${row.projectId}`}
                      aria-selected={selected}
                      className={cx('cursor-pointer border-b border-sage-100 align-top last:border-0', selected ? 'bg-brand-50' : 'hover:bg-sage-50')}
                      title="누르면 이 과제 참여 인원만 목록에 표시"
                      onClick={() => props.onProject(row.projectId)}
                    >
                      <td className="py-1.5 pr-3">
                        <button
                          type="button"
                          className="text-left font-medium hover:text-brand-700 hover:underline"
                          title="과제 정보 열기"
                          onClick={(e) => {
                            e.stopPropagation();
                            navStore.getState().openPanel({ kind: 'project', id: row.projectId });
                          }}
                        >
                          {row.name}
                        </button>
                        <div className="mt-0.5">
                          <TagList tags={projectTags(p, d.persons)} />
                        </div>
                      </td>
                      <td className={cx('py-1.5 pr-3 text-[13px] tabular-nums', row.state === 'current' ? 'text-slate-700' : 'text-slate-500')}>{yearLabel(row)}</td>
                      <td className="num py-1.5 pr-3 text-right" data-testid={`project-year-amount-${row.projectId}`}>
                        {y ? <Secret kind="amount" text={fmtNum(y.amount)} label={`${row.name} 계상액`} /> : '-'}
                        {y?.missing && (
                          <span className="block text-[13px] text-orange-700" data-testid={`project-missing-${row.projectId}`}>
                            {y.missing}
                          </span>
                        )}
                      </td>
                      <td className="num py-1.5 pr-3 text-right text-slate-600" title={y && !amountsHidden ? agreedDetail(y) : undefined} data-testid={`project-agreed-${row.projectId}`}>
                        {y && agreedText(y) !== undefined ? <Secret kind="amount" text={agreedText(y)!} label={`${row.name} 협약 인건비`} /> : <span className="text-[13px] text-slate-400">미입력</span>}
                      </td>
                      <td className={cx('num py-1.5 pr-3 text-right', y?.overCap ? 'font-semibold text-red-700' : 'text-slate-600')} data-testid={`project-cap-pct-${row.projectId}`}>
                        {y?.capPct !== undefined ? pct(y.capPct) : y?.overText ? '' : '-'}
                        {y?.overText && <span className="block whitespace-nowrap text-[13px]">{y.overText}</span>}
                      </td>
                      <td className="num py-1.5 text-right text-slate-600" data-testid={`project-allowance-${row.projectId}`}>
                        {y ? <Secret kind="amount" text={fmtNum(y.allowance)} label={`${row.name} 연구수당 한도`} /> : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="num mt-3 border-t border-sage-100 pt-2 text-[13px] text-slate-600">
          등록 과제 전체 기간 합계 <span data-testid="total"><Secret kind="amount" text={`${fmtNum(r.total.total)}원`} label="전체 기간 합계" /></span>
          {' · '}
          <span data-testid="cash-inkind">
            <Secret kind="amount" text={`현금 ${fmtNum(r.total.cash)} · 현물 ${fmtNum(r.total.inKind)}`} maskedText={`현금 ${MASK} · 현물 ${MASK}`} label="현금·현물 합계" />
          </span>
          {' · '}
          <Completeness r={r} sum={sum} hasAssignments={props.hasAssignments} />
          {missing && (
            <span className="text-orange-700" data-testid="total-missing">
              {' · '}
              {missing}
            </span>
          )}
        </p>
        <p className="mt-1 text-[13px] text-slate-500">
          연구수당 한도 = 연차 인건비(현금 + 현물) × {ratePct} · 고시 제26조①: 수정인건비의 20% 이내(미지급 인건비가 있으면 제외)
        </p>
      </section>

      <section
        role="button"
        tabIndex={0}
        aria-label={`확인 필요 ${check}명`}
        onClick={props.onCheck}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), props.onCheck())}
        className={cx(card, 'cursor-pointer', check > 0 ? 'border-red-300 hover:bg-red-50/40' : 'border-sage-200 hover:bg-sage-50')}
      >
        <p className={cx('text-[13px]', check > 0 ? 'text-red-700' : 'text-slate-600')}>확인 필요</p>
        <p className={cx('num mt-2 text-[2rem] leading-tight font-bold', check > 0 ? 'text-red-700' : 'text-slate-700')} data-testid="check-count">
          {check}명
        </p>
        <p className="mt-1 text-[13px] text-slate-600" data-testid="check-detail">
          오류 {sum.errorPersons}명 · 경고 {sum.warningPersons}명
          {sum.projectWarnings > 0 && (
            <>
              {' · '}
              <button
                type="button"
                className="text-orange-700 underline-offset-2 hover:underline"
                onClick={(e) => {
                  e.stopPropagation();
                  navStore.getState().showDetail('issues', { issueLevel: 'warning' });
                }}
              >
                과제 경고 {sum.projectWarnings}건
              </button>
            </>
          )}
        </p>
      </section>
    </div>
  );
}

function Completeness(props: { r: CostReport; sum: ReturnType<typeof summarize>; hasAssignments: boolean }) {
  const { r, sum } = props;
  if (!r.isComplete)
    return (
      <span className="font-medium text-red-700" data-testid="completeness">
        미완성 · 오류 {sum.errorPersons > 0 ? `${sum.errorPersons}명` : `${r.errorCount}건`}
      </span>
    );
  if (sum.missing.undecidedAssignments > 0)
    return (
      <span className="font-medium text-orange-700" data-testid="completeness">
        참여율 입력 중
      </span>
    );
  return props.hasAssignments ? (
    <span className="font-medium text-brand-700" data-testid="completeness">
      확정
    </span>
  ) : (
    <span className="text-slate-500" data-testid="completeness">
      입력 전
    </span>
  );
}
