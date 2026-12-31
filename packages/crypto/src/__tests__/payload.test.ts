import { describe, expect, it } from 'vitest';

import {
  directConversationId,
  encodePayload,
  InvalidPayloadError,
  parsePayload,
  type ChatPayload,
  asUnsupported,
  UNSUPPORTED_BODY,
} from '../index';

const base = { id: '01JH8Z3Q4R000ABCDEF', conversationId: 'family:f1', sentAt: 1 };

describe('chat payloads', () => {
  it('round-trips every kind', () => {
    const payloads: ChatPayload[] = [
      { ...base, kind: 'text', body: 'hi', replyTo: 'm0' },
      { ...base, kind: 'reaction', target: 'm0', emoji: '❤️' },
      { ...base, kind: 'reaction', target: 'm0', emoji: null },
      { ...base, kind: 'edit', target: 'm0', body: 'fixed' },
      { ...base, kind: 'delete', target: 'm0' },
      { ...base, kind: 'receipt', targets: ['m0'], state: 'read' },
    ];
    for (const payload of payloads) expect(parsePayload(encodePayload(payload))).toEqual(payload);
  });

  it('carries the sending device, and reads messages that have none', () => {
    const phone: ChatPayload = {
      ...base,
      kind: 'text',
      body: 'hi',
      device: { type: 'phone', name: 'Pixel 7' },
    };
    const web: ChatPayload = {
      ...base,
      kind: 'location',
      location: { lat: 1, lng: 2 },
      device: { type: 'web', name: 'Chrome on Windows' },
    };
    for (const payload of [phone, web])
      expect(parsePayload(encodePayload(payload))).toEqual(payload);
    expect(
      parsePayload(encodePayload({ ...base, kind: 'text', body: 'old' })).device,
    ).toBeUndefined();
  });

  it('refuses a malformed device', () => {
    const bad = [
      { type: 'tablet', name: 'iPad' },
      { type: 'phone', name: '' },
      { type: 'phone', name: 'x'.repeat(81) },
      { type: 'web' },
      'Pixel 7',
      null,
    ];
    for (const device of bad)
      expect(() =>
        parsePayload(JSON.stringify({ ...base, kind: 'text', body: 'hi', device })),
      ).toThrow(InvalidPayloadError);
  });

  it('refuses a system line, an unknown kind and malformed fields', () => {
    const bad = [
      { kind: 'identity-changed', userId: 'u', deviceId: 'd' },
      { ...base, kind: 'teleport' },
      { ...base, kind: 'text', body: '' },
      { ...base, kind: 'receipt', targets: [1], state: 'read' },
      { ...base, kind: 'receipt', targets: ['m0'], state: 'seen' },
      { kind: 'text', body: 'no id' },
      // A receiver names files after the id, so anything path-like is refused.
      { ...base, id: '../SQLite', kind: 'text', body: 'hi' },
      { ...base, id: '01JH8Z3Q4R000ABCDE/', kind: 'text', body: 'hi' },
      { ...base, id: '01jh8z3q4r000abcdef', kind: 'text', body: 'hi' },
      { ...base, id: 'm1', kind: 'text', body: 'hi' },
    ];
    for (const payload of bad)
      expect(() => parsePayload(JSON.stringify(payload))).toThrow(InvalidPayloadError);
    expect(() => parsePayload('not json')).toThrow(InvalidPayloadError);
  });

  it('round-trips a card for a todo or an expense and refuses a malformed one', () => {
    const ref: ChatPayload = {
      ...base,
      kind: 'ref',
      ref: { type: 'todo', id: '0f8b6a52-3c1e-4d2a-9b7e-5a1c2d3e4f60' },
      body: 'Task: Meat',
    };
    expect(parsePayload(encodePayload(ref))).toEqual(ref);
    const bad = [
      { ...ref, ref: { type: 'list', id: '0f8b6a52-3c1e-4d2a-9b7e-5a1c2d3e4f60' } },
      { ...ref, ref: { type: 'todo', id: 'not-a-uuid' } },
      { ...ref, body: 'x'.repeat(201) },
      { ...ref, ref: null },
    ];
    for (const payload of bad)
      expect(() => parsePayload(JSON.stringify(payload))).toThrow(InvalidPayloadError);
  });

  it('round-trips a status change and refuses a malformed one', () => {
    const status: ChatPayload = {
      ...base,
      kind: 'status',
      event: 'chat-theme',
      params: { theme: 'ocean' },
    };
    expect(parsePayload(encodePayload(status))).toEqual(status);
    const bad = [
      { ...base, kind: 'status', event: 'Chat Theme', params: {} },
      { ...base, kind: 'status', event: 'chat-theme' },
      { ...base, kind: 'status', event: 'chat-theme', params: { theme: 1 } },
      { ...base, kind: 'status', event: 'chat-theme', params: { 'a b': 'x' } },
      { ...base, kind: 'status', event: 'chat-theme', params: ['x'] },
    ];
    for (const payload of bad)
      expect(() => parsePayload(JSON.stringify(payload))).toThrow(InvalidPayloadError);
  });

  it('gives both people the same direct conversation id', () => {
    expect(directConversationId('b', 'a')).toBe(directConversationId('a', 'b'));
  });
});

describe('rich payloads', () => {
  const pixel = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

  it('round-trips a link preview and both location kinds', () => {
    const payloads: ChatPayload[] = [
      {
        ...base,
        kind: 'text',
        body: 'see https://example.com',
        preview: {
          url: 'https://example.com',
          title: 'Example',
          siteName: 'Example',
          thumb: pixel,
        },
      },
      {
        ...base,
        kind: 'location',
        location: { lat: 52.5, lng: 13.4, accuracy: 12, label: 'Home' },
      },
      { ...base, kind: 'location', location: { lat: -33.9, lng: 151.2, until: 99 } },
      { ...base, kind: 'location-update', target: 'm0', lat: 1, lng: 2, accuracy: 5 },
      { ...base, kind: 'location-update', target: 'm0', lat: 1, lng: 2, stop: true },
    ];
    for (const payload of payloads) expect(parsePayload(encodePayload(payload))).toEqual(payload);
  });

  it('refuses malformed previews and places', () => {
    const bad = [
      { ...base, kind: 'text', body: 'x', preview: { url: 'javascript:alert(1)' } },
      {
        ...base,
        kind: 'text',
        body: 'x',
        preview: { url: 'https://a.b', thumb: 'https://evil/x.png' },
      },
      { ...base, kind: 'text', body: 'x', preview: { url: 'https://a.b', title: 5 } },
      { ...base, kind: 'location', location: { lat: 91, lng: 0 } },
      { ...base, kind: 'location', location: { lat: 0, lng: -181 } },
      { ...base, kind: 'location', location: { lat: '1', lng: 0 } },
      { ...base, kind: 'location', location: { lat: 0, lng: 0, accuracy: -1 } },
      { ...base, kind: 'location-update', lat: 0, lng: 0 },
      { ...base, kind: 'location-update', target: 'm0', lat: 0, lng: 0, stop: 'yes' },
    ];
    for (const payload of bad)
      expect(() => parsePayload(JSON.stringify(payload))).toThrow(InvalidPayloadError);
  });
});

describe('a kind from a newer version', () => {
  it('becomes a line saying so, unless it points at another message', () => {
    expect(asUnsupported({ ...base, kind: 'sticker', pack: 'q' })).toEqual({
      ...base,
      kind: 'text',
      body: UNSUPPORTED_BODY,
    });
    expect(asUnsupported({ ...base, kind: 'pin', target: 'm0' })).toBeNull();
    expect(asUnsupported({ ...base, kind: 'seen', targets: ['m0'] })).toBeNull();
    expect(asUnsupported({ kind: 'sticker' })).toBeNull();
  });
});
const video = {
  id: '11111111-1111-1111-1111-111111111111',
  key: 'k',
  sha256: 'h',
  size: 10,
  mime: 'video/mp4',
  name: 'clip.mp4',
  media: 'video' as const,
  width: 640,
  height: 360,
  durationMs: 4000,
};

describe('poll, vote and contact payloads', () => {
  const poll: ChatPayload & { kind: 'poll' } = {
    ...base,
    kind: 'poll',
    question: 'Pizza or tacos?',
    options: [
      { id: 'a', text: 'Pizza' },
      { id: 'b', text: 'Tacos' },
    ],
    multi: false,
  };

  it('round-trips', () => {
    const payloads: ChatPayload[] = [
      poll,
      { ...base, kind: 'poll-vote', target: 'm0', options: ['a'] },
      { ...base, kind: 'poll-vote', target: 'm0', options: [] },
      { ...base, kind: 'poll-close', target: 'm0' },
      { ...base, kind: 'poll-close', target: 'm0', votes: { u1: { at: 1, options: ['a'] } } },
      { ...base, kind: 'contact', name: 'Nana', phones: ['+1 555 0100'], emails: [] },
      { ...base, kind: 'attachment', attachment: video },
    ];
    for (const payload of payloads) expect(parsePayload(encodePayload(payload))).toEqual(payload);
  });

  it('refuses malformed ones', () => {
    const tooMany = Array.from({ length: 11 }, (_, i) => ({ id: `o${i}`, text: 'x' }));
    const bad: unknown[] = [
      { ...poll, question: '' },
      { ...poll, multi: 'yes' },
      { ...poll, options: [poll.options[0]] },
      { ...poll, options: tooMany },
      { ...poll, options: [poll.options[0], { id: 'a', text: 'dup' }] },
      { ...base, kind: 'poll-vote', target: 'm0', options: 'a' },
      { ...base, kind: 'poll-vote', options: ['a'] },
      { ...base, kind: 'poll-close' },
      { ...base, kind: 'poll-close', target: 'm0', votes: { u1: { at: 'now', options: [] } } },
      { ...base, kind: 'poll-close', target: 'm0', votes: { u1: { at: 1, options: 'a' } } },
      { ...base, kind: 'contact', name: 'Nana', phones: [], emails: [] },
      { ...base, kind: 'contact', name: '', phones: ['1'], emails: [] },
      { ...base, kind: 'contact', name: 'Nana', phones: 'no', emails: [] },
    ];
    for (const payload of bad)
      expect(() => parsePayload(JSON.stringify(payload))).toThrow(InvalidPayloadError);
  });
});
