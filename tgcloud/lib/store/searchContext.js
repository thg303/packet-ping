import { kv } from 'sdk';

const SEARCH_TTL_SECONDS = 1800;

function searchKey(telegramUserId) {
  return `search:${telegramUserId}`;
}

export async function saveSearchResults(telegramUserId, results) {
  await kv.set(searchKey(telegramUserId), {
    results: results.map(({ id, displayLabel, showFlat }) => ({ id, displayLabel, showFlat })),
  }, { ttl: SEARCH_TTL_SECONDS });
}

export async function getSearchResults(telegramUserId) {
  const value = await kv.get(searchKey(telegramUserId));
  return value?.results ?? [];
}

export async function clearSearchResults(telegramUserId) {
  await kv.delete(searchKey(telegramUserId));
}
