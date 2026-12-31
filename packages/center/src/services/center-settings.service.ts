import { ATTACHMENT_OVERHEAD, MAX_ATTACHMENT_BYTES } from '@famic/crypto';
import { DEFAULT_CENTER_NAME, type CenterSettings } from '@famic/shared';
import { eq } from 'drizzle-orm';

import { env } from '../config/env.service';
import { DEFAULT_RETENTION_DAYS } from '../consts/retention.const';
import { LOCALHOST_ORIGIN } from '../consts/http.const';
import { db } from '../db/client';
import { centerSettings } from '../db/schema';
import { status } from '../utils/http-error.util';

/** The web client's origin, the only one allowed until the owner adds more. */
export const WEB_ORIGIN = 'https://famic.axonpack.dev';

/** What a center does before its owner changes anything: today's famic-api behaviour. */
export const DEFAULT_SETTINGS: CenterSettings = {
  name: DEFAULT_CENTER_NAME,
  slug: null,
  icon: null,
  accent: '#5a6f8f',
  description: '',
  signup: 'open',
  createFamily: 'anyone',
  families: 'multi',
  maxMembers: 50,
  attachments: true,
  maxUploadBytes: MAX_ATTACHMENT_BYTES + ATTACHMENT_OVERHEAD,
  retentionDays: DEFAULT_RETENTION_DAYS,
  pushGateway: false,
  allowedOrigins: [WEB_ORIGIN],
  gifs: true,
  linkPreviews: true,
};

/** Re-read at most this often per worker, so a change made by one worker reaches the others. */
const FRESH_MS = 30_000;
let cached: { settings: CenterSettings; at: number } | null = null;

/** The settings as last read; the defaults before the first read. Synchronous for the CORS check. */
export const settingsNow = (): CenterSettings => withEnv(cached?.settings ?? DEFAULT_SETTINGS);

/**
 * The operator's limits from the environment over the owner's settings, as a Supabase project's
 * storage bucket holds them: uploads off, and a cap that settings can lower but not raise. The cap
 * counts the encrypted file, so it is one MB over the file limit, like the bucket's.
 */
// Same object back for the same settings and limits: the descriptor is signed once per settings object.
let applied: { from: CenterSettings; key: string; to: CenterSettings } | null = null;
export const withEnv = (s: CenterSettings): CenterSettings => {
  const key = `${env.uploadsOff}${env.uploadCapMb}`;
  if (applied?.from === s && applied.key === key) return applied.to;
  const to = {
    ...s,
    attachments: s.attachments && !env.uploadsOff,
    maxUploadBytes: Math.min(
      s.maxUploadBytes,
      env.uploadCapMb ? (env.uploadCapMb + 1) * 1024 * 1024 : Infinity,
    ),
  };
  applied = { from: s, key, to };
  return to;
};

/** The Postgres error code, also when Drizzle wraps the driver's error. */
const codeOf = (error: unknown) => {
  const { code, cause } = (error ?? {}) as { code?: string; cause?: { code?: string } };
  return cause?.code ?? code;
};

/** The owner's changes over the defaults, read from the database when the copy is stale. */
export async function loadSettings(now = Date.now()): Promise<CenterSettings> {
  if (cached && now - cached.at < FRESH_MS) return withEnv(cached.settings);
  const [row] = await db
    .select()
    .from(centerSettings)
    .where(eq(centerSettings.id, 1))
    .catch((error: unknown) => {
      // A database not migrated yet (no table, 42P01) serves the defaults, so health and setup work.
      if (codeOf(error) === '42P01') return [];
      throw error;
    });
  cached = { settings: { ...DEFAULT_SETTINGS, ...row?.settings }, at: now };
  return withEnv(cached.settings);
}

/** Saves a change; the next `loadSettings` on this worker sees it at once. */
export async function updateSettings(patch: Partial<CenterSettings>) {
  const [row] = await db.select().from(centerSettings).where(eq(centerSettings.id, 1));
  const settings = { ...row?.settings, ...patch };
  await db
    .insert(centerSettings)
    .values({ id: 1, settings })
    .onConflictDoUpdate({ target: centerSettings.id, set: { settings, updatedAt: new Date() } });
  cached = null;
  return loadSettings();
}

/**
 * The center takes its family's name, so the two never read as different things. `from` is what the
 * family was called before (none for a new family): a center name the owner set to something else
 * is left alone.
 */
export async function followFamilyName(name: string, from?: string) {
  const current = (await loadSettings()).name;
  if (current === DEFAULT_CENTER_NAME || current === from) await updateSettings({ name });
}

/** 403 when the owner turned attachments off. */
export function requireAttachments() {
  if (!settingsNow().attachments)
    throw status(403, { error: 'Attachments are off on this center' });
}

/**
 * The web client's origin and any the owner added in settings; localhost too outside production
 * (`bun run dev`). The native app sends none.
 */
export const isAllowedOrigin = (origin: string) =>
  settingsNow().allowedOrigins.includes(origin) ||
  (!env.production && LOCALHOST_ORIGIN.test(origin));
