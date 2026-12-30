/** 파일 이름용 시각: YYYYMMDD-HHmm (브라우저 현지 시각) */
export function fileStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/** 불러올 때는 파일 이름을 보지 않으므로 이전 이름(rnd-cost-backup-…)도 그대로 읽는다 (D105) */
export const backupFileName = (now: Date) => `rnd-rate-backup-${fileStamp(now)}.json`;
