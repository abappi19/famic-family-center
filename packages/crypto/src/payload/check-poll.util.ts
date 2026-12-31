import { isString, isStringList } from './check.util';

export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 10;
const MAX_POLL_VOTERS = 200;

export function isPoll(value: Record<string, unknown>) {
  const options = value.options;
  if (!isString(value.question, 300) || typeof value.multi !== 'boolean') return false;
  if (!Array.isArray(options)) return false;
  if (options.length < MIN_POLL_OPTIONS || options.length > MAX_POLL_OPTIONS) return false;
  const ids = new Set<unknown>();
  for (const option of options) {
    if (!option || !isString(option.id, 20) || !isString(option.text, 200)) return false;
    ids.add(option.id);
  }
  return ids.size === options.length;
}

export function isVotes(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.values(value);
  return (
    entries.length <= MAX_POLL_VOTERS &&
    entries.every(
      (vote) => vote && typeof vote.at === 'number' && isStringList(vote.options, MAX_POLL_OPTIONS),
    )
  );
}
