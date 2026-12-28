/** 사람 삭제 확인 창과 퇴사 처리 창 (D83). 둘 다 참여율 현황의 [되돌리기]로 한 번에 복구할 수 있다 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DATE_HINT, readDate } from '../../domain/dateInput';
import type { Dataset, Person } from '../../domain/types';
import { endDateOf } from '../../domain/yearMonth';
import { refitAuto } from '../../engine/yearRates';
import { useApp } from '../../store';
import { removalEffect, removePeople } from '../../store/removePeople';
import { normalizeDateInput } from '../calculator/model';
import { DateTextInput } from '../components/inputs';
import { undoableEdit } from '../sheet/useUndo';
import { btn, cx, todayDate } from '../util';

const nameOf = (p: Person) => p.name || '(이름 없음)';
/** 이름은 세 개까지 */
const some = (names: string[]) => `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` 외 ${names.length - 3}` : ''}`;

function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLElement>('[data-autofocus], input')?.focus(), []);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/30" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-[30rem] max-w-[95vw] space-y-3 rounded-2xl bg-white p-5 text-sm shadow-xl"
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          onClose();
        }}
      >
        <h2 className="text-base font-semibold">{title}</h2>
        {children}
        <div className="flex flex-wrap justify-end gap-2 pt-1">{footer}</div>
      </div>
    </div>
  );
}

export function RemovePeopleDialog({ personIds, onClose, onResign, onRemoved }: { personIds: readonly string[]; onClose: () => void; /** 한 명일 때: 삭제 대신 퇴사 처리 */ onResign?: () => void; onRemoved?: () => void }) {
  const d = useApp((s) => s.dataset);
  const people = d.persons.filter((p) => personIds.includes(p.id));
  const x = removalEffect(d, personIds);
  const what = people.length === 1 ? nameOf(people[0]!) : `${people.length}명`;
  const remove = () => {
    undoableEdit(`${what} 삭제`, (now) => removePeople(now, personIds));
    onRemoved?.();
    onClose();
  };
  return (
    <Modal
      title={`${what} 삭제`}
      onClose={onClose}
      footer={
        <>
          <button type="button" data-autofocus className={cx(btn.base, btn.secondary)} onClick={onClose}>
            취소
          </button>
          {onResign && (
            <button type="button" className={cx(btn.base, btn.secondary)} onClick={onResign}>
              퇴사 처리로 바꾸기
            </button>
          )}
          <button type="button" className={cx(btn.base, btn.danger)} onClick={remove}>
            삭제
          </button>
        </>
      }
    >
      {people.length > 1 && <p>{some(people.map(nameOf))}</p>}
      <ul className="list-disc space-y-1 pl-5" data-testid="removal-effect">
        {x.projects.length > 0 && (
          <li>
            과제 {x.projects.length}개의 참여율 배정도 함께 삭제됩니다 <span className="text-slate-500">({some(x.projects.map((p) => p.name))})</span>
          </li>
        )}
        {x.externals > 0 && <li>외부 참여 과제 {x.externals}건도 함께 삭제됩니다</li>}
        {x.scenarios.map((s) => (
          <li key={s.id}>
            저장된 검토안 '{s.name}'에서도 빠집니다{s.assumed && ' (가정으로 포함한 배정)'}
          </li>
        ))}
        {x.adjustments > 0 && <li>최종 참여율 끝자리 조정 {x.adjustments}건이 풀립니다</li>}
        {x.projects.length + x.externals + x.scenarios.length + x.adjustments === 0 && <li>함께 지워지는 배정·검토안 없음</li>}
      </ul>
      <p className="rounded-lg bg-sage-50 px-3 py-2 text-slate-700" data-testid="removal-compare">
        <b>퇴사 처리</b> = 과거 참여 기록 유지 · <b>삭제</b> = 전부 제거
      </p>
      <p className="text-slate-500">잘못 지웠으면 바로 참여율 현황의 [되돌리기]</p>
    </Modal>
  );
}

/** 퇴사일을 넣었을 때의 데이터. 빈 값 = 재직 중. 자동 기간 배정은 재직 기간에 다시 맞춤 */
function withResign(d: Dataset, personId: string, date: string): Dataset {
  const persons = d.persons.map((x) => {
    if (x.id !== personId) return x;
    const { resignDate: _old, ...rest } = x;
    return date ? { ...rest, resignDate: date } : rest;
  });
  const next = { ...d, persons };
  return { ...next, assignments: refitAuto(next) };
}

/** 퇴사 처리로 배정이 줄어드는(또는 없어지는) 과제 이름. 퇴사일이 잘못됐으면 빈 목록 */
function shrunkProjects(d: Dataset, personId: string, text: string): string[] {
  if (text === '' || !readDate(text).ok) return [];
  const after = new Map(withResign(d, personId, normalizeDateInput(text, 'end')).assignments.map((a) => [a.id, a]));
  const ids = new Set(d.assignments.filter((a) => a.personId === personId && endDateOf(after.get(a.id)?.end ?? '0000-01') < endDateOf(a.end)).map((a) => a.projectId));
  return d.projects.filter((x) => ids.has(x.id)).map((x) => x.name.trim() || '(이름 없음)');
}

export function ResignDialog({ person: p, onClose }: { person: Person; onClose: () => void }) {
  const [text, setText] = useState(p.resignDate ?? todayDate());
  const [error, setError] = useState<string>();
  const dataset = useApp((s) => s.dataset);
  const shrunk = shrunkProjects(dataset, p.id, text);
  const save = (value: string) => {
    if (value !== '' && !readDate(value).ok) return setError(DATE_HINT);
    const date = value === '' ? '' : normalizeDateInput(value, 'end'); // 월만 넣으면 그 달 말일
    if (date && p.hireDate && date < p.hireDate) return setError(`입사일(${p.hireDate})보다 뒤여야 함`);
    undoableEdit(date ? `${nameOf(p)} 퇴사 처리` : `${nameOf(p)} 퇴사 취소`, (d) => withResign(d, p.id, date));
    onClose();
  };
  return (
    <Modal
      title={`${nameOf(p)} 퇴사 처리`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={cx(btn.base, btn.secondary)} onClick={onClose}>
            취소
          </button>
          {p.resignDate && (
            <button type="button" className={cx(btn.base, btn.secondary)} onClick={() => save('')}>
              재직 중으로 되돌리기
            </button>
          )}
          <button type="button" className={cx(btn.base, btn.primary)} disabled={text === ''} onClick={() => save(text)}>
            퇴사 처리
          </button>
        </>
      }
    >
      <label className="flex items-center gap-2">
        퇴사일
        <DateTextInput
          ariaLabel="퇴사일"
          value={text}
          onChange={(v) => {
            setText(v);
            setError(undefined);
          }}
        />
      </label>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {shrunk.length > 0 && (
        <p data-testid="resign-shrunk" className="rounded-lg bg-orange-50 px-3 py-2 text-orange-900">
          과제 전체 기간 배정이 퇴사월까지로 줄어듭니다: <span className="font-semibold">{shrunk.join(', ')}</span>
        </p>
      )}
      <ul className="list-disc space-y-1 pl-5 text-slate-600">
        <li>퇴사일까지의 참여 기록은 그대로 남음</li>
        <li>참여 기간을 직접 정한 배정은 그대로 · 퇴사 뒤까지 이어지면 검증 목록에 표시</li>
      </ul>
    </Modal>
  );
}
