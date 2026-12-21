import type { z } from 'zod';

/** Zod 오류 → "항목: 메시지" 목록 (경로의 키를 한국어 라벨로 치환) */
export function zodMessages(error: z.ZodError, labels: Record<string, string>): string[] {
  const out = error.issues.map((issue) => {
    const path = issue.path
      .map((p) => {
        if (typeof p === 'number') return `${p + 1}번째`;
        const key = String(p);
        if (/^\d{4}$/.test(key)) return `${key}년`;
        return labels[key] ?? key;
      })
      .filter((s) => s !== '')
      .join(' ');
    return path ? `${path}: ${issue.message}` : issue.message;
  });
  return [...new Set(out)];
}
