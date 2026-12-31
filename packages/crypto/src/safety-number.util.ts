import { sha512 } from '@noble/hashes/sha2.js';
import { concatBytes } from '@noble/hashes/utils.js';

import { fromBase64, utf8 } from './encoding.util';

export type DeviceKeys = { signingKey: string; identityKey: string };

/**
 * 30 digits for one person's devices, both keys of each, iterated so a collision costs real work.
 * Both keys count: a swapped identity key alone must change the number too.
 */
function fingerprint(userId: string, devices: DeviceKeys[]): string {
  const keys = devices
    .map((device) => `${device.signingKey}.${device.identityKey}`)
    .sort()
    .flatMap((pair) => pair.split('.').map(fromBase64));
  let hash = sha512(concatBytes(utf8(userId), ...keys));
  for (let i = 0; i < 5200; i += 1) hash = sha512(concatBytes(hash, ...keys));

  let digits = '';
  for (let i = 0; i < 30; i += 5) {
    const chunk =
      (hash[i]! * 2 ** 32 +
        hash[i + 1]! * 2 ** 24 +
        hash[i + 2]! * 2 ** 16 +
        hash[i + 3]! * 2 ** 8 +
        hash[i + 4]!) %
      100000;
    digits += chunk.toString().padStart(5, '0');
  }
  return digits;
}

/**
 * 60 digits both people see identically, because the two halves are sorted. It changes when either
 * side adds, removes or resets a device, which is exactly when it should be compared again.
 */
export function safetyNumber(
  me: { userId: string; devices: DeviceKeys[] },
  them: { userId: string; devices: DeviceKeys[] },
): string {
  const halves = [
    fingerprint(me.userId, me.devices),
    fingerprint(them.userId, them.devices),
  ].sort();
  return halves.join('').replace(/(\d{5})(?=\d)/g, '$1 ');
}
