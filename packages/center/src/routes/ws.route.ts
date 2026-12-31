import { Elysia, t } from 'elysia';

import { deviceTopic, trackSocket, untrackSocket } from '../services/delivery.service';
import { companionProblem, findSession } from '../services/session.service';
import { dropSocket, lastSeenFor, notePresence } from '../services/last-seen.service';
import { relayTyping, relayViewing } from '../services/live-hint.service';

const AUTH_TIMEOUT_MS = 10_000;
const pending = new WeakMap<object, ReturnType<typeof setTimeout>>();
const senderOf = new WeakMap<object, { userId: string; deviceId: string }>();

/**
 * A live "something arrived" channel, and the relay for typing hints (`{ type: "typing",
 * conversationId, userIds }`) and "has this chat open" hints (`{ type: "viewing", ..., on }`).
 * `{ type: "presence", state }` says whether this app is in front and shares. `{ type: "last-seen",
 * userIds }` is answered on the same socket, and `{ type: "ping" }` with `{ type: "pong" }`. The
 * token comes in the first message, never the URL, because the tunnel and proxies log URLs. A socket
 * that does not authenticate in time is closed.
 */
export const wsRoute = new Elysia().ws('/ws', {
  body: t.Object({
    type: t.String(),
    token: t.Optional(t.String()),
    conversationId: t.Optional(t.String({ maxLength: 100 })),
    userIds: t.Optional(t.Array(t.String({ format: 'uuid' }), { maxItems: 50 })),
    on: t.Optional(t.Boolean()),
    state: t.Optional(t.Union([t.Literal('active'), t.Literal('away'), t.Literal('hidden')])),
  }),
  open(ws) {
    pending.set(
      ws.raw,
      setTimeout(() => ws.close(4401, 'Sign in again'), AUTH_TIMEOUT_MS),
    );
  },
  async message(ws, message) {
    const sender = senderOf.get(ws.raw);
    // The app's liveness check: it drops a socket that stops answering. Only once signed in.
    if (message.type === 'ping' && sender) {
      ws.send({ type: 'pong' });
      return;
    }
    if (message.type === 'typing' && sender && message.conversationId) {
      await relayTyping(sender, message.conversationId, message.userIds ?? []);
      return;
    }
    if (message.type === 'viewing' && sender && message.conversationId) {
      await relayViewing(sender, message.conversationId, message.userIds ?? [], !!message.on);
      return;
    }
    if (message.type === 'presence' && sender && message.state) {
      notePresence(ws.raw, sender.userId, message.state);
      return;
    }
    if (message.type === 'last-seen' && sender) {
      const seen = await lastSeenFor(
        { socket: ws.raw, userId: sender.userId },
        message.userIds ?? [],
      );
      ws.send({ type: 'last-seen', seen });
      return;
    }
    if (message.type !== 'auth' || !pending.has(ws.raw)) return;

    const found = message.token ? await findSession(message.token) : null;
    const deviceId = found?.session.deviceId;
    if (!found || !deviceId || companionProblem(found)) {
      ws.close(4401, 'Sign in again');
      return;
    }

    clearTimeout(pending.get(ws.raw));
    pending.delete(ws.raw);
    ws.subscribe(deviceTopic(deviceId));
    senderOf.set(ws.raw, { userId: found.session.userId, deviceId });
    trackSocket(deviceId, ws);
    ws.send({ type: 'ready' });
  },
  close(ws) {
    clearTimeout(pending.get(ws.raw));
    pending.delete(ws.raw);
    const sender = senderOf.get(ws.raw);
    if (sender) untrackSocket(sender.deviceId, ws);
    dropSocket(ws.raw);
  },
});
