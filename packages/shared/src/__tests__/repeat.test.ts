import { describe, expect, it } from 'vitest';

import { formatRepeat, nextRepeat, parseRepeat } from '../repeat.util';

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 3));

describe('custom repeats', () => {
  it('reads and writes the stored text', () => {
    expect(parseRepeat('every:2:week:4,0,2')).toEqual({ every: 2, unit: 'week', days: [0, 2, 4] });
    expect(parseRepeat('every:3:day')).toEqual({ every: 3, unit: 'day' });
    expect(parseRepeat('weekly')).toBeNull();
    expect(parseRepeat('every:0:day')).toBeNull();
    expect(parseRepeat('every:2:week:7')).toBeNull();
    expect(formatRepeat({ every: 2, unit: 'week', days: [4, 0] })).toBe('every:2:week:0,4');
    expect(formatRepeat({ every: 1, unit: 'month', days: [1] })).toBe('every:1:month');
  });

  it('moves days, weeks, months and years on by N', () => {
    // 29 Dec 2026 is a Tuesday.
    expect(nextRepeat(utc(2026, 12, 29), 'every:3:day')).toEqual(utc(2027, 1, 1));
    expect(nextRepeat(utc(2026, 12, 29), 'every:2:week')).toEqual(utc(2027, 1, 12));
    expect(nextRepeat(utc(2026, 1, 31), 'every:1:month')).toEqual(utc(2026, 2, 28));
    expect(nextRepeat(utc(2026, 12, 29), 'every:2:month')).toEqual(utc(2027, 2, 28));
    expect(nextRepeat(utc(2026, 12, 29), 'every:2:year')).toEqual(utc(2028, 12, 29));
  });

  it('takes the next chosen weekday, or the first one every N weeks on', () => {
    // Tue → Thu the same week.
    expect(nextRepeat(utc(2026, 12, 29), 'every:1:week:0,4')).toEqual(utc(2026, 12, 31));
    // Thu, last chosen day → Sunday two weeks after this week's Sunday.
    expect(nextRepeat(utc(2026, 12, 31), 'every:2:week:0,4')).toEqual(utc(2027, 1, 10));
    expect(nextRepeat(utc(2026, 12, 31), 'every:1:week:0,4')).toEqual(utc(2027, 1, 3));
  });

  it('leaves the plain intervals to nextOccurrence', () => {
    expect(nextRepeat(utc(2026, 12, 29), 'daily')).toEqual(utc(2026, 12, 30));
  });
});
