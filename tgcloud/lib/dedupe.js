import { kv } from 'sdk';

import { dedupeUpdate } from './domain/dedupe.js';

export async function isDuplicateUpdate(updateId) {
  return (await dedupeUpdate({ store: kv, updateId })).duplicate;
}
