import { t, uuid } from '../utils/schema.util';

/** Envelope ids this device has, so the center deletes them. */
const ackIds = t.Array(uuid(), { maxItems: 500 });

export const sendEnvelopesBody = t.Object({
  messages: t.Array(
    t.Object({
      deviceId: uuid(),
      ciphertext: t.String({ minLength: 1, maxLength: 65_536 }),
    }),
    { minItems: 1, maxItems: 100 },
  ),
  /** False for control and status batches: delivered, but no push. Missing means true. */
  notify: t.Optional(t.Boolean()),
  /**
   * What sort of message this is (`PUSH_HINTS`), for devices that want a content-free
   * notice. A plain string, so a hint this server does not know yet reads as a message
   * instead of failing the send.
   */
  hint: t.Optional(t.String({ maxLength: 32 })),
  /** Whether the batch is for the family chat, for the notice's title. */
  family: t.Optional(t.Boolean()),
  /** A silent wake push sent in every mode (sharing requests), so the phone can answer. */
  wake: t.Optional(t.Boolean()),
  /** Acknowledged with the send, saving a `POST /envelopes/ack` (capability `envelopes:ack`). */
  ack: t.Optional(ackIds),
});

export const ackEnvelopesBody = t.Object({ ids: ackIds });

/** `POST /envelopes/pull`: acknowledges `ack`, then answers the next page. */
export const pullEnvelopesBody = t.Object({ ack: t.Optional(ackIds) });
