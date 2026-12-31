import { createPush } from '../../services/push/create-push.service';
import { loadServiceAccount } from '../../services/push/service-account.service';
import type { PushDriver } from '../drivers.type';

/** Direct FCM with famic's Firebase service account (the default center), or off without one. */
export function fcmPush(raw?: string): PushDriver {
  const account =
    raw === undefined
      ? loadServiceAccount()
      : loadServiceAccount({ FIREBASE_SERVICE_ACCOUNT: raw });
  if (!account) console.log('Push is off: no Firebase service account configured.');
  return createPush(account);
}

/** No push at all: realtime while the app is open, the background sync otherwise. */
export const noPush = (): PushDriver => createPush(null);
