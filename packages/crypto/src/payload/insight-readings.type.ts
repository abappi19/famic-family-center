export const MAX_LINKED_DEVICES = 50;

export const MAX_APPS = 100;

/** One battery sample on the wire: `[epoch ms, whole percent 0..100, 1 when charging else 0]`. */
export type BatterySampleWire = [number, number, 0 | 1];
/** Most samples one answer carries. */
export const MAX_BATTERY_HISTORY = 100;
/**
 * Battery and charging. `history` is the last 24 hours, oldest first, and is newer and optional, so
 * an older app still reads the current level.
 */
export type PresenceReading = {
  battery: number;
  charging: boolean;
  history?: BatterySampleWire[];
};
/**
 * Volume per stream (0..1), ringer mode and the network in use. `wifiLevel` (0 weak to 4 strong) is
 * newer and optional, so an older app still reads the rest.
 */
export type DeviceReading = {
  volume: { media: number; ring: number; alarm: number; notification: number };
  ringer: 'normal' | 'vibrate' | 'silent';
  network: 'wifi' | 'cellular' | 'ethernet' | 'none' | 'other';
  wifiLevel?: number;
};
/**
 * The phone's clock: its time zone and UTC offset (so the asker sees the local time), and the next
 * alarm. `nextAlarm` is null when none is set and absent when the phone's app is too old to read it.
 */
export type ClockReading = { timeZone: string; offsetMin: number; nextAlarm?: number | null };
/** Do Not Disturb and charging. Absent fields are ones the phone's app is too old to read. */
export type FocusReading = {
  dnd?: 'off' | 'priority' | 'alarms' | 'silence' | null;
  ringer?: 'normal' | 'vibrate' | 'silent' | null;
  battery: number;
  charging: boolean;
  plug?: 'ac' | 'usb' | 'wireless' | null;
  fullInMs?: number | null;
};
/**
 * Free and total storage, and this month's mobile and Wi-Fi data. `data` says why the data is
 * missing: Usage access is off, or the phone's app is too old.
 */
export type StorageReading = {
  freeBytes: number;
  totalBytes: number;
  mobileBytes?: number;
  wifiBytes?: number;
  data?: 'usage-access' | 'update';
};
/**
 * Steps counted today (since `since`, midnight when the count is the whole day) and whether the
 * phone was moving. `needs` says why there are none: the step permission is off, or the app is old.
 */
export type ActivityReading = {
  steps?: number;
  since?: number;
  moving?: boolean;
  needs?: 'permission' | 'update' | 'no-sensor';
};
export type LocationReading = { lat: number; lng: number; accuracy?: number };
/** `byHour` is today's foreground time per local hour, 24 entries. */
export type ScreenTimeReading = { todayMs: number; weekMs: number; byHour: number[] };
export type MediaReading = { todayMs: number };
export type AppUsageReading = { appCount: number; launches: number };
export type AppDetailReading = {
  apps: { app: string; label: string; foregroundMs: number; launches: number }[];
};
/** The member's linked devices, no IPs or locations: what kind, which model/browser and OS, and when last active. */
export type DeviceListReading = {
  devices: {
    kind: 'phone' | 'tablet' | 'web' | 'desktop' | 'other';
    name: string;
    os?: string;
    appVersion?: string;
    lastActive?: number;
  }[];
};

/**
 * A category the member didn't read: `declined` (not shared with this viewer), `unavailable`
 * (couldn't read), or `update` (their app is too old for it; only ever on the newer categories, so
 * an older app never sees it).
 */
export type InsightMarker = 'declined' | 'unavailable' | 'update';

/** One response carries a result per asked category: a reading, or why there isn't one. */
export type InsightReadings = {
  presence?: PresenceReading | InsightMarker;
  device?: DeviceReading | InsightMarker;
  devices?: DeviceListReading | InsightMarker;
  location?: LocationReading | InsightMarker;
  screenTime?: ScreenTimeReading | InsightMarker;
  media?: MediaReading | InsightMarker;
  appUsage?: AppUsageReading | InsightMarker;
  appDetail?: AppDetailReading | InsightMarker;
  clock?: ClockReading | InsightMarker;
  focus?: FocusReading | InsightMarker;
  storage?: StorageReading | InsightMarker;
  activity?: ActivityReading | InsightMarker;
};
