import { DESCRIPTOR_PATH, FAMIC_CENTER_PATH } from '../consts/center.const';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * Whose count a budget is: the caller's address, user or device; `input` for the subject a route
 * reads from its body (`ROUTE_INPUTS`); `none` for one count across the center.
 */
type BudgetKey = 'ip' | 'user' | 'device' | 'input' | 'none';

type Budget = {
  key: BudgetKey;
  limit: number;
  windowMs: number;
  /**
   * A lockout: only failed answers (401, 404) count, and once `limit` of them land in the window
   * the route is refused until the window ends. Two tiers on one route (minutes, then a day) are
   * the backoff: a guesser who waits out the first lock soon runs into the second.
   */
  lock?: true;
};

/**
 * Every rate limit in one place. Each is counted by the runtime's kv driver: Postgres on the Edge
 * Functions, so every isolate sees the same count, and a request's budgets cost one statement.
 *
 * The busy limits are set from the app's real traffic with room to spare: one `POST /envelopes`
 * per message (a day's backlog drains in one go), acks debounced to 250 ms (240 a minute at most),
 * three directory reads per sync and a sync after every send, one upload per photo (picked one at a
 * time), and a link screen that polls about once a second.
 */
export const BUDGETS = {
  // every request: a flood from one address, then one person across endpoints and devices
  wall: { key: 'ip', limit: 3000, windowMs: MINUTE },
  'user-all': { key: 'user', limit: 1200, windowMs: MINUTE },
  // sign-in: a password guesser is slowed per address and per account, then locked out
  'login-ip': { key: 'ip', limit: 20, windowMs: MINUTE },
  'login-user': { key: 'input', limit: 10, windowMs: MINUTE },
  'login-fail-user': { key: 'input', limit: 5, windowMs: 15 * MINUTE, lock: true },
  'login-fail-user-day': { key: 'input', limit: 20, windowMs: 24 * HOUR, lock: true },
  'login-fail-ip': { key: 'ip', limit: 20, windowMs: 15 * MINUTE, lock: true },
  // many addresses guessing many accounts: the whole center's sign-in pauses for the hour
  'login-fail-center': { key: 'none', limit: 100, windowMs: HOUR, lock: true },
  signup: { key: 'ip', limit: 5, windowMs: MINUTE },
  // Google sign-in: a token can't be guessed, so only the address is slowed and locked, never the
  // account or the center (a center-wide lock would let anyone turn Google sign-in off)
  'google-ip': { key: 'ip', limit: 20, windowMs: MINUTE },
  'google-fail-ip': { key: 'ip', limit: 20, windowMs: 15 * MINUTE, lock: true },
  password: { key: 'user', limit: 5, windowMs: MINUTE },
  phone: { key: 'user', limit: 5, windowMs: MINUTE },
  'google-link': { key: 'user', limit: 5, windowMs: MINUTE },
  'backup-key': { key: 'user', limit: 10, windowMs: MINUTE },
  'delete-me': { key: 'user', limit: 5, windowMs: MINUTE },
  // invites: a code nobody holds is a guess, so misses lock out per address and center-wide
  'invite-preview': { key: 'ip', limit: 30, windowMs: MINUTE },
  'invite-accept': { key: 'user', limit: 10, windowMs: MINUTE },
  'invite-miss-ip': { key: 'ip', limit: 10, windowMs: HOUR, lock: true },
  'invite-miss-center': { key: 'none', limit: 100, windowMs: HOUR, lock: true },
  'invite-create': { key: 'user', limit: 20, windowMs: MINUTE },
  // linking a browser
  'link-create': { key: 'ip', limit: 10, windowMs: MINUTE },
  'link-poll': { key: 'ip', limit: 120, windowMs: MINUTE },
  'link-events': { key: 'ip', limit: 30, windowMs: MINUTE },
  'link-approve': { key: 'user', limit: 10, windowMs: MINUTE },
  // admin: the setup token and the operator password are guessed like a sign-in
  'admin-setup-ip': { key: 'ip', limit: 10, windowMs: MINUTE },
  'admin-session-ip': { key: 'ip', limit: 10, windowMs: MINUTE },
  'admin-session': { key: 'none', limit: 30, windowMs: MINUTE },
  'admin-fail-ip': { key: 'ip', limit: 5, windowMs: 15 * MINUTE, lock: true },
  'admin-fail-center': { key: 'none', limit: 20, windowMs: HOUR, lock: true },
  'admin-fail-center-day': { key: 'none', limit: 50, windowMs: 24 * HOUR, lock: true },
  // sends
  send: { key: 'device', limit: 240, windowMs: MINUTE },
  // a wake push rings a phone; past this a send still goes out, only without the wake
  wake: { key: 'user', limit: 20, windowMs: 10 * MINUTE },
  ack: { key: 'device', limit: 300, windowMs: MINUTE },
  attach: { key: 'device', limit: 60, windowMs: 10 * MINUTE },
  'attach-ack': { key: 'device', limit: 120, windowMs: MINUTE },
  'attach-get': { key: 'device', limit: 120, windowMs: MINUTE },
  // presence
  presence: { key: 'device', limit: 30, windowMs: MINUTE },
  'last-seen': { key: 'user', limit: 20, windowMs: MINUTE },
  'realtime-token': { key: 'device', limit: 10, windowMs: MINUTE },
  typing: { key: 'device', limit: 30, windowMs: MINUTE },
  viewing: { key: 'device', limit: 30, windowMs: MINUTE },
  // reads and one-offs
  gifs: { key: 'user', limit: 60, windowMs: MINUTE },
  'ice-servers': { key: 'device', limit: 10, windowMs: MINUTE },
  preview: { key: 'user', limit: 30, windowMs: MINUTE },
  bundles: { key: 'user', limit: 60, windowMs: MINUTE },
  export: { key: 'user', limit: 10, windowMs: 10 * MINUTE },
  avatar: { key: 'user', limit: 10, windowMs: 10 * MINUTE },
  'avatar-get': { key: 'user', limit: 300, windowMs: MINUTE },
} as const satisfies Record<string, Budget>;

export type BudgetName = keyof typeof BUDGETS;

/** `METHOD route` (Elysia's pattern, no trailing slash) to the budgets it spends, in order. */
export const ROUTE_BUDGETS: Record<string, BudgetName[]> = {
  'POST /auth/login': [
    'login-ip',
    'login-user',
    'login-fail-user',
    'login-fail-user-day',
    'login-fail-ip',
    'login-fail-center',
  ],
  'POST /auth/signup': ['signup'],
  'POST /auth/google': ['google-ip', 'google-fail-ip'],
  'PUT /me/password': ['password'],
  'PUT /me/phone': ['phone'],
  'PUT /me/google': ['google-link'],
  'GET /me/backup-key': ['backup-key'],
  'PUT /me/backup-key': ['backup-key'],
  'DELETE /me': ['delete-me'],
  'GET /invites/:code': ['invite-preview', 'invite-miss-ip', 'invite-miss-center'],
  'POST /invites/:code': ['invite-accept', 'invite-miss-ip', 'invite-miss-center'],
  'POST /families/:id/invites': ['invite-create'],
  'POST /link-requests': ['link-create'],
  'GET /link-requests/:id': ['link-poll'],
  'GET /link-requests/:id/events': ['link-events'],
  'POST /link-requests/:id/approve': ['link-approve'],
  'POST /admin/api/v1/setup': ['admin-setup-ip', 'admin-fail-ip', 'admin-fail-center'],
  'POST /admin/api/v1/claim': ['admin-setup-ip', 'admin-fail-ip', 'admin-fail-center'],
  'POST /admin/api/v1/session': [
    'admin-session-ip',
    'admin-session',
    'admin-fail-ip',
    'admin-fail-center',
    'admin-fail-center-day',
  ],
  'POST /envelopes': ['send'],
  'POST /envelopes/ack': ['ack'],
  'POST /envelopes/pull': ['ack'],
  'POST /attachments': ['attach'],
  'POST /attachments/:id/ack': ['attach-ack'],
  'GET /attachments/:id': ['attach-get'],
  'POST /v1/presence': ['presence'],
  'GET /v1/last-seen': ['last-seen'],
  'POST /v1/realtime/token': ['realtime-token'],
  'GET /gifs/search': ['gifs'],
  'GET /gifs/trending': ['gifs'],
  'GET /calls/ice-servers': ['ice-servers'],
  'GET /link-preview': ['preview'],
  'GET /users/:id/bundles': ['bundles'],
  'GET /me/export': ['export'],
  'PUT /me/avatar': ['avatar'],
  'GET /users/:id/avatar/:hash': ['avatar-get'],
};

/** The `input` subject of a route's budgets, read from its checked body. */
export const ROUTE_INPUTS: Record<string, (body: never) => string> = {
  'POST /auth/login': (body: { username: string }) => body.username.toLowerCase(),
};

/** Outside the `wall`: the healthcheck and both descriptor paths, which load balancers poll. */
export const WALL_EXEMPT = new Set([
  'GET /health',
  `GET ${DESCRIPTOR_PATH}`,
  `GET ${FAMIC_CENTER_PATH}`,
]);
