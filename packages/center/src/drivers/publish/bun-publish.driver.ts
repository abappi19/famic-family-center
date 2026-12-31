import type { PublishDriver } from '../drivers.type';

type Server = { publish(topic: string, message: string): unknown } | null | undefined;

/** Bun's own pub/sub, to the `/ws` sockets subscribed to a topic. */
export const bunPublish = (server: () => Server): PublishDriver => ({
  publish: (topic, message) => void server()?.publish(topic, JSON.stringify(message)),
});
