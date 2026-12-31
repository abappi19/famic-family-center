import type { InsightCategory } from './insight-category.util';
import {
  MAX_APPS,
  MAX_BATTERY_HISTORY,
  MAX_LINKED_DEVICES,
  type InsightReadings,
} from './insight-readings.type';
import { isCoordinates, isOptionalNumber, isOptionalString, isString } from './check.util';

const DAY_MS = 86_400_000;
const isLevel = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 1;
const isMs = (value: unknown, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
const isMarker = (value: unknown) =>
  value === 'declined' || value === 'unavailable' || value === 'update';
const oneOf = (value: unknown, options: readonly unknown[]) =>
  value === undefined || value === null || options.includes(value);

/** Each reading is a marker string, or an object this version can read; an unknown shape fails. */
const READING_CHECKS: Record<InsightCategory, (value: Record<string, unknown>) => boolean> = {
  presence: (v) =>
    isLevel(v.battery) &&
    typeof v.charging === 'boolean' &&
    (v.history === undefined ||
      (Array.isArray(v.history) &&
        v.history.length <= MAX_BATTERY_HISTORY &&
        v.history.every(
          (s) =>
            Array.isArray(s) &&
            s.length === 3 &&
            isMs(s[0], 1e14) &&
            typeof s[1] === 'number' &&
            s[1] >= 0 &&
            s[1] <= 100 &&
            (s[2] === 0 || s[2] === 1),
        ))),
  device: (v) =>
    !!v.volume &&
    typeof v.volume === 'object' &&
    ['media', 'ring', 'alarm', 'notification'].every((k) =>
      isLevel((v.volume as Record<string, unknown>)[k]),
    ) &&
    ['normal', 'vibrate', 'silent'].includes(v.ringer as string) &&
    ['wifi', 'cellular', 'ethernet', 'none', 'other'].includes(v.network as string) &&
    oneOf(v.wifiLevel, [0, 1, 2, 3, 4]),
  devices: (v) =>
    Array.isArray(v.devices) &&
    v.devices.length <= MAX_LINKED_DEVICES &&
    v.devices.every(
      (d: Record<string, unknown>) =>
        !!d &&
        ['phone', 'tablet', 'web', 'desktop', 'other'].includes(d.kind as string) &&
        isString(d.name) &&
        isOptionalString(d.os, 100) &&
        isOptionalString(d.appVersion, 50) &&
        isOptionalNumber(d.lastActive),
    ),
  location: (v) => isCoordinates(v),
  screenTime: (v) =>
    isMs(v.todayMs, DAY_MS) &&
    isMs(v.weekMs, 7 * DAY_MS) &&
    Array.isArray(v.byHour) &&
    v.byHour.length === 24 &&
    v.byHour.every((h) => isMs(h, 3_600_000)),
  media: (v) => isMs(v.todayMs, DAY_MS),
  appUsage: (v) => isMs(v.appCount, 10_000) && isMs(v.launches, 100_000),
  appDetail: (v) =>
    Array.isArray(v.apps) &&
    v.apps.length <= MAX_APPS &&
    v.apps.every(
      (app: Record<string, unknown>) =>
        !!app &&
        isString(app.app) &&
        isString(app.label) &&
        isMs(app.foregroundMs, DAY_MS) &&
        isMs(app.launches, 100_000),
    ),
  clock: (v) =>
    isString(v.timeZone, 64) &&
    typeof v.offsetMin === 'number' &&
    Math.abs(v.offsetMin) <= 14 * 60 &&
    (v.nextAlarm === undefined || v.nextAlarm === null || isOptionalNumber(v.nextAlarm)),
  focus: (v) =>
    isLevel(v.battery) &&
    typeof v.charging === 'boolean' &&
    oneOf(v.dnd, ['off', 'priority', 'alarms', 'silence']) &&
    oneOf(v.ringer, ['normal', 'vibrate', 'silent']) &&
    oneOf(v.plug, ['ac', 'usb', 'wireless']) &&
    (v.fullInMs === undefined || v.fullInMs === null || isMs(v.fullInMs, DAY_MS)),
  storage: (v) =>
    isMs(v.freeBytes, Number.MAX_SAFE_INTEGER) &&
    isMs(v.totalBytes, Number.MAX_SAFE_INTEGER) &&
    (v.mobileBytes === undefined || isMs(v.mobileBytes, Number.MAX_SAFE_INTEGER)) &&
    (v.wifiBytes === undefined || isMs(v.wifiBytes, Number.MAX_SAFE_INTEGER)) &&
    oneOf(v.data, ['usage-access', 'update']),
  activity: (v) =>
    (v.steps === undefined || isMs(v.steps, 1_000_000)) &&
    isOptionalNumber(v.since) &&
    (v.moving === undefined || typeof v.moving === 'boolean') &&
    oneOf(v.needs, ['permission', 'update', 'no-sensor']),
};

export function isReadings(value: unknown): value is InsightReadings {
  if (!value || typeof value !== 'object') return false;
  for (const [key, result] of Object.entries(value)) {
    const check = READING_CHECKS[key as InsightCategory];
    if (!check) return false;
    if (isMarker(result)) continue;
    if (!result || typeof result !== 'object' || !check(result as Record<string, unknown>))
      return false;
  }
  return true;
}
