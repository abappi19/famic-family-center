import { describe, expect, it } from 'vitest';

import { isListPayload } from '../payload.util';

const op = { entity: 'todo', rowId: 't1', action: 'upsert', fields: { title: 'Milk' }, at: 5 };

describe('isListPayload', () => {
  it('accepts ops, snapshots and the request', () => {
    expect(isListPayload({ kind: 'list-ops', ops: [op] })).toBe(true);
    expect(isListPayload({ kind: 'list-snapshot-request' })).toBe(true);
    expect(
      isListPayload({
        kind: 'list-snapshot',
        rows: [{ entity: 'todo', rowId: 't1', fields: {}, clocks: { title: 3 } }],
        tombstones: [{ entity: 'todo', rowId: 't2', at: 4 }],
        chunk: { index: 0, total: 2 },
      }),
    ).toBe(true);
  });

  it('refuses malformed payloads', () => {
    expect(isListPayload(null)).toBe(false);
    expect(isListPayload({ kind: 'text' })).toBe(false);
    expect(isListPayload({ kind: 'list-ops', ops: [{ ...op, action: 'drop' }] })).toBe(false);
    expect(isListPayload({ kind: 'list-ops', ops: [{ ...op, at: -1 }] })).toBe(false);
    expect(isListPayload({ kind: 'list-ops', ops: [{ ...op, fields: [] }] })).toBe(false);
    expect(isListPayload({ kind: 'list-ops', ops: Array(501).fill(op) })).toBe(false);
    expect(
      isListPayload({
        kind: 'list-snapshot',
        rows: [],
        tombstones: [],
        chunk: { index: 2, total: 2 },
      }),
    ).toBe(false);
  });
});
