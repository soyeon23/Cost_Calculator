/** 파일 이름용 시각: YYYYMMDD-HHmm (브라우저 현지 시각) */
export function fileStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export const backupFileName = (now: Date) => `rnd-cost-backup-${fileStamp(now)}.json`;
