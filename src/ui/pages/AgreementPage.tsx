/**
 * 상세 결과 › 협약 비교 (B4, D43): 별지 제3호서식(A4 인쇄용 보기) · 당초·변경 비교표.
 * 값은 엑셀과 같은 순수 함수(io/agreementForms.ts)에서. 인쇄는 브라우저 인쇄(PDF 저장 포함), .print-area만 출력.
 */
import { useState } from 'react';
import { buildComparison, buildForm3, COMPANY_NAME_MISSING, FORM3_COLUMNS, FORM3_NOTES, FORM3_TITLE, hasCash, type Comparison, type Form3, type Form3Amounts } from '../../io/agreementForms';
import { useApp } from '../../store';
import { navStore } from '../nav';
import { HIDE_NOTE, RevealAllButton, Secret } from '../components/Secret';
import { btn, cx, fmtNum, getReport, inputCls } from '../util';

const todayIso = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export function AgreementPage() {
  const dataset = useApp((s) => s.dataset);
  const result = getReport(dataset);
  const [picked, setPicked] = useState<string | undefined>();
  if (!result.ok) return null;
  const report = result.report;
  const candidates = dataset.projects.filter((p) => hasCash(report, p) || (p.agreements?.length ?? 0) > 0);
  if (candidates.length === 0) {
    return <p className="rounded-xl bg-white p-4 text-sm text-slate-600">현금 계상 인건비나 협약 기준이 있는 과제가 없음 · 별지 제3호서식은 현금(신규채용·전문연구사업자·중앙행정기관 인정) 인건비가 있는 과제만</p>;
  }
  const project = candidates.find((p) => p.id === picked) ?? candidates[0]!;
  const form = hasCash(report, project) ? buildForm3(dataset, report, project.id, todayIso()) : undefined;
  const cmp = buildComparison(dataset, report, project.id);

  return (
    <div className="mx-auto max-w-[1200px] space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-1">
          과제
          <select aria-label="협약 비교 과제" className={inputCls} value={project.id} onChange={(e) => setPicked(e.target.value)}>
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name || p.code}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="text-brand-700 underline underline-offset-2" onClick={() => navStore.getState().openPanel({ kind: 'project', id: project.id })}>
          과제 패널 › 협약 기준
        </button>
        {!report.isComplete && <span className="font-semibold text-red-700">미완성 · 오류 {report.errorCount}건</span>}
        <span className="text-[13px] text-slate-500">엑셀 내려받기에도 같은 값(시트 '별지3_…' · '당초·변경 비교')</span>
      </div>

      {form ? <Form3View form={form} /> : <p className="text-sm text-slate-600">이 과제는 현금 인건비가 없어 별지 제3호서식 대상 아님</p>}
      {cmp ? <ComparisonView c={cmp} /> : <p className="rounded-xl bg-white p-3 text-sm text-slate-600" data-testid="comparison-none">협약 기준 미저장 · 과제 패널에서 '협약 기준으로 저장'하면 당초·변경 비교표가 나옵니다</p>}
    </div>
  );
}

function Form3View({ form }: { form: Form3 }) {
  const cols = [...FORM3_COLUMNS.map((c) => c.label), '합계 (A + B + C)'];
  const vals = (o: Form3Amounts | undefined, c: Form3Amounts) =>
    (['A', 'B', 'C', 'sum'] as const).flatMap((k) => [
      <td key={`${k}o`} className="text-right tabular-nums">
        {o ? fmtNum(o[k]) : ''}
      </td>,
      <td key={`${k}c`} className="text-right tabular-nums">
        {fmtNum(c[k])}
      </td>,
    ]);
  // 단계 칸 세로 병합: 단계 계 행부터 그 단계 연차 행까지
  const span = (i: number) => {
    let n = 1;
    while (form.rows[i + n]?.kind === 'year' && form.rows[i + n]?.stage === form.rows[i]!.stage) n++;
    return n;
  };
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-bold">A4 인쇄용 보기 · 별지 제3호서식</h2>
        <button type="button" className={cx(btn.base, btn.secondary)} onClick={() => window.print()}>
          인쇄 · PDF 저장
        </button>
        {!form.agreement && <span className="text-[13px] font-medium text-orange-800">협약 기준 미저장 · 원래계획 빈칸</span>}
      </div>
      {!form.orgName && (
        <p className="rounded border border-orange-300 bg-orange-50 px-3 py-1.5 text-[13px] text-orange-900" data-testid="company-name-missing">
          {COMPANY_NAME_MISSING}{' '}
          <button type="button" className="font-medium underline underline-offset-2" onClick={() => navStore.getState().setTab('settings')}>
            설정으로
          </button>
        </p>
      )}
      <div className="print-area form-sheet mx-auto w-[210mm] max-w-full space-y-3 bg-white p-[12mm] text-slate-900 shadow" data-testid="form3">
        <p className="text-[11px]">■ 국가연구개발사업 연구개발비 사용 기준 [별지 제3호서식]</p>
        <h3 className="text-center text-lg font-bold">{FORM3_TITLE}</h3>
        <p className="text-sm font-semibold">1. 연구개발과제 현황</p>
        <table>
          <tbody>
            <tr>
              <th className="w-28">사업명</th>
              <td colSpan={4}>{form.businessName}</td>
            </tr>
            <tr>
              <th>연구개발과제명</th>
              <td colSpan={4}>{form.projectName}</td>
            </tr>
            <tr>
              <th>연구개발기관명</th>
              <td colSpan={4}>{form.orgName}</td>
            </tr>
            <tr>
              <th>연구책임자</th>
              <th className="w-16">소속</th>
              <td>{form.piAffiliation}</td>
              <th className="w-16">성명</th>
              <td>{form.piName}</td>
            </tr>
            {[['전체', form.periodText] as const, ...form.stagePeriods.map((s) => [s.name, s.text] as const)].map(([k, v], i, all) => (
              <tr key={k}>
                {i === 0 && <th rowSpan={all.length}>연구개발기간</th>}
                <th>{k}</th>
                <td colSpan={3}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-sm font-semibold">
          2. 영리기관의 연구자 인건비 현금 계상 내역 <span className="font-normal">(단위: 천 원)</span>
        </p>
        <table data-testid="form3-body" className="table-fixed">
          <colgroup>
            <col className="w-[8%]" />
            <col className="w-[8%]" />
            {Array.from({ length: 8 }, (_, i) => (
              <col key={i} className="w-[10.5%]" />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={2} colSpan={2}>
                구분
              </th>
              {cols.map((c) => (
                <th key={c} colSpan={2}>
                  {c}
                </th>
              ))}
            </tr>
            <tr>
              {cols.flatMap((c) => [<th key={`${c}o`}>원래계획 금액</th>, <th key={`${c}c`}>변경 후 금액</th>])}
            </tr>
          </thead>
          <tbody>
            {form.rows.map((r, i) => (
              <tr key={i} data-testid={`form3-row-${i}`}>
                {r.kind === 'total' && <th colSpan={2}>전체기간</th>}
                {r.kind === 'stage' && (
                  <>
                    <th rowSpan={span(i)}>{r.stage}</th>
                    <th>계</th>
                  </>
                )}
                {r.kind === 'year' && (r.stage ? <th>{r.label}</th> : <th colSpan={2}>{r.label}</th>)}
                {vals(r.original, r.changed)}
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="space-y-0.5 text-[10px] leading-snug">
          {FORM3_NOTES.map((n) => (
            <li key={n} className="whitespace-pre-wrap">
              {n}
            </li>
          ))}
        </ul>
        <div className="space-y-2 pt-4 text-sm">
          <p className="text-right">년 &nbsp;&nbsp;&nbsp;&nbsp; 월 &nbsp;&nbsp;&nbsp;&nbsp; 일</p>
          <p>
            연구책임자: <span className="inline-block w-56 text-center">(성명)</span> (인)
          </p>
          <p>
            연구개발기관: <span className="inline-block w-56 text-center">(기관장 직위·성명)</span> (직인)
          </p>
          <p className="pt-2 text-right font-semibold">{form.recipient}의 장 귀하</p>
        </div>
      </div>
      <p className="text-[13px] text-slate-500">
        원래계획 = 가장 최근 협약 기준{form.agreement ? ` '${form.agreement.label}' (${form.agreement.savedAt.replace('T', ' ')})` : ''} · 변경 후 = 지금 계산 · 천 원 미만 절사 후 합계를 다시 냄 · 현물은 서식에 없음 · 각주는 서식 원문(A·B의 '제64조제4항'은 본문 제65조④)
      </p>
    </section>
  );
}

function ComparisonView({ c }: { c: Comparison }) {
  const head = ['인력구분', '직급', '성명', '연봉', '참여기간', '참여율', '지급액'];
  return (
    <section className="space-y-2 rounded-xl bg-white p-4" data-testid="comparison">
      <h2 className="text-base font-bold">
        당초·변경 비교 <span className="text-sm font-normal text-slate-600">(천 원 · 당초 = 협약 기준 '{c.agreement.label}', 변경 = 지금)</span>
      </h2>
      <p className="flex flex-wrap items-center gap-2 text-[13px] text-slate-600">
        <RevealAllButton /> {HIDE_NOTE}
      </p>
      {c.note && <p className="text-[13px] text-slate-600">{c.note}</p>}
      {c.years.map((y) => (
        <div key={y.projectYear} className="form-sheet overflow-x-auto">
          <p className="mb-1 text-sm font-semibold">{y.projectYear}차년도</p>
          <table data-testid={`comparison-${y.projectYear}`}>
            <thead>
              <tr>
                <th colSpan={7}>당초</th>
                <th colSpan={7}>변경</th>
              </tr>
              <tr>
                {[...head, ...head].map((h, i) => (
                  <th key={i}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: Math.max(y.before.length, y.after.length) }, (_, i) => (
                <tr key={i} className="tabular-nums">
                  {[y.before[i], y.after[i]].flatMap((x, side) =>
                    x
                      ? [
                          <td key={`${side}f`}>{x.fund}</td>,
                          <td key={`${side}p`}>{x.position}</td>,
                          <td key={`${side}n`}>{x.name}</td>,
                          <td key={`${side}s`} className="text-right">
                            <Secret text={fmtNum(x.salary)} label={`${x.name} ${side === 0 ? '당초' : '변경'} 연봉`} />
                          </td>,
                          <td key={`${side}d`}>{x.period}</td>,
                          <td key={`${side}r`} className="text-right">
                            {x.rate.toFixed(2)}%
                          </td>,
                          <td key={`${side}a`} className="text-right">
                            {fmtNum(x.amount)}
                          </td>,
                        ]
                      : [<td key={`${side}e`} colSpan={7} />],
                  )}
                </tr>
              ))}
              <tr className="font-semibold tabular-nums">
                <th colSpan={6}>합계</th>
                <td className="text-right" data-testid={`comparison-before-${y.projectYear}`}>
                  {fmtNum(y.beforeTotal)}
                </td>
                <th colSpan={6}>합계</th>
                <td className={cx('text-right', y.afterTotal !== y.beforeTotal && 'text-brand-800')} data-testid={`comparison-after-${y.projectYear}`}>
                  {fmtNum(y.afterTotal)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}
