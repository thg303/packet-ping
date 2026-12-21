import { dedupeUpdate } from './domain/dedupe.js';
import { claimState } from './store/state.js';

const stateStore = {
  async add(key, value, options) {
    return claimState(key, value, options.ttl);
  },
};

export async function isDuplicateUpdate(updateId) {
  try {
    return (await dedupeUpdate({ store: stateStore, updateId })).duplicate;
  } catch {
    return false;
  }
}
