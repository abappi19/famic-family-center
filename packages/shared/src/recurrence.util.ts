export type Interval = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';

/** Friday and Saturday, the weekend in Bangladesh, skipped by `weekdays`. */
const WEEKEND = [5, 6];

/** The next occurrence in UTC. A month-end day clamps to the shorter month (ponytail: and stays clamped; store an anchor day if that matters). */
export function nextOccurrence(from: Date, interval: Interval): Date {
  const d = new Date(from);
  if (interval === 'weekdays') {
    // ponytail: the UTC day, right for UTC+ zones such as Dhaka; a local day if users go west.
    do d.setUTCDate(d.getUTCDate() + 1);
    while (WEEKEND.includes(d.getUTCDay()));
    return d;
  }
  if (interval === 'daily' || interval === 'weekly') {
    d.setUTCDate(d.getUTCDate() + (interval === 'daily' ? 1 : 7));
    return d;
  }
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + (interval === 'monthly' ? 1 : 12));
  const daysInMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(from.getUTCDate(), daysInMonth));
  return d;
}
