/** 3책5공 '동시수행/상한 · 책임/상한'. 상한까지 하나 남았거나 닿은 쪽만 주황 (D82). 참여율 현황·신규 과제 검토가 함께 씀 */
import { cx } from '../util';

const Part = ({ n, max }: { n: number; max: number }) => (
  <span className={cx(n >= max - 1 && 'font-semibold text-orange-700')}>
    {n}/{max}
  </span>
);

export const LimitCount = ({ s }: { s: { concurrent: number; maxConcurrent: number; pi: number; maxPI: number } }) => (
  <>
    <Part n={s.concurrent} max={s.maxConcurrent} /> · <Part n={s.pi} max={s.maxPI} />
  </>
);
export const LIMIT_HEAD_HINT = '동시수행 과제 수/상한 · 연구책임자 과제 수/상한';
