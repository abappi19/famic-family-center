import { createApp } from '../app';

/** The core app on the default drivers, as the Bun entry serves it minus famic's own routes. */
export const app = createApp({
  endpoints: {
    api: 'https://famic.test',
    realtime: { kind: 'ws', url: 'wss://famic.test/ws' },
  },
  drivers: {},
  streams: true,
});
