import { describe, expect, it } from 'vitest';

import { hiddenNotificationText, pushHintOf } from '../push-hint.util';

const base = { id: 'm1', conversationId: 'direct:a:b', sentAt: 1 };
const hintOf = (payload: object) => pushHintOf(payload)?.hint;
const file = { id: 'f', key: 'k', sha256: 's', size: 1, mime: 'x', name: 'n' };

describe('pushHintOf', () => {
  it('maps each chat kind to its coarse hint', () => {
    expect(hintOf({ ...base, kind: 'text', body: 'secret' })).toBe('message');
    expect(hintOf({ ...base, kind: 'attachment', attachment: { ...file, media: 'image' } })).toBe(
      'photo',
    );
    expect(hintOf({ ...base, kind: 'attachment', attachment: { ...file, media: 'voice' } })).toBe(
      'voice',
    );
    expect(hintOf({ ...base, kind: 'location', location: { lat: 1, lng: 2 } })).toBe('location');
    expect(hintOf({ ...base, kind: 'location', location: { lat: 1, lng: 2, until: 9 } })).toBe(
      'live-location',
    );
    expect(hintOf({ ...base, kind: 'reaction', target: 'x', emoji: '👍' })).toBe('reaction');
    expect(hintOf({ ...base, kind: 'edit', target: 'x', body: 'y' })).toBe('edit');
    expect(hintOf({ ...base, kind: 'receipt', targets: [], state: 'read' })).toBe('receipt');
  });

  it('gives nothing for non-chat payloads, sharing requests, vote updates and taken-back reactions', () => {
    expect(pushHintOf({ kind: 'new-device', id: 'x', sentAt: 1 })).toBeUndefined();
    // A sharing request wakes the phone through a silent data push, never a visible hint.
    expect(
      pushHintOf({ ...base, kind: 'insight-request', categories: ['presence'] }),
    ).toBeUndefined();
    expect(pushHintOf({ ...base, kind: 'reaction', target: 'x', emoji: null })).toBeUndefined();
    expect(pushHintOf({ ...base, kind: 'poll-vote', target: 'x', options: [] })).toBeUndefined();
  });

  it('flags the family chat and carries nothing else', () => {
    const result = pushHintOf({ ...base, conversationId: 'family:f1', kind: 'text', body: 'hi' });
    expect(result).toEqual({ hint: 'message', family: true });
  });
});

describe('hiddenNotificationText', () => {
  it('names the sender and the kind, never content', () => {
    expect(hiddenNotificationText('Alice', 'message', false)).toEqual({
      title: 'Alice',
      body: 'Alice sent you a message',
    });
    expect(hiddenNotificationText('Alice', 'message', true)?.body).toBe('Alice sent a message');
    expect(hiddenNotificationText('Alice', 'location', true)).toEqual({
      title: 'Alice (Family)',
      body: 'Alice shared a location',
    });
  });

  it('reads an unknown or missing hint as a plain message', () => {
    expect(hiddenNotificationText('Alice', undefined, false)?.body).toBe(
      'Alice sent you a message',
    );
    expect(hiddenNotificationText('Alice', 'bogus', false)?.body).toBe('Alice sent you a message');
    expect(hiddenNotificationText('Alice', 'constructor', false)?.body).toBe(
      'Alice sent you a message',
    );
  });

  it('stays quiet for edits, deletes and receipts', () => {
    for (const hint of ['edit', 'delete', 'receipt']) {
      expect(hiddenNotificationText('Alice', hint, false)).toBeNull();
    }
  });
});
