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
  deleteProvisioningDraft,
  getProvisioningDraft,
  saveProvisioningDraft,
} = await import('../tgcloud/lib/store/provisioningDrafts.js');

const apartment = {
  key: 'apt-01',
  floor: '1',
  addressLabel: 'Example flat',
};

test('saves, overwrites, isolates, and deletes provisioning drafts by organizer', async () => {
  resetRuntimeDb({ provisioning_drafts: [] });

  await saveProvisioningDraft(900, { buildingKey: 'pilot-building', apartments: [] });
  await saveProvisioningDraft(900, { buildingKey: 'pilot-building', apartments: [apartment] });
  await saveProvisioningDraft(901, { buildingKey: 'other-building', apartments: [] });

  assert.deepEqual(await getProvisioningDraft(900), {
    buildingKey: 'pilot-building',
    apartments: [apartment],
  });
  assert.deepEqual(await getProvisioningDraft(901), {
    buildingKey: 'other-building',
    apartments: [],
  });

  await deleteProvisioningDraft(900);
  assert.equal(await getProvisioningDraft(900), null);
  assert.deepEqual(await getProvisioningDraft(901), {
    buildingKey: 'other-building',
    apartments: [],
  });
  assert.equal(runtimeTable('provisioning_drafts').length, 1);
});

test('ignores malformed stored provisioning draft rows', async () => {
  resetRuntimeDb({
    provisioning_drafts: [
      { id: 1, telegramUserId: 900, buildingKey: null, apartments: [], updatedAt: new Date() },
      { id: 2, telegramUserId: 901, buildingKey: 'pilot-building', apartments: 'bad', updatedAt: new Date() },
    ],
  });

  assert.equal(await getProvisioningDraft(900), null);
  assert.equal(await getProvisioningDraft(901), null);
});
