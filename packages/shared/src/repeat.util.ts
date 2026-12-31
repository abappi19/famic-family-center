import { type Interval, nextOccurrence } from './recurrence.util';

export type RepeatUnit = 'day' | 'week' | 'month' | 'year';

/** A custom repeat: every `every` units, and for weeks on which weekdays (0 = Sunday). */
export type CustomRepeat = { every: number; unit: RepeatUnit; days?: number[] };

/**
 * How a todo repeats: one of the plain intervals, or a custom one stored as text,
 * `every:<n>:<unit>[:<weekdays>]`, e.g. `every:2:week:0,2,4` (every other week on Sun, Tue, Thu).
 * Text, so the column and the sync stay as they are.
 */
export type TodoRepeat = Interval | `every:${string}`;

export const CUSTOM_REPEAT =
  /^every:([1-9]\d{0,2}):(day|week|month|year)(?::([0-6](?:,[0-6]){0,6}))?$/;

export function parseRepeat(repeat: string): CustomRepeat | null {
  const m = CUSTOM_REPEAT.exec(repeat);
  if (!m) return null;
  const days = m[3] ? [...new Set(m[3].split(',').map(Number))].sort() : undefined;
  return { every: Number(m[1]), unit: m[2] as RepeatUnit, ...(days && { days }) };
}

export function formatRepeat({ every, unit, days }: CustomRepeat): TodoRepeat {
  const tail = unit === 'week' && days?.length ? `:${[...days].sort().join(',')}` : '';
  return `every:${every}:${unit}${tail}`;
}

const addUTCDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x;
};

/**
 * The next occurrence of a todo's repeat after `from`, in UTC like `nextOccurrence`. A weekly
 * repeat on chosen weekdays takes the next chosen day in the same week, else the first chosen day
 * `every` weeks on (weeks start on Sunday).
 */
export function nextRepeat(from: Date, repeat: TodoRepeat): Date {
  const custom = parseRepeat(repeat);
  if (!custom) return nextOccurrence(from, repeat as Interval);
  const { every, unit, days } = custom;
  if (unit === 'day') return addUTCDays(from, every);
  if (unit === 'week') {
    if (!days?.length) return addUTCDays(from, 7 * every);
    const today = from.getUTCDay();
    const later = days.find((d) => d > today);
    if (later !== undefined) return addUTCDays(from, later - today);
    // Back to this week's Sunday, on `every` weeks, then the first chosen day.
    return addUTCDays(from, 7 * every - today + days[0]!);
  }
  let d = from;
  for (let i = 0; i < every; i++) d = nextOccurrence(d, unit === 'month' ? 'monthly' : 'yearly');
  return d;
}
