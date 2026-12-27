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

const { provision } = await import('../tgcloud/lib/store/provisioning.js');

function input(addressLabels) {
  const apartment = {
    key: 'apt-01',
    floor: '1',
    addressLabel: 'Example entrance',
  };
  if (addressLabels !== undefined) apartment.addressLabels = addressLabels;
  return { buildingKey: 'pilot-building', apartments: [apartment] };
}

test('stores optional per-language labels when creating an apartment', async () => {
  resetRuntimeDb({ buildings: [], apartments: [] });

  await provision(input({ de: 'Beispiel Eingang', en: 'Example entrance' }));

  assert.deepEqual(runtimeTable('apartments')[0].addressLabels, {
    de: 'Beispiel Eingang',
    en: 'Example entrance',
  });
});

test('re-provisioning updates only localized labels and leaves omitted labels untouched', async () => {
  resetRuntimeDb({
    buildings: [{ id: 1, provisioningKey: 'pilot-building', status: 'active' }],
    apartments: [{
      id: 1,
      buildingId: 1,
      provisioningKey: 'apt-01',
      floor: '1',
      addressLabel: 'Example entrance',
      addressLabels: { de: 'Alt' },
      status: 'active',
    }],
  });

  const updated = await provision(input({ de: 'Neu' }));
  assert.deepEqual(runtimeTable('apartments')[0].addressLabels, { de: 'Neu' });
  assert.equal(updated.created.apartments, 0);
  assert.equal(updated.updated.apartments, 1);

  await provision(input());
  assert.deepEqual(runtimeTable('apartments')[0].addressLabels, { de: 'Neu' });
});

test('re-provisioning rejects immutable apartment conflicts without changing labels', async () => {
  resetRuntimeDb({
    buildings: [{ id: 1, provisioningKey: 'pilot-building', status: 'active' }],
    apartments: [{
      id: 1,
      buildingId: 1,
      provisioningKey: 'apt-01',
      floor: '1',
      addressLabel: 'Changed',
      addressLabels: { de: 'Alt' },
      status: 'active',
    }],
  });

  await assert.rejects(
    provision(input({ de: 'Neu' })),
    (error) => error.code === 'PROVISIONING_CONFLICT' && error.field === 'apartments[0].address_label',
  );
  assert.deepEqual(runtimeTable('apartments')[0].addressLabels, { de: 'Alt' });
});
