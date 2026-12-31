/**
 * The phone readings a family member can be asked for, one at a time. Each maps to one sharing
 * policy, so a request is gated per category. `expenses` is server-applied, not asked for here.
 */
export type InsightCategory =
  | 'presence'
  | 'device'
  | 'devices'
  | 'location'
  | 'screenTime'
  | 'media'
  | 'appUsage'
  | 'appDetail'
  | 'clock'
  | 'focus'
  | 'storage'
  | 'activity';

/** What apps before the clock, focus, storage and activity readings understand. */
export const LEGACY_CATEGORIES: readonly InsightCategory[] = [
  'presence',
  'device',
  'devices',
  'location',
  'screenTime',
  'media',
  'appUsage',
  'appDetail',
];

export const INSIGHT_CATEGORIES: readonly InsightCategory[] = [
  ...LEGACY_CATEGORIES,
  'clock',
  'focus',
  'storage',
  'activity',
];

/**
 * `appDetail` (time per app) is no longer a category of its own: "App usage" covers the totals and
 * the per-app list, under the `appUsage` policy. The id stays on the wire so older apps can still
 * ask for it and answer it; each side reads its policy through here.
 */
export function policyCategory<T extends string>(category: T): T | 'appUsage' {
  return category === 'appDetail' ? 'appUsage' : category;
}

/** A request for App usage asks for both halves, so an older app answers the per-app list too. */
export function withAppDetail(categories: InsightCategory[]): InsightCategory[] {
  return categories.includes('appUsage') && !categories.includes('appDetail')
    ? [...categories, 'appDetail']
    : categories;
}
