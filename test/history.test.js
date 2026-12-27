import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import { resetRuntimeDb } from './helpers/runtimeSdkDb.js';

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

const { listPackageHistory } = await import('../tgcloud/lib/store/packages.js');

const at = (hour) => new Date(`2026-06-01T${String(hour).padStart(2, '0')}:00:00.000Z`);

function fixture() {
  return {
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 5, apartmentId: 2, status: 'active' },
      { id: 40, buildingId: 5, apartmentId: 3, status: 'inactive' },
    ],
    apartments: [
      { id: 1, buildingId: 5, addressLabel: 'Flat 1', status: 'active' },
      { id: 2, buildingId: 5, addressLabel: 'Flat 2', status: 'active' },
      {
        id: 3,
        buildingId: 5,
        addressLabel: 'Flat 3',
        addressLabels: { de: 'Wohnung 3' },
        status: 'active',
      },
    ],
    members: [],
    delivery_aliases: [
      { id: 1, householdId: 20, apartmentId: 1, memberId: null, displayLabel: 'Owner' },
      { id: 2, householdId: 30, apartmentId: 2, memberId: null, displayLabel: 'Ada' },
    ],
    packages: [
      { id: 1, buildingId: 5, holdingHouseholdId: 20, recipientHouseholdId: 30, recipientLabel: 'Ada', status: 'picked_up', createdAt: at(9), pickedUpAt: at(10), cancelledAt: null },
      { id: 2, buildingId: 5, holdingHouseholdId: 20, recipientHouseholdId: 30, recipientLabel: 'Ada', status: 'waiting', createdAt: at(9), pickedUpAt: null, cancelledAt: null },
      { id: 3, buildingId: 5, holdingHouseholdId: 30, recipientHouseholdId: 20, recipientLabel: 'Bo', status: 'picked_up', createdAt: at(9), pickedUpAt: at(12), cancelledAt: null },
      { id: 4, buildingId: 5, holdingHouseholdId: 40, recipientHouseholdId: 30, recipientLabel: 'Ada', status: 'picked_up', createdAt: at(9), pickedUpAt: at(11), cancelledAt: null },
      { id: 5, buildingId: 5, holdingHouseholdId: 20, recipientHouseholdId: 30, recipientLabel: 'Ada', status: 'cancelled', createdAt: at(9), pickedUpAt: null, cancelledAt: at(13) },
      { id: 6, buildingId: 5, holdingHouseholdId: 20, recipientHouseholdId: 30, recipientLabel: 'Guest', status: 'picked_up', createdAt: at(9), pickedUpAt: at(8), cancelledAt: null },
      { id: 7, buildingId: 5, holdingHouseholdId: 20, recipientHouseholdId: 30, recipientLabel: 'Older', status: 'picked_up', createdAt: at(9), pickedUpAt: at(7), cancelledAt: null },
      { id: 8, buildingId: 5, holdingHouseholdId: 20, recipientHouseholdId: 30, recipientLabel: 'Broken', status: 'picked_up', createdAt: at(9), pickedUpAt: null, cancelledAt: null },
    ],
  };
}

test('lists received package history newest first with holder display and fallback flat', async () => {
  resetRuntimeDb(fixture());
  const result = await listPackageHistory({ buildingId: 5, householdId: 30, role: 'recipient' });

  assert.deepEqual(result.items.map((item) => item.id), [4, 1, 6, 7]);
  assert.equal(result.items[0].holderName, null);
  assert.deepEqual(result.items[0].holderFlat, {
    addressLabel: 'Flat 3',
    addressLabels: { de: 'Wohnung 3' },
  });
  assert.equal(result.items[1].holderName, 'Owner');
  assert.deepEqual(result.items[1].holderFlat, {
    addressLabel: 'Flat 1',
    addressLabels: null,
  });
  assert.equal(result.hasMore, false);
  assert.equal(result.page, 1);
});

test('lists held package history using the snapshotted recipient label and paginates', async () => {
  resetRuntimeDb(fixture());
  const first = await listPackageHistory({ buildingId: 5, householdId: 20, role: 'holder', pageSize: 2 });
  assert.deepEqual(first.items.map((item) => item.id), [1, 6]);
  assert.deepEqual(first.items.map((item) => item.recipientLabel), ['Ada', 'Guest']);
  assert.equal(first.hasMore, true);

  const second = await listPackageHistory({ buildingId: 5, householdId: 20, role: 'holder', page: 2, pageSize: 2 });
  assert.deepEqual(second.items.map((item) => item.id), [7]);
  assert.equal(second.hasMore, false);
  assert.equal(second.page, 2);
});

test('history is scoped to the caller household and building', async () => {
  resetRuntimeDb(fixture());
  const result = await listPackageHistory({ buildingId: 5, householdId: 20, role: 'recipient' });
  assert.deepEqual(result.items.map((item) => item.id), [3]);
  const otherBuilding = await listPackageHistory({ buildingId: 6, householdId: 30, role: 'recipient' });
  assert.deepEqual(otherBuilding.items, []);
});
