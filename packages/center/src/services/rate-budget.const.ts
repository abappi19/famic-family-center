const MINUTE = 60_000;

/**
 * Whose count a budget is: the caller's address, user or device; `input` for a subject the handler
 * knows only after reading the body or in a service; `none` for one count across the center.
 */
type BudgetKey = 'ip' | 'user' | 'device' | 'input' | 'none';

/**
 * Every rate limit in one place. `shared` is counted in the kv driver (the same for every worker,
 * one upsert), for walls that must hold: sign-in, invites, linking, admin, password, phone and
 * backup key. The busy buckets stay in memory per worker. The bucket's key is `name:subject`.
 */
export const BUDGETS = {
  // auth
  'login-ip': { key: 'ip', limit: 20, windowMs: MINUTE, shared: true },
  'login-user': { key: 'input', limit: 10, windowMs: MINUTE, shared: true },
  signup: { key: 'ip', limit: 5, windowMs: MINUTE, shared: true },
  password: { key: 'user', limit: 5, windowMs: MINUTE, shared: true },
  phone: { key: 'user', limit: 5, windowMs: MINUTE, shared: true },
  'backup-key': { key: 'user', limit: 10, windowMs: MINUTE, shared: true },
  'delete-me': { key: 'user', limit: 5, windowMs: MINUTE, shared: false },
  // invites and linking
  'invite-preview': { key: 'ip', limit: 30, windowMs: MINUTE, shared: true },
  'invite-accept': { key: 'user', limit: 10, windowMs: MINUTE, shared: true },
  'invite-create': { key: 'user', limit: 20, windowMs: MINUTE, shared: false },
  'link-create': { key: 'ip', limit: 10, windowMs: MINUTE, shared: true },
  'link-poll': { key: 'ip', limit: 60, windowMs: MINUTE, shared: false },
  'link-events': { key: 'ip', limit: 30, windowMs: MINUTE, shared: false },
  'link-approve': { key: 'user', limit: 10, windowMs: MINUTE, shared: true },
  // admin
  'admin-setup-ip': { key: 'ip', limit: 10, windowMs: MINUTE, shared: true },
  'admin-session-ip': { key: 'ip', limit: 10, windowMs: MINUTE, shared: true },
  'admin-session': { key: 'none', limit: 30, windowMs: MINUTE, shared: true },
  // sends
  send: { key: 'device', limit: 120, windowMs: MINUTE, shared: false },
  ack: { key: 'device', limit: 120, windowMs: MINUTE, shared: false },
  attach: { key: 'device', limit: 30, windowMs: 10 * MINUTE, shared: false },
  'attach-ack': { key: 'device', limit: 120, windowMs: MINUTE, shared: false },
  'attach-get': { key: 'device', limit: 120, windowMs: MINUTE, shared: false },
  // presence
  presence: { key: 'device', limit: 30, windowMs: MINUTE, shared: false },
  'last-seen': { key: 'user', limit: 20, windowMs: MINUTE, shared: false },
  'realtime-token': { key: 'device', limit: 10, windowMs: MINUTE, shared: false },
  typing: { key: 'device', limit: 30, windowMs: MINUTE, shared: false },
  viewing: { key: 'device', limit: 30, windowMs: MINUTE, shared: false },
  // reads and one-offs
  gifs: { key: 'user', limit: 60, windowMs: MINUTE, shared: false },
  preview: { key: 'user', limit: 30, windowMs: MINUTE, shared: false },
  bundles: { key: 'user', limit: 60, windowMs: MINUTE, shared: false },
  export: { key: 'user', limit: 10, windowMs: 10 * MINUTE, shared: false },
  avatar: { key: 'user', limit: 10, windowMs: 10 * MINUTE, shared: false },
  'avatar-get': { key: 'user', limit: 300, windowMs: MINUTE, shared: false },
  // everything
  'user-all': { key: 'user', limit: 600, windowMs: MINUTE, shared: false },
} as const satisfies Record<
  string,
  { key: BudgetKey; limit: number; windowMs: number; shared: boolean }
>;

export type BudgetName = keyof typeof BUDGETS;

/** `METHOD route` (Elysia's pattern, no trailing slash) to the budgets it spends, in order. */
export const ROUTE_BUDGETS: Record<string, BudgetName[]> = {
  'POST /auth/login': ['login-ip'],
  'POST /auth/signup': ['signup'],
  'PUT /me/password': ['password'],
  'PUT /me/phone': ['phone'],
  'GET /me/backup-key': ['backup-key'],
  'PUT /me/backup-key': ['backup-key'],
  'DELETE /me': ['delete-me'],
  'GET /invites/:code': ['invite-preview'],
  'POST /invites/:code': ['invite-accept'],
  'POST /families/:id/invites': ['invite-create'],
  'POST /link-requests': ['link-create'],
  'GET /link-requests/:id': ['link-poll'],
  'GET /link-requests/:id/events': ['link-events'],
  'POST /link-requests/:id/approve': ['link-approve'],
  'POST /admin/api/v1/setup': ['admin-setup-ip'],
  'POST /admin/api/v1/claim': ['admin-setup-ip'],
  'POST /admin/api/v1/session': ['admin-session-ip', 'admin-session'],
  'POST /envelopes': ['send'],
  'POST /envelopes/ack': ['ack'],
  'POST /attachments': ['attach'],
  'POST /attachments/:id/ack': ['attach-ack'],
  'GET /attachments/:id': ['attach-get'],
  'POST /v1/presence': ['presence'],
  'GET /v1/last-seen': ['last-seen'],
  'POST /v1/realtime/token': ['realtime-token'],
  'GET /gifs/search': ['gifs'],
  'GET /gifs/trending': ['gifs'],
  'GET /link-preview': ['preview'],
  'GET /users/:id/bundles': ['bundles'],
  'GET /me/export': ['export'],
  'PUT /me/avatar': ['avatar'],
  'GET /users/:id/avatar/:hash': ['avatar-get'],
};
