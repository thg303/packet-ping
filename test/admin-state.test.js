import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import { resetRuntimeDb, runtimeTable } from './helpers/runtimeSdkDb.js';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'sdk/db') {
      return {
        url: new URL('./helpers/runtimeSdkDb.js', import.meta.url).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const {
  clearAdminState,
  getAdminState,
  setAdminState,
} = await import('../tgcloud/lib/store/adminState.js');

test('stores and clears admin wizard state under its own namespaced key', async () => {
  resetRuntimeDb({ state_entries: [] });
  const now = new Date('2026-12-28T12:00:00.000Z');
  await setAdminState(900, { flow: 'provision', step: 'building', draft: {} }, now);

  assert.deepEqual(await getAdminState(900, new Date(now.getTime() + 60000)), {
    flow: 'provision',
    step: 'building',
    draft: {},
  });
  assert.equal(await getAdminState(901, now), null);
  assert.equal(runtimeTable('state_entries')[0].key, 'admin:900');

  await clearAdminState(900);
  assert.equal(await getAdminState(900, now), null);
});

test('expires admin wizard state after fifteen minutes', async () => {
  resetRuntimeDb({ state_entries: [] });
  const now = new Date('2026-12-28T12:00:00.000Z');
  await setAdminState(900, { flow: 'settings' }, now);
  assert.equal(
    await getAdminState(900, new Date(now.getTime() + 15 * 60 * 1000 + 1000)),
    null,
  );
});
