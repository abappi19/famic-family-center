import type { AdminAuditEntry, AdminMeta, CenterSettings } from '../admin-api.type';
import type { CenterDescriptor } from '../descriptor.type';

import type { CenterAdminApi } from './admin-client.util';

/** In-memory stand-ins for famic-api and one center, for working on the panel without one (`VITE_ADMIN_MOCKS=1`). Nothing persists past a reload. */
const MOCK_TOKEN = 'mock-token';
const wait = () => new Promise((resolve) => setTimeout(resolve, 200));
const now = () => Date.now();

let settings: CenterSettings = {
  name: 'Mock family center',
  slug: null,
  icon: null,
  accent: '#5b7db1',
  description: '',
  signup: 'invite',
  createFamily: 'operator',
  families: 'single',
  maxMembers: 12,
  attachments: true,
  maxUploadBytes: 25 * 1024 * 1024,
  retentionDays: 0,
  pushGateway: false,
  allowedOrigins: ['https://famic.axonpack.dev'],
  gifs: false,
  linkPreviews: true,
};

/** Starts unclaimed, like a freshly deployed center, so the claim screen can be worked on. */
let claimed = false;

const audit: AdminAuditEntry[] = [{ id: 'a1', at: now() - 60_000, action: 'claim', detail: null }];

export const mockCenterAdmin: CenterAdminApi = {
  descriptor: async () => {
    await wait();
    return { famic: 1, centerId: 'c_mock', name: settings.name } as CenterDescriptor;
  },
  setup: async () => wait(),
  claim: async () => (
    await wait(),
    (claimed = true),
    { operatorToken: MOCK_TOKEN, expiresAt: now() + 12 * 3_600_000 }
  ),
  meta: async (): Promise<AdminMeta> => {
    await wait();
    return {
      centerId: 'c_mock',
      name: settings.name,
      version: '0.1.0',
      protocol: { min: 1, max: 1 },
      capabilities: ['attachments', 'push:gateway'],
      claimed,
    };
  },
  session: async () => (
    await wait(),
    { operatorToken: MOCK_TOKEN, expiresAt: now() + 12 * 3_600_000 }
  ),
  settings: async () => (await wait(), settings),
  patchSettings: async (_c, patch) => {
    await wait();
    settings = { ...settings, ...patch };
    audit.unshift({
      id: `a${audit.length + 1}`,
      at: now(),
      action: 'settings',
      detail: Object.keys(patch).join(', '),
    });
    return settings;
  },
  health: async () => (
    await wait(),
    {
      database: true,
      migrated: true,
      realtime: true,
      storage: true,
      pushGateway: settings.pushGateway,
      registryMatches: true,
      clockSkewMs: 40,
      cronLastRunAt: now() - 30_000,
      warnings: [],
    }
  ),
  usage: async () => (
    await wait(),
    {
      databaseBytes: 48 * 1024 * 1024,
      databaseLimitBytes: 500 * 1024 * 1024,
      storageBytes: 210 * 1024 * 1024,
      storageLimitBytes: 1024 * 1024 * 1024,
      egressEstimateBytes: 900 * 1024 * 1024,
      pushesToday: 12,
      pushesThisMonth: 240,
      members: 4,
      devices: 7,
    }
  ),
  audit: async () => (await wait(), { entries: audit }),
  registerGateway: async () => {
    await wait();
    settings = { ...settings, pushGateway: true };
    return { registered: true };
  },
  createFamily: async () => (
    await wait(),
    {
      familyId: 'f_mock',
      invite: {
        code: 'MOCK-CODE',
        link: 'https://famic.axonpack.dev/join/MOCK-CODE',
        expiresAt: null,
      },
    }
  ),
};
