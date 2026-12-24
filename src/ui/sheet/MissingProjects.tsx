/** 붙여넣기 미리보기 맨 위의 경고 (수정 묶음 5, D73): 머리글의 과제가 없을 때 비슷한 과제를 고르거나 그 자리에서 과제를 만든다. 저장은 미리보기의 [반영]에서 */
import { useState } from 'react';
import { readDate } from '../../domain/dateInput';
import type { Project } from '../../domain/types';
import { splitAgreement } from '../../engine/periods';
import { createProject } from '../calculator/model';
import { ErrorList, YmInput } from '../components/inputs';
import { btn, cx, newId } from '../util';
import type { PasteMissing } from './paste';

export function MissingProjects(props: { missing: PasteMissing[]; presetId: string; onCreate: (p: Project) => void; onPick: (name: string, projectId: string) => void }) {
  const { missing } = props;
  const cells = missing.reduce((n, x) => n + x.cells, 0);
  return (
    <section role="alert" data-testid="paste-missing" className="space-y-2 rounded-lg border border-orange-300 bg-orange-50 p-3 text-[13px]">
      <p className="font-semibold text-orange-800">
        과제 {missing.map((x) => `'${x.name}'`).join(', ')}를 찾을 수 없어 참여율 {cells}칸을 넣지 않습니다
      </p>
      {missing.map((x) => (
        <MissingRow key={x.name} item={x} presetId={props.presetId} onCreate={props.onCreate} onPick={(id) => props.onPick(x.name, id)} />
      ))}
    </section>
  );
}

function MissingRow({ item, presetId, onCreate, onPick }: { item: PasteMissing; presetId: string; onCreate: (p: Project) => void; onPick: (projectId: string) => void }) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [counts, setCounts] = useState(true);
  const [error, setError] = useState<string>();
  const create = () => {
    const [s, e] = [readDate(start), readDate(end)];
    const periods = s.ok && e.ok ? splitAgreement(s.value, e.value) : null;
    if (!periods) return setError('사업기간: 시작일과 종료일을 확인하세요 (예: 2025-04-01 ~ 2027-12-31)');
    onCreate({ ...createProject(newId('project'), presetId), name: item.name, periods, countsTowardLimit: counts });
  };
  return (
    <div role="group" aria-label={item.name} className="space-y-1.5 rounded border border-orange-200 bg-white p-2">
      <p>
        <span className="font-medium">{item.name}</span> <span className="text-slate-600">· 참여율 {item.cells}칸</span>
      </p>
      {item.similar.length > 0 && (
        <p className="flex flex-wrap items-center gap-2">
          혹시 이 과제인가요?
          {item.similar.map((p) => (
            <button key={p.id} type="button" className={cx(btn.base, btn.secondary)} onClick={() => onPick(p.id)}>
              {p.name}
            </button>
          ))}
        </p>
      )}
      <div className="flex flex-wrap items-start gap-2">
        <span className="pt-1 text-slate-600">사업기간</span>
        <YmInput allowDate ariaLabel={`${item.name} 사업기간 시작`} value={start} onChange={setStart} />
        <span className="pt-1">~</span>
        <YmInput allowDate ariaLabel={`${item.name} 사업기간 종료`} value={end} onChange={setEnd} />
        <label className="flex items-center gap-1 pt-1">
          <input type="checkbox" aria-label={`${item.name} 3책5공 산입`} checked={counts} onChange={(e) => setCounts(e.target.checked)} />
          3책5공 산입
        </label>
        <button type="button" className={cx(btn.base, btn.primary)} onClick={create}>
          과제 만들기
        </button>
      </div>
      <ErrorList errors={error ? [error] : []} />
    </div>
  );
}
