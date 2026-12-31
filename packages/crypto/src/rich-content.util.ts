import type {
  ContactContent,
  InsightAlert,
  InsightCategory,
  InsightReadings,
  PollContent,
  RefTarget,
} from './payload.util';

/** A member's latest vote: `at` is the voter's own clock, which decides which of two votes is newer. */
export type PollVotes = Record<string, { at: number; options: string[] }>;

/** What a device keeps for a poll, contact, or sharing request/response message, next to its list line. */
export type RichContent =
  | ({ kind: 'poll'; votes: PollVotes; closedAt?: number } & PollContent)
  | ({ kind: 'contact' } & ContactContent)
  | { kind: 'ref'; ref: RefTarget }
  | { kind: 'insight-request'; categories: InsightCategory[]; status: 'pending' | 'answered' }
  | {
      kind: 'insight-response';
      readings: InsightReadings;
      volunteered?: boolean;
      alert?: InsightAlert;
      /** The request this answers, so its bubble can flip to answered. */
      requestId?: string;
    };

/**
 * Records a vote. The latest per member wins; a vote on a closed poll, an unknown option, or two
 * choices on a single-choice poll change nothing. An empty list withdraws the vote.
 */
export function applyVote(
  poll: Extract<RichContent, { kind: 'poll' }>,
  userId: string,
  at: number,
  options: string[],
): Extract<RichContent, { kind: 'poll' }> {
  const known = new Set(poll.options.map((option) => option.id));
  const chosen = [...new Set(options)];
  if (
    poll.closedAt !== undefined ||
    chosen.some((id) => !known.has(id)) ||
    (!poll.multi && chosen.length > 1) ||
    (poll.votes[userId] && poll.votes[userId].at > at)
  )
    return poll;
  return { ...poll, votes: { ...poll.votes, [userId]: { at, options: chosen } } };
}

/**
 * Closes the poll with its final tally. The creator's phone sends the votes it holds, and every
 * phone adopts them, so no vote time from one phone is compared with another phone's clock. The
 * first close wins. Without `votes` (an older app's close) the phone keeps its own tally.
 */
export function applyClose(
  poll: Extract<RichContent, { kind: 'poll' }>,
  at: number,
  votes?: PollVotes,
): Extract<RichContent, { kind: 'poll' }> {
  if (poll.closedAt !== undefined) return poll;
  if (!votes) return { ...poll, closedAt: at };
  const known = new Set(poll.options.map((option) => option.id));
  const final = Object.fromEntries(
    Object.entries(votes).map(([userId, vote]) => [
      userId,
      { at: vote.at, options: vote.options.filter((id) => known.has(id)) },
    ]),
  );
  return { ...poll, votes: final, closedAt: at };
}

/** Votes per option id. */
export function tallyVotes(poll: Extract<RichContent, { kind: 'poll' }>): Record<string, string[]> {
  const voters: Record<string, string[]> = Object.fromEntries(
    poll.options.map((option) => [option.id, []]),
  );
  for (const [userId, vote] of Object.entries(poll.votes))
    for (const id of vote.options) voters[id]?.push(userId);
  return voters;
}
