import { drivers } from '../drivers';

export { createPush } from './push/create-push.service';
export { pushMessage, type PushBatch } from './push/push-message.util';
export { loadServiceAccount, type ServiceAccount } from './push/service-account.service';
export { noticeMessage, webPushMessage, type PushNotice } from './push/web-push.util';

/** The runtime's push driver (direct FCM on the default center). */
export const push = {
  get enabled() {
    return drivers().push.enabled;
  },
  notice: (...args: Parameters<ReturnType<typeof drivers>['push']['notice']>) =>
    drivers().push.notice(...args),
  notify: (...args: Parameters<ReturnType<typeof drivers>['push']['notify']>) =>
    drivers().push.notify(...args),
};
