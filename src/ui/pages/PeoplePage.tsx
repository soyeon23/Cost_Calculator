/**
 * 조직 인원 (수정 묶음 A2, D54): 전체 직원을 표에서 한꺼번에 입력. 엑셀에서 복사한 여러 행 붙여넣기.
 * 표에서 고친 값은 [저장]을 눌러야 반영된다. 저장하지 않은 표는 탭을 옮겨도 남아 있고(새로고침하면 사라짐), 다른 화면에서 인력이 바뀌면 버린다.
 */
import { useMemo, useState, type ClipboardEvent } from 'react';
import type { Person } from '../../domain/types';
import { useApp } from '../../store';
import { thisMonth } from '../calculator/model';
import { GUESS_NOTE, HIDE_NOTE, RevealAllButton, Secret, SecretInput } from '../components/Secret';
import { navStore } from '../nav';
import { COLUMN_LABEL, COLUMNS, duplicateNames, emptyRow, isBlank, parseClipboard, pasteCells, rowErrors, tidy, toPersons, toRow, type Column, type PeopleRow } from '../people/model';
import { btn, cx, inputCls, newId } from '../util';

const NEW_ROWS = 5;
const newRow = () => emptyRow(newId('person'));
const WIDTH = 'w-32';
const PLACEHOLDER: Record<Column, string> = { name: '', position: '', hireDate: 'YYYY-MM-DD', annual: '미입력', resignDate: '재직 중' };

/** 저장하지 않은 표 (탭을 옮겼다 돌아올 때). 그 사이 인력이 바뀌었으면 쓰지 않음 */
let kept: { persons: readonly Person[]; rows: PeopleRow[] } | undefined;

export function PeoplePage() {
  const persons = useApp((s) => s.dataset.persons);
  const ym = thisMonth();
  const fresh = useMemo(() => {
    const list = persons.map((p) => toRow(p, ym));
    return list.length > 0 ? list : Array.from({ length: NEW_ROWS }, newRow);
  }, [persons, ym]);
  const [draft, setDraft] = useState(() => kept);
  const rows = draft?.persons === persons ? draft.rows : fresh;
  const setRows = (next: PeopleRow[]) => {
    kept = { persons, rows: next };
    setDraft(kept);
    setMessage(undefined);
  };
  const [message, setMessage] = useState<string>();
  const setPersons = useApp((s) => s.setPersons);
  const assignments = useApp((s) => s.dataset.assignments);

  const errors = rows.map(rowErrors);
  const errorCount = errors.reduce((n, e) => n + Object.keys(e).length, 0);
  const dup = duplicateNames(rows);
  const next = errorCount === 0 ? toPersons(rows, persons, ym) : undefined;
  const dirty = rows !== fresh && (!next || next.length !== persons.length || next.some((p, i) => p !== persons[i]));
  const filled = rows.filter((r) => !isBlank(r)).length;

  const edit = (i: number, col: Column, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [col]: v } : r)));

  const onPaste = (e: ClipboardEvent, i: number, col: Column) => {
    const text = e.clipboardData.getData('text/plain');
    if (!/[\t\n\r]/.test(text.trim())) return; // 한 칸은 보통 붙여넣기
    e.preventDefault();
    const res = pasteCells(rows, i, col, parseClipboard(text), () => newId('person'));
    setRows(res.rows);
    setMessage(`${res.pasted}행을 붙여넣음 · 확인 후 저장${res.skipped > 0 ? ` · 연봉 ${res.skipped}칸은 급여 이력이 여러 건이거나 항목별 입력이라 건너뜀` : ''}`);
  };

  const save = () => {
    if (!next) return;
    const ids = new Set(next.map((p) => p.id));
    const gone = persons.filter((p) => !ids.has(p.id));
    const n = assignments.filter((a) => gone.some((p) => p.id === a.personId)).length;
    if (
      gone.length > 0 &&
      !window.confirm(`${gone.map((p) => p.name || '(이름 없음)').join(', ')} ${gone.length}명을 삭제할까요?${n > 0 ? `\n참여 배정 ${n}건도 함께 삭제됩니다.` : ''}`)
    )
      return;
    kept = undefined;
    setDraft(undefined);
    setPersons(next);
    setMessage(`${next.length}명 저장`);
  };

  return (
    <div className="mx-auto max-w-[1000px] space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-bold">조직 인원</h2>
        <span className="text-[13px] text-slate-600" data-testid="people-count">
          {filled}명{dirty && ' · 저장하지 않은 변경 있음'}
        </span>
        <span className="ml-auto flex items-center gap-2">
          <RevealAllButton />
          {dirty && (
            <button
              type="button"
              className={cx(btn.base, btn.secondary)}
              onClick={() => {
                if (!window.confirm('저장하지 않은 변경을 모두 되돌릴까요?')) return;
                kept = undefined;
                setDraft(undefined);
                setMessage(undefined);
              }}
            >
              되돌리기
            </button>
          )}
          <button type="button" className={cx(btn.base, btn.secondary)} onClick={() => setRows([...rows, newRow()])}>
            + 행
          </button>
          <button type="button" className={cx(btn.base, btn.primary)} disabled={!dirty || errorCount > 0} onClick={save}>
            저장
          </button>
        </span>
      </div>
      <ul className="list-disc pl-5 text-[13px] text-slate-600">
        <li>엑셀에서 이름 · 직급 · 입사일 · 연봉 · 퇴사일 순서로 여러 행을 복사해 첫 칸에 붙여넣기 (머리글이 있어도 됨)</li>
        <li>이름만 필수 · 연봉을 비우면 금액 없이 참여율만 점검 · 월 단가 = 연봉 ÷ 12</li>
        <li>저장한 뒤 과제 화면의 '인원 불러오기'로 과제에 추가</li>
        <li>연봉은 가려서 표시 · {HIDE_NOTE}</li>
        <li>{GUESS_NOTE}</li>
      </ul>
      {(message || errorCount > 0) && (
        <p role="status" className={cx('text-[13px]', errorCount > 0 ? 'text-red-700' : 'text-brand-800')} data-testid="people-message">
          {[message, errorCount > 0 ? `고칠 칸 ${errorCount}개 · 고치면 저장할 수 있음` : undefined].filter(Boolean).join(' · ')}
        </p>
      )}

      <div className="overflow-x-auto rounded-2xl border border-sage-200 bg-white">
        <table className="w-full text-sm" data-testid="people-table">
          <thead>
            <tr className="border-b border-sage-200 bg-sage-50 text-left text-[13px] text-slate-600">
              <th className="px-3 py-2 text-right font-normal whitespace-nowrap">번호</th>
              {COLUMNS.map((c) => (
                <th key={c} className={cx('px-2 py-2 font-normal', c === 'annual' && 'text-right')}>
                  {COLUMN_LABEL[c]}
                  {c === 'name' ? '' : c === 'annual' ? ' (원, 선택)' : ' (선택)'}
                </th>
              ))}
              <th className="px-2 py-2" aria-label="삭제" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className="border-b border-sage-100 align-top last:border-0" data-testid="people-row">
                <td className="px-3 py-2 text-right text-[13px] text-slate-500 tabular-nums">{i + 1}</td>
                {COLUMNS.map((c) => (
                  <td key={c} className="px-2 py-1">
                    {c === 'annual' && r.locked ? (
                      <span className="block py-1 text-right tabular-nums">
                        <Secret text={r.annual} label={`${i + 1}행 연봉`} />
                        <button
                          type="button"
                          className="block w-full text-right text-[13px] text-brand-700 hover:underline"
                          title="인력 상세에서 고침"
                          onClick={() => navStore.getState().openPanel({ kind: 'person', id: r.id, section: 'salary' })}
                        >
                          {r.locked} · 인력 상세 ›
                        </button>
                      </span>
                    ) : c === 'annual' ? (
                      <SecretInput
                        ariaLabel={`${i + 1}행 연봉`}
                        invalid={errors[i]!.annual !== undefined}
                        placeholder={PLACEHOLDER.annual}
                        className="w-32"
                        value={r.annual}
                        onChange={(v) => edit(i, 'annual', v)}
                        onBlur={() => {
                          const t = tidy('annual', r.annual);
                          if (t !== r.annual) edit(i, 'annual', t);
                        }}
                        onPaste={(e) => onPaste(e, i, 'annual')}
                      />
                    ) : (
                      <input
                        aria-label={`${i + 1}행 ${COLUMN_LABEL[c]}`}
                        aria-invalid={errors[i]![c] ? true : undefined}
                        placeholder={PLACEHOLDER[c]}
                        className={cx(inputCls, WIDTH, c !== 'name' && c !== 'position' && 'tabular-nums', errors[i]![c] && 'border-red-500')}
                        value={r[c]}
                        onChange={(e) => edit(i, c, e.target.value)}
                        onBlur={() => {
                          const t = tidy(c, r[c]);
                          if (t !== r[c]) edit(i, c, t);
                        }}
                        onPaste={(e) => onPaste(e, i, c)}
                      />
                    )}
                    {errors[i]![c] && <span className="block text-xs text-red-700">{errors[i]![c]}</span>}
                    {c === 'name' && dup.has(r.name.trim()) && <span className="block text-xs text-orange-700">같은 이름이 있음</span>}
                  </td>
                ))}
                <td className="px-2 py-2 text-right">
                  <button type="button" className="text-[13px] text-slate-500 hover:text-red-700" aria-label={`${i + 1}행 삭제`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                    삭제
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="px-5 py-6 text-center text-[13px] text-slate-500">인원 없음 · '+ 행'으로 추가</p>}
      </div>
    </div>
  );
}
