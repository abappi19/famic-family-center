/**
 * Every environment variable the center reads, in one place. Read when asked, not at import, so a
 * test can change one and the next request sees it. `process.env` exists under Bun, Node and Deno's
 * Node compatibility alike.
 */
const read = (name: string) => process.env[name] || undefined;

export const env = {
  /** Localhost origins and other conveniences are allowed only outside production. */
  get production() {
    return read('NODE_ENV') === 'production';
  },
  get port() {
    return Number(read('PORT') ?? 3000);
  },
  /** Supabase injects `SUPABASE_DB_URL`; everywhere else it is `DATABASE_URL`. */
  get databaseUrl() {
    return read('DATABASE_URL') ?? read('SUPABASE_DB_URL');
  },
  /** postgres.js pool size; unset keeps its default (10). The lite center sets 3. */
  get databasePool() {
    const pool = Number(read('DATABASE_POOL'));
    return pool > 0 ? pool : undefined;
  },
  /** Running as a Supabase Edge Function, which always has `SUPABASE_URL`. */
  get edgeFunction() {
    return !!read('SUPABASE_URL');
  },
  get databaseSsl() {
    return read('DATABASE_SSL') === 'true';
  },
  /** Below this, clients get 426. */
  get minClientVersion() {
    return read('MIN_CLIENT_VERSION');
  },
  /** The commit the image was built from. */
  get gitSha() {
    return read('GIT_SHA');
  },
  get attachmentsDir() {
    return read('ATTACHMENTS_DIR');
  },
  /** `cloudflare` trusts `cf-connecting-ip`. */
  get trustProxy() {
    return read('TRUST_PROXY');
  },
  get giphyKey() {
    return read('GIPHY_API_KEY');
  },
  get tenorKey() {
    return read('TENOR_API_KEY');
  },
  /** Comma-separated Google OAuth client IDs whose ID tokens sign in, replacing famic's own. */
  get googleClientIds() {
    return read('GOOGLE_CLIENT_IDS')
      ?.split(',')
      .map((id) => id.trim())
      .filter(Boolean);
  },
  /** The center's Ed25519 private key: the 32-byte seed, base64url. */
  get centerKey() {
    return read('FAMIC_CENTER_KEY');
  },
  /** The ES256 private JWK (JSON) that signs realtime tokens. */
  get realtimeJwk() {
    return read('FAMIC_REALTIME_JWK');
  },
  /** The address clients use for this API (the default center's descriptor). */
  get publicUrl() {
    return read('FAMIC_PUBLIC_URL') ?? 'https://famic-api.axonpack.dev';
  },
  /** coturn's `static-auth-secret`; set only where the center runs coturn (a server with Caddy). */
  get turnSecret() {
    return read('FAMIC_TURN_SECRET');
  },
  /** The host a TURN server runs on, when it isn't the center's own (default: the public URL's host). */
  get turnHost() {
    return read('FAMIC_TURN_HOST');
  },
  /** `off` turns attachments off whatever the owner set; the lite install writes it. */
  get uploadsOff() {
    return read('FAMIC_UPLOADS') === 'off';
  },
  /** An upload ceiling in MB over the owner's setting; the lite install writes it. */
  get uploadCapMb() {
    const mb = Number(read('FAMIC_UPLOAD_CAP'));
    return mb > 0 ? mb : undefined;
  },
  /** What a scheduler sends to `POST /internal/retention` as its bearer token. */
  get cronSecret() {
    return read('FAMIC_CRON_SECRET');
  },
  /** famic-api's push gateway, for centers that push through it. */
  get gatewayUrl() {
    return read('FAMIC_GATEWAY_URL') ?? 'https://famic-api.axonpack.dev';
  },
  /** The one-time token the deploy CLI generated for `POST /admin/api/v1/setup` and `claim`. */
  get setupToken() {
    return read('FAMIC_SETUP_TOKEN');
  },
  /** Browser origins allowed to call the admin API: famic's site, plus the Expo web dev server. */
  get adminOrigins() {
    const list =
      read('FAMIC_ADMIN_ORIGINS') ??
      'https://famic.axonpack.dev,http://localhost:8081,http://127.0.0.1:8081';
    return list.split(',').map((origin) => origin.trim());
  },
};
