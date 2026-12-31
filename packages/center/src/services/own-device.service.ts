import { status } from '../utils/http-error.util';

/** Keys and tokens are only ever written by the device they belong to, never by a sibling. */
export function requireOwnDevice(paramId: string, deviceId: string | null) {
  if (paramId !== deviceId) throw status(403, { error: 'Only that device can change its keys' });
  return paramId;
}

/** For routes that only make sense from a registered device: sending, receiving, prekeys. */
export function requireDevice(deviceId: string | null): string {
  if (!deviceId) throw status(409, { error: 'Register this device first' });
  return deviceId;
}
