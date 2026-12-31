import { descriptorSigningInput, type CenterSettings, type CenterDescriptor } from '@famic/shared';

import { env } from '../config/env.service';
import { CENTER_VERSION, PROTOCOL } from '../consts/center.const';
import { drivers } from '../drivers';
import { capabilitiesOf } from './center-capabilities.service';
import { loadSettings } from './center-settings.service';
import { googleClientIds } from './google-token.service';

export type CenterEndpoints = CenterDescriptor['endpoints'];

/** The last one signed. The settings object is replaced on each reload, so it marks a new load. */
let signed: {
  settings: CenterSettings;
  endpoints: CenterEndpoints;
  centerId: string;
  descriptor: CenterDescriptor;
} | null = null;

/**
 * The signed descriptor (PLAN 7.1), or null for a center without a key. Signed once per settings
 * load, not once per request.
 */
export async function centerDescriptor(
  endpoints: CenterEndpoints,
  now = Date.now(),
): Promise<CenterDescriptor | null> {
  const key = drivers().keys.center();
  if (!key) return null;
  const settings = await loadSettings();
  const googleIds = googleClientIds();
  if (
    signed?.settings === settings &&
    signed.endpoints === endpoints &&
    signed.centerId === key.centerId
  )
    return signed.descriptor;
  const unsigned: Omit<CenterDescriptor, 'signature'> = {
    famic: 1,
    protocol: { ...PROTOCOL },
    centerId: key.centerId,
    publicKey: key.publicKey,
    endpoints,
    name: settings.name,
    icon: settings.icon,
    accent: settings.accent,
    slug: settings.slug,
    version: CENTER_VERSION,
    minClientVersion: env.minClientVersion ?? '0.0.0',
    families: settings.families,
    signup: settings.signup,
    capabilities: capabilitiesOf(settings),
    limits: { maxUploadBytes: settings.maxUploadBytes },
    googleClientIds: googleIds.length ? googleIds : undefined,
    issuedAt: new Date(now).toISOString(),
  };
  const descriptor = { ...unsigned, signature: key.sign(descriptorSigningInput(unsigned)) };
  signed = { settings, endpoints, centerId: key.centerId, descriptor };
  return descriptor;
}
