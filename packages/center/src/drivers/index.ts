import type { Drivers } from './drivers.type';

export type * from './drivers.type';

type FillDefaults = (next: Partial<Drivers>, current: Drivers | null) => Drivers;

let current: Drivers | null = null;
let fillDefaults: FillDefaults | null = null;

/**
 * Registered by `drivers/defaults.ts`, which `app.ts` imports. Kept out of this module so a bundle
 * of one service, whose entry sets every driver itself, never pulls in the default drivers (FCM).
 */
export function setDefaultDrivers(fill: FillDefaults) {
  fillDefaults = fill;
}

/**
 * Picks the center's drivers (PLAN 4.2). Each entry (`src/index.ts` for Bun) calls it once before
 * serving; what it leaves out keeps its current driver, or the registered default.
 */
export function setDrivers(next: Partial<Drivers> = {}) {
  current = fillDefaults ? fillDefaults(next, current) : ({ ...current, ...next } as Drivers);
}

/** The drivers in use; the defaults until an entry sets them (tests run on the defaults). */
export function drivers(): Drivers {
  if (!current) setDrivers();
  return current!;
}
