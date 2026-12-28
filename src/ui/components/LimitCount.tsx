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

/** stacked = 좁은 열: 두 줄로 (낭독은 같은 문구). 'narrow' = 화면이 1500px 이하일 때만. 두 줄이면 감싼 칸에 relative가 있어야 함(sr-only) */
export const LimitCount = ({ s, stacked }: { s: LimitCounts; stacked?: boolean | 'narrow' }) => (
  <>
    <Part label="책임" n={s.pi} max={s.maxPI} />
    {stacked === 'narrow' ? (
      <>
        <span className="max-[1500px]:sr-only"> · </span>
        <br className="min-[1500.01px]:hidden" />
      </>
    ) : stacked ? (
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
