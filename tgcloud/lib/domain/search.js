import { normalizeAliasLabel } from './normalize.js';

const MIN_SEARCH_LENGTH = 2;
const MAX_SEARCH_LENGTH = 50;
const DEFAULT_RESULT_LIMIT = 5;

export function validateSearchQuery(raw) {
  if (typeof raw !== 'string') return { ok: false, errorKey: 'search_too_short' };
  const value = raw.trim();
  if (value.length < MIN_SEARCH_LENGTH) return { ok: false, errorKey: 'search_too_short' };
  if (value.length > MAX_SEARCH_LENGTH) return { ok: false, errorKey: 'search_too_long' };
  return { ok: true, value };
}

export function matchAliases(aliases, query, { limit = DEFAULT_RESULT_LIMIT } = {}) {
  const prefix = normalizeAliasLabel(query);
  if (!prefix) return [];
  const matches = aliases
    .filter((alias) => (
      alias.normalizedSearchLabel.startsWith(prefix)
      || normalizeAliasLabel(alias.displayLabel).startsWith(prefix)
    ))
    .slice(0, limit);
  const nameCounts = new Map();
  for (const alias of matches) {
    nameCounts.set(alias.displayLabel, (nameCounts.get(alias.displayLabel) ?? 0) + 1);
  }
  return matches.map((alias) => ({
    ...alias,
    showFlat: (nameCounts.get(alias.displayLabel) ?? 0) > 1,
  }));
}
