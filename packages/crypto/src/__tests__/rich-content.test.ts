import { describe, expect, it } from 'vitest';

import { applyClose, applyVote, type RichContent, tallyVotes } from '../index';

type Poll = Extract<RichContent, { kind: 'poll' }>;
const poll = (multi: boolean): Poll => ({
  kind: 'poll',
  question: 'Dinner?',
  multi,
  votes: {},
  options: [
    { id: 'a', text: 'Pizza' },
    { id: 'b', text: 'Tacos' },
    { id: 'c', text: 'Soup' },
  ],
});

describe('poll votes', () => {
  it('keeps the latest vote per member', () => {
    let p = applyVote(poll(false), 'u1', 10, ['a']);
    p = applyVote(p, 'u2', 11, ['a']);
    p = applyVote(p, 'u1', 20, ['b']);
    p = applyVote(p, 'u2', 5, ['c']);
    expect(tallyVotes(p)).toEqual({ a: ['u2'], b: ['u1'], c: [] });
  });

  it('counts several options on a multiple-choice poll and refuses them on a single one', () => {
    expect(tallyVotes(applyVote(poll(true), 'u1', 1, ['a', 'c']))).toEqual({
      a: ['u1'],
      b: [],
      c: ['u1'],
    });
    expect(applyVote(poll(false), 'u1', 1, ['a', 'b']).votes).toEqual({});
  });

  it('withdraws a vote with an empty list and ignores unknown options', () => {
    const voted = applyVote(poll(false), 'u1', 1, ['a']);
    expect(tallyVotes(applyVote(voted, 'u1', 2, []))).toEqual({ a: [], b: [], c: [] });
    expect(applyVote(voted, 'u1', 3, ['zzz'])).toBe(voted);
  });

  it('ignores votes once the poll is closed', () => {
    const closed = applyClose(applyVote(poll(false), 'u1', 1, ['a']), 5);
    expect(applyVote(closed, 'u2', 9, ['b'])).toBe(closed);
  });

  it('adopts the final tally from the close, whatever the phone clocks say', () => {
    // The voter's clock runs 5 minutes ahead of the creator's, so the vote is stamped after the close.
    const creatorNow = 1_000_000;
    const voterNow = creatorNow + 5 * 60_000;
    const creator = applyVote(poll(false), 'voter', voterNow, ['b']);
    const final = applyClose(creator, creatorNow, creator.votes);
    expect(tallyVotes(final)).toEqual({ a: [], b: ['voter'], c: [] });

    // A receiver that never saw the vote ends on the same tally, and the voter keeps it too.
    expect(tallyVotes(applyClose(poll(false), creatorNow, creator.votes))).toEqual(
      tallyVotes(final),
    );
    expect(tallyVotes(applyClose(creator, creatorNow, creator.votes))).toEqual(tallyVotes(final));
  });

  it('closes once, keeps its own tally for a close without one, and drops unknown options', () => {
    const voted = applyVote(poll(false), 'u1', 1, ['a']);
    expect(tallyVotes(applyClose(voted, 5))).toEqual({ a: ['u1'], b: [], c: [] });
    const closed = applyClose(voted, 5, { u2: { at: 2, options: ['b', 'zzz'] } });
    expect(tallyVotes(closed)).toEqual({ a: [], b: ['u2'], c: [] });
    expect(applyClose(closed, 30, {})).toBe(closed);
  });
});
