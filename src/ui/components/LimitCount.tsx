/** 3책5공 '책임 0/3 · 참여 1/5'. 상한까지 하나 남았거나 닿은 쪽만 주황 (D82). 모든 화면·엑셀이 같은 형식 (D91) */
import type { RulePreset } from '../../domain/types';
import { resolvePreset } from '../../rules';
import type { LimitCounts } from '../capacity/review';
import { cx } from '../util';
import { InfoTip } from './HintTag';


const Part = ({ label, n, max }: { label: string; n: number; max: number }) => (
  <span className={cx('whitespace-nowrap', n >= max - 1 && 'font-semibold text-orange-700')}>
    {label} {n}/{max}
  </span>
);

/** stacked = 좁은 열: 두 줄로 (낭독은 같은 문구) */
export const LimitCount = ({ s, stacked }: { s: LimitCounts; stacked?: boolean }) => (
  <>
    <Part label="책임" n={s.pi} max={s.maxPI} />
    {stacked ? (
      <>
        <span className="sr-only"> · </span>
        <br />
      </>
    ) : (
      ' · '
    )}
    <Part label="참여" n={s.concurrent} max={s.maxConcurrent} />
  </>
);

/** 열 제목 옆 (?). 상한은 규정 설정에서 */
export function LimitTip({ presets }: { presets: readonly RulePreset[] }) {
  const p = resolvePreset(presets, undefined);
  return <InfoTip label="3책5공 설명" hint={`책임 = 연구책임자 과제 수(최대 ${p.maxPIProjects}), 참여 = 동시수행 과제 수(최대 ${p.maxConcurrentProjects})`} />;
}
