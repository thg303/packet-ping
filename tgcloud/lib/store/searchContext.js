import { deleteState, getState, setState } from './state.js';

const SEARCH_TTL_SECONDS = 1800;

function searchKey(telegramUserId) {
  return `search:${telegramUserId}`;
}

export async function saveSearchContext(telegramUserId, { results, editPackageId = null }) {
  await setState(searchKey(telegramUserId), {
    results: results.map(({ id, displayLabel, showFlat }) => ({ id, displayLabel, showFlat })),
    editPackageId: editPackageId ?? null,
  }, SEARCH_TTL_SECONDS);
}

export async function getSearchContext(telegramUserId) {
  const value = await getState(searchKey(telegramUserId));
  if (!value) return null;
  return {
    results: value.results ?? [],
    editPackageId: value.editPackageId ?? null,
  };
}

export async function saveSearchResults(telegramUserId, results) {
  await saveSearchContext(telegramUserId, { results, editPackageId: null });
}

export async function getSearchResults(telegramUserId) {
  const value = await getState(searchKey(telegramUserId));
  return value?.results ?? [];
}

export async function clearSearchContext(telegramUserId) {
  await deleteState(searchKey(telegramUserId));
}

export async function clearSearchResults(telegramUserId) {
  await clearSearchContext(telegramUserId);
}
