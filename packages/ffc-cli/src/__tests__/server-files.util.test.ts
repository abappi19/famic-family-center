import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { parseOptions } from '../args.util.ts';
import { newRealtimeJwk } from '../keys.util.ts';
import {
  composeOverride,
  hs256Jwt,
  realtimeJwks,
  setEnvLines,
  stackSecrets,
} from '../server-files.util.ts';

describe('server files', () => {
  it('replaces env lines in place and appends new ones, values with = and $ kept as is', () => {
    const text = '# a comment\nJWT_SECRET=old\nSITE_URL=http://localhost:3000\n';
    expect(setEnvLines(text, { JWT_SECRET: 'a=b$1', NEW_ONE: '{"k":1}' })).toBe(
      '# a comment\nJWT_SECRET=a=b$1\nSITE_URL=http://localhost:3000\nNEW_ONE={"k":1}\n',
    );
  });

  it('signs the anon and service keys with the JWT secret', () => {
    const s = stackSecrets(1000);
    for (const [key, role] of [
      [s.ANON_KEY, 'anon'],
      [s.SERVICE_ROLE_KEY, 'service_role'],
    ] as const) {
      const [h, p, sig] = (key as string).split('.');
      expect(
        createHmac('sha256', s.JWT_SECRET as string)
          .update(`${h}.${p}`)
          .digest('base64url'),
      ).toBe(sig);
      expect(JSON.parse(Buffer.from(p as string, 'base64url').toString())).toMatchObject({
        role,
        iat: 1000,
      });
    }
    expect(s.REALTIME_DB_ENC_KEY).toHaveLength(16);
    expect(s.VAULT_ENC_KEY).toHaveLength(32);
    expect(hs256Jwt({ a: 1 }, 'x').split('.')).toHaveLength(3);
  });

  it('gives realtime the public half of the center key and the HS256 secret, never the private key', () => {
    const jwk = newRealtimeJwk();
    const { keys } = JSON.parse(realtimeJwks(jwk, 'secret'));
    const { x, y, kid, d } = JSON.parse(jwk);
    expect(keys[0]).toMatchObject({ kty: 'EC', crv: 'P-256', x, y, kid, alg: 'ES256' });
    expect(JSON.stringify(keys)).not.toContain(d);
    expect(keys[1]).toMatchObject({ kty: 'oct', k: Buffer.from('secret').toString('base64url') });
  });

  it('opens 80 and 443 for a domain, and only the given port when there is one', () => {
    expect(composeOverride('1.2.3.4.sslip.io')).toContain(
      'ports: ["80:80", "443:443", "443:443/udp"]',
    );
    expect(composeOverride('localhost:18443')).toContain('ports: ["18443:18443"]');
    expect(composeOverride('a.b')).toContain('--from a.b --to api-gw:8000');
  });

  it('runs coturn beside Caddy on a real address, fenced off the private networks', () => {
    const turn = composeOverride('1.2.3.4.sslip.io');
    expect(turn).toContain('image: coturn/coturn');
    expect(turn).toContain('--static-auth-secret=$$FAMIC_TURN_SECRET');
    expect(turn).toContain('--realm=1.2.3.4.sslip.io');
    expect(turn).toContain('--min-port=49160');
    expect(turn).toContain('--external-ip=$$(detect-external-ip)/$$(hostname -I');
    expect(turn).toContain('--denied-peer-ip=172.16.0.0-172.31.255.255');
    expect(turn).toContain('--denied-peer-ip=10.0.0.0-10.255.255.255');
    expect(composeOverride('localhost:18443')).not.toContain('coturn');
    expect(composeOverride('family.example.com', 'tunnel')).not.toContain('coturn');
  });

  it('keeps the pooler and Data API off, and Studio off on a small server', () => {
    const big = composeOverride('a.b');
    expect(big).toContain('  supavisor:\n    profiles: [off]');
    expect(big).toContain('  rest:\n    profiles: [off]');
    expect(big).toContain('  imgproxy:\n    profiles: [off]');
    expect(big).toContain('ENABLE_IMAGE_TRANSFORMATION: "false"');
    expect(big).not.toContain('studio');
    const small = composeOverride('a.b', 'caddy', true);
    expect(small).toContain('  studio:\n    profiles: [off]');
    expect(small).toContain('  meta:\n    profiles: [off]');
  });

  it('puts a tunnel or Funnel in front instead of Caddy', () => {
    const tunnel = composeOverride('family.example.com', 'tunnel');
    expect(tunnel).toContain('run --url http://api-gw:8000');
    expect(tunnel).toContain('TUNNEL_TOKEN: ${FAMIC_TUNNEL_TOKEN}');
    expect(tunnel).not.toContain('caddy');
    const funnel = composeOverride('m.example.ts.net', 'funnel');
    expect(funnel).toContain('ports: ["127.0.0.1:8000:8000"]');
    expect(funnel).not.toContain('caddy');
  });

  it('takes --server with an optional --domain', () => {
    expect(
      parseOptions(['deploy', '--server', '--domain', 'fam.example.com', '--name', 'R']),
    ).toMatchObject({
      server: true,
      domain: 'fam.example.com',
    });
    expect(() => parseOptions(['deploy', '--server', '--local'])).toThrow(/exactly one/);
    expect(() => parseOptions(['deploy', '--server', '--domain', 'https://x.com'])).toThrow(
      /--domain/,
    );
    expect(() => parseOptions(['deploy', '--local', '--domain', 'x.com'])).toThrow(/--domain/);
  });
});
