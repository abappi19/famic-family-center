/// <reference types="node" />

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  ATTACHMENT_OVERHEAD,
  directConversationId,
  hiddenNotificationText,
  MAX_ATTACHMENT_BYTES,
  MAX_MB_CHOICES,
  maxBytesOf,
  MEDIA_KINDS,
  mediaKindOfHint,
  PUSH_HINTS,
  PUSH_MODES,
} from '@famic/crypto';
import { describe, expect, it } from 'vitest';

// famic and famic-family-center each keep a copy of these files (ARCHITECTURE.md, "Contract
// copies"). This test file is the same in both repos. Changing one of the files fails it: make the
// same change in the other repo, then update the hash in both.
const COPIES: Record<string, string> = {
  'crypto/src/encoding.util.ts': 'dc5cb7724b0000b5',
  'crypto/src/kdf.util.ts': '6c483d2cbe3fccbc',
  'crypto/src/keys.util.ts': 'c832c30ad015c310',
  'crypto/src/center.util.ts': '1ccda8c3988c97df',
  'crypto/src/link-seal.util.ts': 'b0c8d817a1dc0d52',
  'crypto/src/payload/insight-category.util.ts': '67a9e1180370e7ef',
  'shared/src/split.util.ts': 'd96085fd3936ff13',
  'shared/src/parts.util.ts': '7069d3392c6203e1',
  'shared/src/budget.util.ts': 'f922e1387409a673',
  'shared/src/summary.util.ts': 'b8051b19dcf19664',
  'shared/src/recurrence.util.ts': 'a5e50f76798e1999',
  'shared/src/repeat.util.ts': '785f70902c56e5f4',
  'shared/src/center/push-gateway.type.ts': '7aee120ecbe19f90',
  'shared/src/relationship.util.ts': '9f59dc222bf3a36e',
  'shared/src/center/admin-api.type.ts': 'f0286b36c653d972',
  'shared/src/center/descriptor.type.ts': '0a2cf810987e4e42',
  'shared/src/center/calls.type.ts': 'b624f66290042e74',
  'shared/src/center/directory.type.ts': 'b57716dffcff5be0',
  'shared/src/center/realtime.type.ts': 'bf75e8fac2f7010d',
  'shared/src/center/join-link.util.ts': '94fe5ecb0d0d5dda',
  'shared/src/center/reserved-name.util.ts': '0199807ea7f5357e',
};

const packages = fileURLToPath(new URL('../../../', import.meta.url));
const hashOf = (path: string) =>
  createHash('sha256')
    .update(readFileSync(packages + path))
    .digest('hex')
    .slice(0, 16);

describe('contract copies', () => {
  it.each(Object.entries(COPIES))('%s matches the copy in the other repo', (path, hash) => {
    expect(hashOf(path)).toBe(hash);
  });

  // Each side keeps only part of these files, so the parts both use are pinned by value.
  it('keeps the attachment limits, media rules and push hints the same', () => {
    expect(MAX_ATTACHMENT_BYTES).toBe(25 * 1024 * 1024);
    expect(ATTACHMENT_OVERHEAD).toBe(40);
    expect(MEDIA_KINDS).toEqual(['photo', 'video', 'voice', 'file', 'gif', 'location', 'contact']);
    expect(MAX_MB_CHOICES).toEqual([5, 10, 25]);
    expect(maxBytesOf({ maxMb: 10 })).toBe(10 * 1024 * 1024);
    expect(mediaKindOfHint('live-location')).toBe('location');
    expect(PUSH_MODES).toEqual(['off', 'hide', 'show']);
    expect(PUSH_HINTS).toEqual([
      'message',
      'photo',
      'video',
      'voice',
      'file',
      'gif',
      'location',
      'live-location',
      'poll',
      'contact',
      'reaction',
      'edit',
      'delete',
      'receipt',
    ]);
    expect(hiddenNotificationText('Ana', 'photo', true)).toEqual({
      title: 'Ana (Family)',
      body: 'Ana sent a photo',
    });
    expect(directConversationId('b', 'a')).toBe('direct:a:b');
  });
});
