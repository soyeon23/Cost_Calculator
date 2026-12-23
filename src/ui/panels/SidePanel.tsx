import { useEffect, useRef, type ReactNode } from 'react';

/** 화면 오른쪽에서 열리는 패널 (표 위에 겹침). Esc로 닫기 */
export function SidePanel(props: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const { onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target instanceof HTMLElement && e.target.closest('[data-popover]'))) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <aside
      ref={ref}
      role="dialog"
      aria-label={typeof props.title === 'string' ? props.title : '상세 입력'}
      className={`fixed top-16 right-0 bottom-0 z-40 flex ${props.wide ? 'w-[38rem]' : 'w-[30rem]'} max-w-full flex-col rounded-tl-2xl border-l border-sage-200 bg-white shadow-xl`}
    >
      <header className="flex items-center justify-between border-b border-slate-200 px-4 py-2">
        <h2 className="font-semibold">{props.title}</h2>
        <button type="button" aria-label="패널 닫기" className="rounded px-2 text-lg text-slate-500 hover:bg-slate-100" onClick={props.onClose}>
          ×
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">{props.children}</div>
      {props.footer && <footer className="border-t border-slate-200 px-4 py-2">{props.footer}</footer>}
    </aside>
  );
}

export function Section({ id, title, action, children }: { id?: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-brand-800">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}
