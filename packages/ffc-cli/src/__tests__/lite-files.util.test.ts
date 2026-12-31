import { describe, expect, it } from 'vitest';

import {
  backupUnits,
  caddyfile,
  centerUnit,
  cloudflaredUnit,
  postgresConf,
  turnserverConf,
} from '../lite-files.util.ts';

const lines = (text: string) => text.split('\n');

describe('lite files', () => {
  it('points Caddy at the center on localhost', () => {
    expect(caddyfile('family.example.com')).toContain(
      'family.example.com {\n\treverse_proxy 127.0.0.1:8787\n}',
    );
  });

  it('keeps Postgres small and on localhost', () => {
    expect(lines(postgresConf)).toEqual(
      expect.arrayContaining([
        'shared_buffers = 16MB',
        'max_connections = 10',
        "listen_addresses = 'localhost'",
      ]),
    );
  });

  it('writes coturn with the secret, the NAT mapping and its own address allowed', () => {
    const conf = lines(
      turnserverConf({
        domain: 'f.example',
        secret: 's3',
        publicIp: '203.0.113.7',
        privateIp: '172.26.1.5',
      }),
    );
    expect(conf).toEqual(
      expect.arrayContaining([
        'realm=f.example',
        'use-auth-secret',
        'static-auth-secret=s3',
        'external-ip=203.0.113.7/172.26.1.5',
        'allowed-peer-ip=172.26.1.5',
        'denied-peer-ip=172.16.0.0-172.31.255.255',
        'min-port=49160',
        'max-port=49200',
      ]),
    );
    expect(
      turnserverConf({ domain: 'f', secret: 's', publicIp: '1.2.3.4', privateIp: '1.2.3.4' }),
    ).toContain('external-ip=1.2.3.4\n');
  });

  it('runs the center as the user from the current release, restarting it', () => {
    expect(lines(centerUnit('/home/ubuntu/famic-center/lite', 'ubuntu'))).toEqual(
      expect.arrayContaining([
        'User=ubuntu',
        'EnvironmentFile=/home/ubuntu/famic-center/lite/center.env',
        'ExecStart=/home/ubuntu/famic-center/lite/current/famic-center',
        'Restart=always',
      ]),
    );
  });

  it('dumps nightly and keeps 14 days, escaped for systemd', () => {
    const { service, timer } = backupUnits('/h/lite', 'ubuntu');
    expect(service).toContain(
      'pg_dump -Fc -f /h/lite/backups/famic-$$(date +%%Y%%m%%d-%%H%%M%%S).dump "$$DATABASE_URL"',
    );
    expect(service).toContain('-mtime +14 -delete');
    expect(timer).toContain('Persistent=true');
  });

  it('runs cloudflared as the user with its token file, pointing at the center on localhost', () => {
    expect(lines(cloudflaredUnit('/h/lite', 'ubuntu', '/usr/bin/cloudflared'))).toEqual(
      expect.arrayContaining([
        'User=ubuntu',
        'EnvironmentFile=/h/lite/cloudflared.env',
        'ExecStart=/usr/bin/cloudflared tunnel --no-autoupdate run --url http://127.0.0.1:8787',
      ]),
    );
  });
});
