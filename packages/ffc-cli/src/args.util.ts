import { parseArgs } from 'node:util';

import { readServiceAccount } from './state.util.ts';

export const USAGE = `usage: ffc                (asks where the center runs, then sets it up or updates it)
       ffc deploy [--project-ref <ref> | --server [--domain <host>] [--reach caddy|tunnel|funnel] | --local [--api-url <url>]] --name <family name>
  [--uploads on|off] [--upload-cap <MB>] [--drizzle <dir>]
  [--fcm-service-account <path>] [--dry-run] [--yes]
       ffc local-keys
       ffc --dry-run      (the questions and checks, printing what it would change)`;

export type Options = {
  command: 'deploy' | 'local-keys';
  local: boolean;
  /** Self-hosted Supabase in Docker on this machine, behind Caddy at `domain`. */
  server: boolean;
  domain?: string;
  /**
   * How phones reach a --server center: Caddy with a certificate (needs a public IP), or a
   * Cloudflare Tunnel or Tailscale Funnel that the wizard set up for `domain`.
   */
  reach: Reach;
  /** With --local: the address phones reach the stack at (join links and QR codes carry it). */
  apiUrl?: string;
  ref?: string;
  name: string;
  uploads: 'on' | 'off';
  cap: number;
  drizzle?: string;
  /** The Firebase service account JSON file, stored as the FCM_SERVICE_ACCOUNT secret. */
  fcm?: string;
  dry: boolean;
  yes: boolean;
};

export type Reach = 'caddy' | 'tunnel' | 'funnel';

/** A host name with an optional port (the port is for trying it out locally). */
export const DOMAIN =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{2,5})?$/;

/** The family's name, which the center takes as its own. Throws a message for the user. */
export function checkName(raw: string): string {
  const name = raw.trim();
  if (!name || name.length > 80) throw new Error('The family name is 1 to 80 characters.');
  if (name.toLowerCase() === 'famic')
    throw new Error('Pick a name other than Famic. Famic is the app, not your family.');
  return name;
}

/** The command line, checked. Throws a message for the user on anything wrong. */
export function parseOptions(args: string[]): Options {
  const { positionals, values: o } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      'project-ref': { type: 'string' },
      local: { type: 'boolean' },
      server: { type: 'boolean' },
      domain: { type: 'string' },
      reach: { type: 'string', default: 'caddy' },
      'api-url': { type: 'string' },
      name: { type: 'string' },
      uploads: { type: 'string', default: 'on' },
      'upload-cap': { type: 'string', default: '25' },
      drizzle: { type: 'string' },
      'fcm-service-account': { type: 'string' },
      'dry-run': { type: 'boolean' },
      yes: { type: 'boolean' },
    },
  });
  const command = positionals[0];
  if (command !== 'deploy' && command !== 'local-keys') throw new Error('Unknown command.');
  if (command === 'deploy' && [o.local, o.server, o['project-ref']].filter(Boolean).length !== 1)
    throw new Error('Pass exactly one of --project-ref, --server or --local.');
  if (o.domain && (!o.server || !DOMAIN.test(o.domain)))
    throw new Error('--domain goes with --server and is a host name, like family.example.com.');
  if (!['caddy', 'tunnel', 'funnel'].includes(o.reach) || (o.reach !== 'caddy' && !o.domain))
    throw new Error('--reach is caddy, tunnel or funnel; tunnel and funnel need --domain.');
  if (o['api-url'] && (!o.local || !/^https?:\/\/[^/]+$/.test(o['api-url'])))
    throw new Error('--api-url goes with --local and looks like https://host[:port], no path.');
  if (o.uploads !== 'on' && o.uploads !== 'off') throw new Error('--uploads takes on or off.');
  if (o['project-ref'] && !/^[a-z]{20}$/.test(o['project-ref']))
    throw new Error('That is not a project ref.');
  // Checked now, so a bad file stops the run before anything is deployed.
  if (o['fcm-service-account']) readServiceAccount(o['fcm-service-account']);
  // Left empty when missing: `ffc deploy` asks for it (or stops, when it can't ask).
  const name = o.name === undefined ? '' : checkName(o.name);
  const cap = Number(o['upload-cap']);
  if (!Number.isInteger(cap) || cap < 1 || cap > 49)
    throw new Error('--upload-cap is 1 to 49 (MB).');
  return {
    command,
    local: !!o.local,
    server: !!o.server,
    domain: o.domain,
    reach: o.reach as Reach,
    apiUrl: o['api-url'],
    ref: o['project-ref'],
    name,
    uploads: o.uploads,
    cap,
    drizzle: o.drizzle,
    fcm: o['fcm-service-account'],
    dry: !!o['dry-run'],
    yes: !!o.yes,
  };
}
