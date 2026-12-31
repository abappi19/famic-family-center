import { env } from '../config/env.service';
import { drivers } from '../drivers';
import { memoryHit } from '../drivers/kv/memory-kv.driver';
import { status } from '../utils/http-error.util';
import {
  type BudgetName,
  BUDGETS,
  ROUTE_BUDGETS,
  ROUTE_INPUTS,
  WALL_EXEMPT,
} from './rate-budget.const';

/** 429 with whole seconds until the window resets, so the client has a `Retry-After` to honour. */
function tooMany(resetAt: number, now: number) {
  const retryAfter = Math.max(1, Math.ceil((resetAt - now) / 1000));
  const wait = retryAfter > 90 ? `in ${Math.ceil(retryAfter / 60)} minutes` : 'in a minute';
  return status(429, { error: `Too many attempts. Try again ${wait}.`, retryAfter });
}

/**
 * Fixed-window counter in this process's memory, thrown as 429 when the limit is passed. Only for
 * the cheap first wall each worker keeps before any query; the real limits are `BUDGETS`.
 */
export function checkRate(key: string, limit: number, windowMs: number, now = Date.now()) {
  const { count, resetAt } = memoryHit(key, windowMs, now);
  if (count > limit) throw tooMany(resetAt, now);
}

/** Who a request is, for the budgets' subjects. `body` is the checked body, for `input` subjects. */
export type Who = { ip: string; userId?: string; deviceId?: string | null; body?: unknown };

/** The counter key of a budget for this caller, or null when its subject isn't known here. */
function keyOf(name: BudgetName, who: Who, input?: string): string | null {
  const { key } = BUDGETS[name];
  const subject =
    key === 'none'
      ? ''
      : key === 'ip'
        ? who.ip
        : key === 'user'
          ? who.userId
          : key === 'device'
            ? who.deviceId
            : input;
  if (subject === undefined || subject === null) return null;
  return key === 'none' ? name : `${name}:${subject}`;
}

/** The budgets a route spends and the keys they count under; one kv batch, one statement. */
async function countBudgets(
  names: BudgetName[],
  who: Who,
  route: string,
  spend: boolean,
  now: number,
) {
  const input = ROUTE_INPUTS[route]?.(who.body as never);
  const picked = names.flatMap((name) => {
    const key = keyOf(name, who, input);
    if (!key) return [];
    const lock = 'lock' in BUDGETS[name];
    // A lock is only read on the way in (by 0); `recordFailure` spends it.
    return [{ name, key, lock, by: Number(spend !== lock) as 0 | 1 }];
  });
  const counts = await drivers().kv.hit(
    picked.map(({ key, by, name }) => ({ key, by, windowMs: BUDGETS[name].windowMs })),
    now,
  );
  return picked.map((p, i) => ({ ...p, ...counts[i]! }));
}

/** The 429 for the first budget past its limit (the latest reset when several are). */
function refuse(
  results: { name: BudgetName; lock: boolean; count: number; resetAt: number }[],
  route: string,
  now: number,
) {
  const over = results.filter(({ name, lock, count }) =>
    lock ? count >= BUDGETS[name].limit : count > BUDGETS[name].limit,
  );
  if (!over.length) return;
  const resetAt = Math.max(...over.map((o) => o.resetAt));
  // The bucket and route only: a key can hold an address or a username.
  console.warn(
    `Rate limited ${route}: ${over.map((o) => o.name).join(', ')}, ${Math.ceil((resetAt - now) / 1000)}s`,
  );
  throw tooMany(resetAt, now);
}

const routeKey = (method: string, route: string) =>
  `${method} ${route.length > 1 ? route.replace(/\/$/, '') : route}`;

/**
 * Spends one budget from the table and throws 429 when it is past. `subject` is the address, user
 * or device the count is for; a `none` budget has no subject.
 */
export async function checkBudget(name: BudgetName, subject?: string, now = Date.now()) {
  const key = subject === undefined ? name : `${name}:${subject}`;
  const [hit] = await drivers().kv.hit([{ key, by: 1, windowMs: BUDGETS[name].windowMs }], now);
  if (hit!.count > BUDGETS[name].limit) throw tooMany(hit!.resetAt, now);
}

/** `checkBudget` for a budget whose excess is dropped quietly (a wake push, a live hint). */
export const withinBudget = (name: BudgetName, subject: string) =>
  checkBudget(name, subject).then(
    () => true,
    () => false,
  );

/**
 * Every budget a request spends, run by `app.ts` and the Edge handler before its handler: the
 * address wall, the route's own budgets, the person's overall budget, and a read of the route's
 * lockouts, all counted in one statement. A budget whose subject isn't known here is skipped.
 */
export async function checkRouteBudgets(method: string, route: string, who: Who, now = Date.now()) {
  const at = routeKey(method, route);
  const names = [...(ROUTE_BUDGETS[at] ?? [])];
  if (!WALL_EXEMPT.has(at)) names.push('wall');
  if (who.userId) names.push('user-all');
  refuse(await countBudgets(names, who, at, true, now), at, now);
}

/** HTTP answers that count against a route's lockouts: a wrong password, a code nobody holds. */
export const FAILURE_STATUSES = new Set([401, 404]);

/** Counts a failed answer against the route's lockouts, so the next try may meet the lock. */
export async function recordFailure(method: string, route: string, who: Who, now = Date.now()) {
  const at = routeKey(method, route);
  const locks = (ROUTE_BUDGETS[at] ?? []).filter((name) => 'lock' in BUDGETS[name]);
  if (locks.length) await countBudgets(locks, who, at, false, now);
}

type RequestContext = {
  request: Request;
  // `onRequest` runs before Elysia parses headers into a record, so it may be absent there; fall
  // back to the raw `Request` headers.
  headers?: Record<string, string | undefined>;
  server: { requestIP: (request: Request) => { address: string } | null } | null;
};

/**
 * The caller's address, as `TRUST_PROXY` says the center is reached. Any header can be sent by
 * anyone, so only the one the proxies in front overwrite or append counts:
 *
 * - unset: the socket's address.
 * - `cloudflare`: `cf-connecting-ip`, which Cloudflare overwrites on the way in. For a Supabase
 *   project (behind Cloudflare) and a Cloudflare Tunnel; spoofable anywhere else.
 * - `xff` or `xff:<n>`: the `n`th entry from the right of `x-forwarded-for` (default 1). Each
 *   proxy appends the address it saw, so entries left of the trusted ones are the caller's to
 *   invent. The stack's gateway (Envoy, Kong) appends one; Caddy and Tailscale Funnel in front of it
 *   replace the header with the caller's address first, so those reaches use `xff:2`.
 */
export function clientIp({ request, headers, server }: RequestContext): string {
  const header = (name: string) => headers?.[name] ?? request.headers.get(name) ?? undefined;
  const mode = env.trustProxy;
  if (mode === 'cloudflare') {
    const cf = header('cf-connecting-ip');
    if (cf) return cf;
  }
  const xff = mode && /^xff(?::(\d))?$/.exec(mode);
  if (xff) {
    const hops =
      header('x-forwarded-for')
        ?.split(',')
        .map((entry) => entry.trim()) ?? [];
    const found = hops[hops.length - Number(xff[1] ?? 1)];
    if (found) return found;
  }
  return server?.requestIP(request)?.address ?? 'unknown';
}

export const MINUTE = 60_000;

/**
 * The per-worker first wall: the same number as the shared `wall` budget, checked in memory before
 * any query, so a flood from one address is shed without touching the database.
 */
export const GLOBAL_IP_LIMIT = BUDGETS.wall.limit;
