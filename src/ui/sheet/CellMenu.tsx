/** 표의 칸 메뉴 (오른쪽 클릭·메뉴 키). 위아래 방향키로 고르고 Enter로 실행, Esc로 닫힘 (수정 묶음 3, D61) */
import { FundWords } from '../components/Fund';
import { cx } from '../util';
import { CellPopup } from './RateCell';

export interface MenuItem {
  label: string;
  /** 재원·역할처럼 하나를 고르는 항목 */
  checked?: boolean;
  danger?: boolean;
  onSelect: () => void;
}
export interface MenuGroup {
  title?: string;
  items: MenuItem[];
}

export function CellMenu({ label, anchor, groups, onClose }: { label: string; anchor: Element; groups: MenuGroup[]; onClose: () => void }) {
  return (
    <CellPopup
      role="menu"
      label={label}
      anchor={anchor}
      onClose={onClose}
      onKeyDown={(e) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (e.key === 'Tab') return onClose();
        if (!step) return;
        e.preventDefault();
        const items = [...e.currentTarget.querySelectorAll('button')];
        items[(items.indexOf(document.activeElement as HTMLButtonElement) + step + items.length) % items.length]?.focus();
      }}
    >
      {groups.map((g, i) => (
        <div key={g.title ?? i} role="group" aria-label={g.title} className={cx('min-w-44', i > 0 && 'mt-1 border-t border-sage-200 pt-1')}>
          {g.title && (
            <div aria-hidden className="px-2 text-xs text-slate-500">
              {g.title}
            </div>
          )}
          {g.items.map((x) => (
            <button
              key={x.label}
              type="button"
              role={x.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={x.checked}
              className={cx('flex w-full items-center gap-1.5 rounded px-2 py-1 text-left hover:bg-brand-50 focus:bg-brand-50 focus:outline-none', x.danger && 'text-red-700')}
              onClick={() => {
                onClose();
                x.onSelect();
              }}
            >
              {x.checked !== undefined && (
                <span aria-hidden className="w-3 text-brand-700">
                  {x.checked ? '✓' : ''}
                </span>
              )}
              <span>{x.checked === undefined ? x.label : <FundWords text={x.label} />}</span>
            </button>
          ))}
        </div>
      ))}
    </CellPopup>
  );
}
