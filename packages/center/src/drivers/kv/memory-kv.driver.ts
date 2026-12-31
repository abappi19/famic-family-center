import type { KvDriver } from '../drivers.type';

const windows = new Map<string, { count: number; resetAt: number }>();

/**
 * One fixed window in this process's memory. ponytail: resets on restart and is not shared between
 * workers, which is fine for one API container and for per-request hints anywhere.
 */
export function memoryHit(key: string, windowMs: number, now: number) {
  const entry = windows.get(key);
  if (!entry || entry.resetAt <= now) {
    const fresh = { count: 1, resetAt: now + windowMs };
    windows.set(key, fresh);
    if (windows.size > 50_000) sweep(now);
    return fresh;
  }
  entry.count += 1;
  return entry;
}

function sweep(now: number) {
  for (const [key, entry] of windows) if (entry.resetAt <= now) windows.delete(key);
}

export const memoryKv: KvDriver = {
  hit: async (key, windowMs, now) => memoryHit(key, windowMs, now),
};
