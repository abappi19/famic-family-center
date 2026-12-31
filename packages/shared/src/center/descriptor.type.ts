/** Where a center's realtime nudges come from. The app picks its adapter from `kind`. */
export type RealtimeEndpoint =
  | { kind: 'ws'; url: string }
  | { kind: 'supabase'; url: string; anonKey: string };

export type CenterCapability =
  | 'push:gateway'
  | 'attachments'
  | 'gifs'
  | 'linkPreviews'
  // The center runs a TURN server and `GET /calls/ice-servers` hands out logins for it.
  | 'calls:turn'
  // `GET /v1/directory` answers the three directory GETs in one.
  | 'directory'
  // `POST /envelopes/pull { ack }` acks and answers the next page; `POST /envelopes` takes `ack`.
  | 'envelopes:ack';

/** What `GET <api>/.well-known/famic-center` returns. `signature` is Ed25519 over `canonicalJson` of the rest. */
export type CenterDescriptor = {
  famic: 1;
  protocol: { min: number; max: number };
  /** `c_<base32 of sha256(publicKey)[0..16]>` */
  centerId: string;
  /** Ed25519 public key, base64url. */
  publicKey: string;
  /**
   * `region`: on a Supabase project, the region its database is in. Clients send it as the
   * `x-region` header so each function runs next to the database. Unset elsewhere.
   */
  endpoints: { api: string; realtime: RealtimeEndpoint; region?: string };
  name: string;
  icon: string | null;
  accent: string;
  slug: string | null;
  version: string;
  minClientVersion: string;
  families: 'single' | 'multi';
  signup: 'open' | 'invite';
  capabilities: CenterCapability[];
  limits: { maxUploadBytes: number };
  /**
   * The Google OAuth client IDs whose ID tokens sign in here. Absent (older centers, or none set)
   * means no Google sign-in; the app uses Google only when this lists its own client ID.
   */
  googleClientIds?: string[];
  issuedAt: string;
  /** Ed25519 signature, base64url. */
  signature: string;
};

/** JSON with object keys sorted at every level and no whitespace, so both sides sign the same bytes. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v ?? null)).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** The exact string a descriptor's signature covers: the descriptor without `signature`. */
export function descriptorSigningInput(
  descriptor: CenterDescriptor | Omit<CenterDescriptor, 'signature'>,
): string {
  const { signature: _signature, ...rest } = descriptor as CenterDescriptor;
  return canonicalJson(rest);
}
