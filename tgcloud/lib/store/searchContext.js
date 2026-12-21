import { deleteState, getState, setState } from './state.js';

const SEARCH_TTL_SECONDS = 1800;

function searchKey(telegramUserId) {
  return `search:${telegramUserId}`;
}

export async function saveSearchResults(telegramUserId, results) {
  await setState(searchKey(telegramUserId), {
    results: results.map(({ id, displayLabel, showFlat }) => ({ id, displayLabel, showFlat })),
  }, SEARCH_TTL_SECONDS);
}

export async function getSearchResults(telegramUserId) {
  const value = await getState(searchKey(telegramUserId));
  return value?.results ?? [];
}

export async function clearSearchResults(telegramUserId) {
  await deleteState(searchKey(telegramUserId));
}
