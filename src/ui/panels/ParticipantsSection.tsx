/**
 * 과제 패널 › 참여 인원 (수정 묶음 A2·A3, D54): 인원 불러오기 + 사람 × 연차별 참여율 표.
 * - 저장된 과제에만 보이고, 고치면 바로 저장소에 반영된다 (과제 정보의 [저장]과 별개).
 * - 빈칸 = 참여율 미정(금액 제외), 0 = 불참. 금액은 엔진 셀 값.
 * - 연봉은 인력 정보라 다른 과제에도 반영된다. 급여 이력이 여러 건이거나 항목별로 넣은 사람은 인력 상세에서 고친다.
 */
import { useState, type KeyboardEvent } from 'react';
import type { Assignment, FundSource, Person, Project, Role } from '../../domain/types';
import { addPeople, autoPeriod, setYearRate, yearCells, type YearCell } from '../../engine/yearRates';
import type { CostReport } from '../../engine/report';
import { FUND_SOURCE_LABEL, selectableFundSources } from '../../engine/suggest';
import { useApp } from '../../store';
import { AssignmentPopover } from '../calculator/AssignmentPopover';
import { parseRate, thisMonth } from '../calculator/model';
import { navStore } from '../nav';
import { annualLock, currentAnnual, readWon, setAnnual } from '../people/model';
import { btn, cx, fmtNum, getReport, inputCls, newId } from '../util';
import { Section } from './SidePanel';

const personName = (p: Person) => p.name || '(이름 없음)';

export function ParticipantsSection({ project }: { project: Project }) {
  const d = useApp((s) => s.dataset);
  const setAssignments = useApp((s) => s.setAssignments);
  const upsertPerson = useApp((s) => s.upsertPerson);
  const [picking, setPicking] = useState(false);
  const [popover, setPopover] = useState<{ personId: string; anchor: DOMRect }>();
  const result = getReport(d);
  const people = d.persons.filter((p) => d.assignments.some((a) => a.projectId === project.id && a.personId === p.id));
  const years = [...project.periods].sort((a, b) => a.year - b.year);
  const mine = (personId: string) => d.assignments.filter((a) => a.projectId === project.id && a.personId === personId);
  const patchMine = (personId: string, patch: Partial<Assignment>) =>
    setAssignments((x) => x.assignments.map((a) => (a.projectId === project.id && a.personId === personId ? { ...a, ...patch } : a)));

  const remove = (p: Person) => {
    const list = mine(p.id);
    if (list.some((a) => a.rate !== null) && !window.confirm(`${personName(p)}의 이 과제 참여율을 모두 지우고 뺄까요?\n조직 인원에는 그대로 남습니다.`)) return;
    setAssignments((x) => x.assignments.filter((a) => a.projectId !== project.id || a.personId !== p.id));
  };

  const pop = popover && d.persons.find((p) => p.id === popover.personId);

  return (
    <div id="project-people" className="scroll-mt-2">
      <Section
        title={`참여 인원 ${people.length}명`}
        action={
          <button type="button" className={cx(btn.base, btn.secondary, 'py-0.5 text-xs')} aria-expanded={picking} onClick={() => setPicking((x) => !x)}>
            인원 불러오기
          </button>
        }
      >
        {picking && (
          <PeoplePicker
            project={project}
            persons={d.persons}
            joined={new Set(people.map((p) => p.id))}
            onClose={() => setPicking(false)}
            onAdd={(ids) => {
              setAssignments((x) => addPeople(x, project.id, ids, () => newId('asg')));
              setPicking(false);
            }}
          />
        )}
        {people.length === 0 ? (
          !picking && <p className="text-[13px] text-slate-500">참여 인원 없음 · '인원 불러오기'로 조직 인원에서 골라 추가</p>
        ) : (
          <>
            <ul className="list-disc pl-4 text-[13px] text-slate-600">
              <li>연봉을 고치면 인력 정보가 바뀌고 다른 과제에도 반영됨</li>
              <li>참여율 빈칸 = 미정(금액 제외) · 0 = 불참 · 고치면 바로 반영</li>
            </ul>
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="participants">
                <thead className="text-left text-[13px] text-slate-500">
                  <tr>
                    <th className="pr-2 font-normal">이름</th>
                    <th className="pr-2 text-right font-normal">연봉 (원)</th>
                    {years.map((y) => (
                      <th key={y.year} className="pr-2 text-right font-normal whitespace-nowrap" title={`${y.start}~${y.end}`}>
                        {y.year}차 (%)
                      </th>
                    ))}
                    <th className="pr-2 font-normal">재원</th>
                    <th className="pr-2 font-normal">역할</th>
                    <th aria-label="빼기" />
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => {
                    const list = mine(p.id);
                    const cells = yearCells(d, p.id, project.id);
                    const open = (el: HTMLElement) => setPopover({ personId: p.id, anchor: el.getBoundingClientRect() });
                    return (
                      <tr key={p.id} className="border-t border-sage-100 align-top" data-testid={`participant-${p.id}`}>
                        <td className="py-1.5 pr-2">
                          <button type="button" className="text-left font-medium hover:underline" onClick={() => navStore.getState().openPanel({ kind: 'person', id: p.id })}>
                            {personName(p)}
                          </button>
                          {!p.hireDate && (
                            <span className="block text-xs text-slate-500" title="입사일이 없어 과제 시작일부터 참여로 봄">
                              입사일 확인 필요
                            </span>
                          )}
                        </td>
                        <td className="py-1 pr-2 text-right">
                          <SalaryCell key={currentAnnual(p, thisMonth()) ?? 'none'} person={p} onSave={(annual) => upsertPerson(setAnnual(p, annual))} />
                        </td>
                        {years.map((y) => {
                          const cell = cells.find((c) => c.year === y.year);
                          return (
                            <td key={y.year} className="py-1 pr-2 text-right">
                              {cell && (
                                <RateCell
                                  key={cell.kind === 'single' ? `${cell.rate}` : cell.kind}
                                  label={`${personName(p)} ${y.year}차 참여율`}
                                  cell={cell}
                                  onOpen={open}
                                  onSave={(rate) => setAssignments((x) => setYearRate(x, { personId: p.id, projectId: project.id, year: y.year, rate, newId: () => newId('asg') }) ?? x.assignments)}
                                />
                              )}
                              {cell && <CellNote cell={cell} project={project} person={p} report={result.ok ? result.report : undefined} />}
                            </td>
                          );
                        })}
                        <td className="py-1 pr-2">
                          <Choice<FundSource>
                            label={`${personName(p)} 재원`}
                            values={list.map((a) => a.fundSource)}
                            options={selectableFundSources(d.company, list[0]!.fundSource).map((f) => [f, FUND_SOURCE_LABEL[f]])}
                            onChange={(fundSource) => patchMine(p.id, { fundSource })}
                          />
                        </td>
                        <td className="py-1 pr-2">
                          <Choice<Role>
                            label={`${personName(p)} 역할`}
                            values={list.map((a) => a.role)}
                            options={[['member', '참여연구원'], ['PI', '연구책임자']]}
                            onChange={(role) => patchMine(p.id, { role })}
                          />
                        </td>
                        <td className="py-1.5 text-right text-[13px] whitespace-nowrap">
                          <button type="button" className="mr-2 text-brand-700 hover:underline" aria-label={`${personName(p)} 기간 설정`} title="기간 직접 정하기 · 기간 나누기" onClick={(e) => open(e.currentTarget)}>
                            기간
                          </button>
                          <button type="button" className="text-slate-500 hover:text-red-700" aria-label={`${personName(p)} 빼기`} onClick={() => remove(p)}>
                            빼기
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        {pop && popover && (
          <AssignmentPopover
            key={pop.id}
            person={pop}
            project={project}
            company={d.company}
            assignments={mine(pop.id)}
            issues={result.ok ? result.report.issues.filter((i) => i.personId === pop.id && i.projectId === project.id) : []}
            anchor={popover.anchor}
            onClose={() => setPopover(undefined)}
          />
        )}
      </Section>
    </div>
  );
}

const onEnter = (e: KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && e.currentTarget.blur();

/** 연차 칸: 칸을 벗어나거나 Enter를 누르면 반영. 여러 참여율이 섞인 연차는 배정 창으로 */
function RateCell(props: { label: string; cell: YearCell; onSave: (rate: number | null) => void; onOpen: (el: HTMLElement) => void }) {
  const { cell } = props;
  const saved = cell.kind === 'single' && cell.rate !== null ? String(cell.rate) : '';
  const [text, setText] = useState(saved);
  if (cell.kind === 'mixed')
    return (
      <button type="button" className="py-1 text-[13px] whitespace-nowrap text-brand-700 hover:underline" aria-label={props.label} title="연차 안에서 참여율이 바뀜 · 눌러서 수정" onClick={(e) => props.onOpen(e.currentTarget)}>
        {cell.text}
      </button>
    );
  const rate = parseRate(text);
  return (
    <input
      aria-label={props.label}
      aria-invalid={rate === undefined || undefined}
      inputMode="decimal"
      placeholder={cell.kind === 'none' ? '-' : '미정'}
      title={rate === undefined ? '0~100, 소수 둘째 자리까지' : undefined}
      className={cx(inputCls, 'w-16 text-right tabular-nums', rate === undefined && 'border-red-500')}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={onEnter}
      onBlur={() => {
        if (rate === undefined || text.trim() === saved || (cell.kind === 'none' && rate === null)) return;
        props.onSave(rate);
      }}
    />
  );
}

/** 연차 칸 아래 글자: 금액 · 미정 · 불참 · 연봉 미입력 · 재직 기간 아님 */
function CellNote(props: { cell: YearCell; project: Project; person: Person; report?: CostReport | undefined }) {
  const { cell, project, person, report } = props;
  const here = (x: { personId: string; projectId: string; projectYear?: number }) => x.personId === person.id && x.projectId === project.id && x.projectYear === cell.year;
  let text = '';
  let tone = 'text-slate-500';
  if (cell.kind === 'none') text = autoPeriod(project, person, cell.year) ? '배정 없음' : '재직 기간 아님';
  else if (cell.kind === 'single' && cell.rate === null) text = '미정';
  else if (cell.kind === 'single' && cell.rate === 0) text = '불참';
  else {
    const amount = report?.cells.filter(here).reduce((n, c) => n + c.amount, 0) ?? 0;
    const noSalary = report?.excluded.some((x) => x.reason === 'NO_SALARY' && here(x));
    if (amount === 0 && noSalary) [text, tone] = ['연봉 미입력', 'text-orange-700'];
    else [text, tone] = [fmtNum(amount), 'text-slate-600'];
  }
  return (
    <span className={cx('block text-xs whitespace-nowrap tabular-nums', tone)} data-testid={`participant-note-${person.id}-${cell.year}`}>
      {text}
    </span>
  );
}

function SalaryCell({ person: p, onSave }: { person: Person; onSave: (annual: number | undefined) => void }) {
  const annual = currentAnnual(p, thisMonth());
  const saved = annual === undefined ? '' : fmtNum(annual);
  const [text, setText] = useState(saved);
  const lock = annualLock(p);
  if (lock)
    return (
      <button type="button" className="py-1 text-right tabular-nums hover:underline" title="인력 상세에서 고침" onClick={() => navStore.getState().openPanel({ kind: 'person', id: p.id, section: 'salary' })}>
        {saved}
        <span className="block text-xs text-brand-700">{lock} ›</span>
      </button>
    );
  const won = readWon(text);
  return (
    <input
      aria-label={`${personName(p)} 연봉`}
      aria-invalid={won === null || undefined}
      inputMode="numeric"
      placeholder="미입력"
      title={won === null ? '숫자(원)로 넣으세요(예: 48,000,000)' : undefined}
      className={cx(inputCls, 'w-28 text-right tabular-nums', won === null && 'border-red-500')}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={onEnter}
      onBlur={() => won !== null && (won || undefined) !== annual && onSave(won || undefined)}
    />
  );
}

/** 재원·역할: 그 사람의 이 과제 배정 전체에 적용. 배정마다 다르면 '여러 값' */
function Choice<T extends string>(props: { label: string; values: T[]; options: [T, string][]; onChange: (v: T) => void }) {
  const mixed = props.values.some((v) => v !== props.values[0]);
  return (
    <select aria-label={props.label} className={cx(inputCls, 'max-w-36')} value={mixed ? '' : props.values[0]} onChange={(e) => props.onChange(e.target.value as T)}>
      {mixed && (
        <option value="" disabled>
          여러 값
        </option>
      )}
      {props.options.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </select>
  );
}

/** 조직 인원에서 여러 명 고르기: 이름·직급으로 찾고 체크 */
function PeoplePicker(props: { project: Project; persons: Person[]; joined: Set<string>; onAdd: (ids: string[]) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = props.persons.filter((p) => words.every((w) => `${p.name} ${p.position}`.toLowerCase().includes(w)));
  const blocked = (p: Person) =>
    props.joined.has(p.id) ? '참여 중' : props.project.periods.some((y) => autoPeriod(props.project, p, y.year)) ? undefined : '재직 기간이 과제 기간과 겹치지 않음';
  const available = shown.filter((p) => !blocked(p));
  const allPicked = available.length > 0 && available.every((p) => picked.has(p.id));
  const toggle = (ids: string[], on: boolean) =>
    setPicked((s) => {
      const next = new Set(s);
      for (const id of ids) if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  return (
    <div role="group" aria-label="인원 불러오기" className="space-y-2 rounded-xl border border-sage-300 bg-sage-50/40 p-3 text-sm">
      {props.persons.length === 0 ? (
        <p className="text-[13px] text-slate-600">
          조직 인원이 없음 ·{' '}
          <button
            type="button"
            className={btn.link}
            onClick={() => {
              navStore.getState().openPanel(undefined);
              navStore.getState().setTab('people');
            }}
          >
            조직 인원 등록 ›
          </button>
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <input type="search" aria-label="조직 인원 찾기" placeholder="이름·직급으로 찾기" className={cx(inputCls, 'w-52')} value={query} onChange={(e) => setQuery(e.target.value)} />
            <label className="flex items-center gap-1.5 text-[13px]">
              <input type="checkbox" checked={allPicked} disabled={available.length === 0} onChange={(e) => toggle(available.map((p) => p.id), e.target.checked)} />
              보이는 {available.length}명 모두 선택
            </label>
          </div>
          <ul className="max-h-56 divide-y divide-sage-100 overflow-y-auto rounded border border-sage-200 bg-white">
            {shown.map((p) => {
              const why = blocked(p);
              return (
                <li key={p.id}>
                  <label className={cx('flex items-center gap-2 px-2 py-1', why ? 'text-slate-400' : 'cursor-pointer hover:bg-brand-50')}>
                    <input type="checkbox" aria-label={personName(p)} disabled={why !== undefined} checked={picked.has(p.id)} onChange={(e) => toggle([p.id], e.target.checked)} />
                    <span className="font-medium">{personName(p)}</span>
                    <span className="text-[13px] text-slate-500">{p.position}</span>
                    <span className="ml-auto text-[13px] text-slate-500">{why ?? (p.salaryHistory.length === 0 ? '연봉 미입력' : '')}</span>
                  </label>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-2 py-3 text-center text-[13px] text-slate-500">찾는 사람 없음</li>}
          </ul>
        </>
      )}
      <div className="flex items-center gap-2">
        <button type="button" className={cx(btn.base, btn.primary)} disabled={picked.size === 0} onClick={() => props.onAdd(props.persons.filter((p) => picked.has(p.id)).map((p) => p.id))}>
          {picked.size > 0 ? `${picked.size}명 추가` : '추가할 사람을 고르세요'}
        </button>
        <button type="button" className={cx(btn.base, btn.secondary)} onClick={props.onClose}>
          닫기
        </button>
        <span className="text-[13px] text-slate-500">참여율은 '미정'으로 추가 · 표에서 입력</span>
      </div>
    </div>
  );
}
