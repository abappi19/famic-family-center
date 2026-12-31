import { env } from '../config/env.service';
import { drivers } from '../drivers';
import { memoryHit } from '../drivers/kv/memory-kv.driver';
import { status } from '../utils/http-error.util';
import { type BudgetName, BUDGETS, ROUTE_BUDGETS } from './rate-budget.const';

/** 429 with whole seconds until the window resets, so the client has a `Retry-After` to honour. */
function tooMany(resetAt: number, now: number) {
  const retryAfter = Math.max(1, Math.ceil((resetAt - now) / 1000));
  return status(429, { error: 'Too many attempts. Try again in a minute.', retryAfter });
}

/**
 * Fixed-window counter in this process's memory, thrown as 429 when the limit is passed. For
 * per-request walls and hints, where a worker's own count is enough.
 */
export function checkRate(key: string, limit: number, windowMs: number, now = Date.now()) {
  const { count, resetAt } = memoryHit(key, windowMs, now);
  if (count > limit) throw tooMany(resetAt, now);
}

/**
 * The same, counted by the runtime's kv driver, so every worker shares it: sign-in, sign-up and
 * invite limits, which must hold on runtimes that spread requests over many workers.
 */
export async function checkSharedRate(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
) {
  const { count, resetAt } = await drivers().kv.hit(key, windowMs, now);
  if (count > limit) throw tooMany(resetAt, now);
}

/**
 * Spends one budget from the table (`rate-budget.const.ts`) and throws 429 when it is past. `subject`
 * is the address, user or device the count is for; a `none` budget has no subject.
 */
export async function checkBudget(name: BudgetName, subject?: string, now = Date.now()) {
  const { limit, windowMs, shared } = BUDGETS[name];
  const key = subject === undefined ? name : `${name}:${subject}`;
  if (shared) await checkSharedRate(key, limit, windowMs, now);
  else checkRate(key, limit, windowMs, now);
}

/**
 * The budgets a route spends, run by `app.ts` before its handler. A budget whose subject isn't known
 * here (no device yet, a body field) is left to the handler.
 */
export async function checkRouteBudgets(
  method: string,
  route: string,
  who: { ip: string; userId?: string; deviceId?: string | null },
) {
  const pattern = route.length > 1 ? route.replace(/\/$/, '') : route;
  const names = [...(ROUTE_BUDGETS[`${method} ${pattern}`] ?? [])];
  if (who.userId) names.push('user-all');
  for (const name of names) {
    const { key } = BUDGETS[name];
    if (key === 'none') await checkBudget(name);
    else if (key === 'ip') await checkBudget(name, who.ip);
    else if (key === 'user' && who.userId) await checkBudget(name, who.userId);
    else if (key === 'device' && who.deviceId) await checkBudget(name, who.deviceId);
  }
}

type RequestContext = {
  request: Request;
  // `onRequest` runs before Elysia parses headers into a record, so it may be absent there; fall
  // back to the raw `Request` headers, which always carry what Cloudflare set.
  headers?: Record<string, string | undefined>;
  server: { requestIP: (request: Request) => { address: string } | null } | null;
};

/**
 * The caller's address. The socket's by default: any header can be sent by anyone. Behind the
 * Cloudflare tunnel every socket is cloudflared, so with `TRUST_PROXY=cloudflare` the address comes
 * from `cf-connecting-ip`, which Cloudflare overwrites on the way in. `x-forwarded-for` is never
 * read.
 */
export function clientIp({ request, headers, server }: RequestContext): string {
  if (env.trustProxy === 'cloudflare') {
    const cf = headers?.['cf-connecting-ip'] ?? request.headers.get('cf-connecting-ip');
    if (cf) return cf;
  }
  return server?.requestIP(request)?.address ?? 'unknown';
}

export const MINUTE = 60_000;

/**
 * Blanket per-IP ceiling across every endpoint, the first wall a bot or application-layer flood
 * meets before any route-specific bucket. Cloudflare already absorbs volumetric DDoS at the edge;
 * this is defence in depth for floods that reach the container. Set high enough that a whole family
 * behind one home NAT (every device shares its `cf-connecting-ip`) never trips it in normal use.
 */
export const GLOBAL_IP_LIMIT = 1000;
