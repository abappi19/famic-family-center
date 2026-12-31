export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

/** PLAN 5.4: a warning at 80% of the plan's limit, an alarm at 95%. */
export function usageLevel(used: number, limit: number | null): 'ok' | 'warn' | 'alarm' {
  if (!limit) return 'ok';
  const share = used / limit;
  return share >= 0.95 ? 'alarm' : share >= 0.8 ? 'warn' : 'ok';
}
