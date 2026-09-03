/**
 * FPL seasons run August -> May. We derive the season a record belongs to
 * from when it was created, since gameweek numbers repeat every season.
 */
export function getSeasonKey(date: string | Date | null | undefined): string {
  if (!date) return 'Unknown';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  const year = d.getUTCFullYear();
  const startYear = d.getUTCMonth() >= 6 ? year : year - 1;
  return `${startYear}/${String((startYear + 1) % 100).padStart(2, '0')}`;
}

/** Newest season first. */
export function getSeasonOptions(rows: { created_at?: string | null }[]): string[] {
  const keys = new Set<string>();
  for (const row of rows) keys.add(getSeasonKey(row.created_at));
  return [...keys].sort((a, b) => b.localeCompare(a));
}
