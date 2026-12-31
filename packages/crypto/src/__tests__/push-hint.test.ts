import { describe, expect, it } from 'vitest';

import { hiddenNotificationText } from '../push-hint.util';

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
