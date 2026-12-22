/** 이름표 '항목: 값' (단계 C). 누르면 해당 설정을 엶 */
import type { Tag } from '../calculator/tags';
import { tagText } from '../calculator/tags';

export function TagChip({ tag, onClick }: { tag: Tag; onClick?: () => void }) {
  const cls = 'inline-flex items-center rounded-md border border-sage-300 bg-sage-50 px-1.5 text-[13px] text-slate-700';
  if (!onClick) return <span className={cls}>{tagText(tag)}</span>;
  return (
    <button
      type="button"
      className={`${cls} hover:border-brand-600 hover:text-brand-700`}
      onMouseDown={(e) => e.nativeEvent.stopPropagation()}
      onClick={onClick}
    >
      {tagText(tag)}
    </button>
  );
}

export function TagList({ tags, onClick, label }: { tags: Tag[]; onClick?: () => void; label?: string }) {
  if (tags.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap gap-1" aria-label={label}>
      {tags.map((t, i) => (
        <TagChip key={`${t.label}-${i}`} tag={t} onClick={onClick} />
      ))}
    </span>
  );
}
