export const UPDATE_DEDUPE_TTL_SECONDS = 86400;

export function updateDedupeKey(updateId) {
  if (!Number.isSafeInteger(updateId)) return null;
  return `upd:${updateId}`;
}

export async function dedupeUpdate({ store, updateId }) {
  const key = updateDedupeKey(updateId);
  if (!key) return { duplicate: false, checked: false };
  const added = await store.add(key, 1, { ttl: UPDATE_DEDUPE_TTL_SECONDS });
  return { duplicate: !added, checked: true };
}
