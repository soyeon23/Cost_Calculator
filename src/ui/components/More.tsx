/** 긴 안내를 접어 두는 '자세히' (D82) */
import type { ReactNode } from 'react';

export const More = ({ children }: { children: ReactNode }) => (
  <details className="text-slate-600">
    <summary className="w-fit cursor-pointer text-brand-700 hover:underline">자세히</summary>
    <ul className="mt-1 list-disc space-y-0.5 pl-5">{children}</ul>
  </details>
);
