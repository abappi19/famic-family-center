import { drivers } from '../drivers';

export type { PushBatch, PushNotice } from './push/push-message.util';

/** The runtime's push driver: wakes through each device's push gateway. */
export const push = {
  notice: (...args: Parameters<ReturnType<typeof drivers>['push']['notice']>) =>
    drivers().push.notice(...args),
  notify: (...args: Parameters<ReturnType<typeof drivers>['push']['notify']>) =>
    drivers().push.notify(...args),
};
