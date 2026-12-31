import type { PublishDriver } from '../drivers.type';

/** No listener (tests, or a runtime that sets its own later): nothing is published. */
export const noPublish: PublishDriver = { publish: () => {} };
