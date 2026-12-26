import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import { queueRawRunResult, resetRuntimeDb, runtimeTable } from './helpers/runtimeSdkDb.js';
import { resetRuntimeSdk } from './helpers/runtimeSdk.js';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'sdk') {
      return {
        url: new URL('./helpers/runtimeSdk.js', import.meta.url).href,
        shortCircuit: true,
      };
    }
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
  createAlias,
  updateAliasLabel,
} = await import('../tgcloud/lib/store/aliases.js');
const { redeemPendingInvitation } = await import('../tgcloud/lib/store/redemption.js');

function tables(extra = {}) {
  return {
    buildings: [{ id: 1, provisioningKey: 'b', status: 'active' }],
    apartments: [
      { id: 1, buildingId: 1, provisioningKey: 'apt-1', floor: '1', addressLabel: 'Flat 1', status: 'active' },
      { id: 2, buildingId: 1, provisioningKey: 'apt-2', floor: '2', addressLabel: 'Flat 2', status: 'active' },
    ],
    households: [
      { id: 10, buildingId: 1, apartmentId: 1, status: 'active' },
      { id: 20, buildingId: 1, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 1, apartmentId: 2, status: 'active' },
    ],
    delivery_aliases: [{
      id: 1,
      householdId: 10,
      apartmentId: 1,
      memberId: null,
      displayLabel: 'Müller',
      normalizedSearchLabel: 'muller',
    }],
    ...extra,
  };
}

test('aliases are unique per normalized name across an apartment but reusable in another apartment', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  const duplicate = await createAlias({
    householdId: 20,
    displayLabel: 'MULLER',
    normalizedSearchLabel: 'muller',
  });
  assert.deepEqual(duplicate, { kind: 'duplicate' });

  const ownHouseholdDuplicate = await createAlias({
    householdId: 10,
    displayLabel: 'Müller',
    normalizedSearchLabel: 'muller',
  });
  assert.deepEqual(ownHouseholdDuplicate, { kind: 'duplicate' });

  const otherApartment = await createAlias({
    householdId: 30,
    displayLabel: 'Muller',
    normalizedSearchLabel: 'muller',
  });
  assert.equal(otherApartment.kind, 'created');
  assert.equal(otherApartment.alias.apartmentId, 2);
});

test('renaming an alias rejects apartment duplicates but allows keeping its own name', async () => {
  resetRuntimeDb(tables({
    delivery_aliases: [
      ...tables().delivery_aliases,
      {
        id: 2,
        householdId: 20,
        apartmentId: 1,
        memberId: null,
        displayLabel: 'Bo',
        normalizedSearchLabel: 'bo',
      },
    ],
  }));
  resetRuntimeSdk();

  const duplicate = await updateAliasLabel({
    householdId: 20,
    aliasId: 2,
    displayLabel: 'Muller',
    normalizedSearchLabel: 'muller',
  });
  assert.deepEqual(duplicate, { kind: 'duplicate' });

  const same = await updateAliasLabel({
    householdId: 20,
    aliasId: 2,
    displayLabel: 'BO',
    normalizedSearchLabel: 'bo',
  });
  assert.equal(same.kind, 'updated');
  assert.equal(same.alias.displayLabel, 'BO');

  const unique = await updateAliasLabel({
    householdId: 20,
    aliasId: 2,
    displayLabel: 'Guest',
    normalizedSearchLabel: 'guest',
  });
  assert.equal(unique.kind, 'updated');
  assert.equal(unique.alias.displayLabel, 'Guest');
});

test('redemption rejects a duplicate name elsewhere in the apartment and releases the invitation', async () => {
  resetRuntimeDb(tables({
    households: [
      { id: 10, buildingId: 1, apartmentId: 1, status: 'active' },
      { id: 20, buildingId: 1, apartmentId: 1, status: 'pending' },
    ],
    invitations: [{
      id: 1,
      householdId: 20,
      apartmentId: 1,
      requestId: 'r1',
      tokenDigest: 'digest',
      purpose: 'bootstrap',
      issuerMemberId: null,
      expiresAt: new Date('2026-06-02T00:00:00Z'),
      consumedAt: null,
      revokedAt: null,
    }],
    members: [],
  }));
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  const result = await redeemPendingInvitation({
    tokenDigest: 'digest',
    householdId: 20,
    buildingId: 1,
    apartmentId: 1,
    telegramUserId: 701,
    privateChatId: 701,
    language: 'en',
    aliasLabel: 'MULLER',
    now: new Date('2026-06-01T00:00:00Z'),
  });

  assert.deepEqual(result, { ok: false, reason: 'duplicate_alias' });
  assert.equal(runtimeTable('members').length, 0);
  assert.equal(runtimeTable('delivery_aliases').length, 1);
  assert.equal(runtimeTable('households')[1].status, 'pending');
});

test('redemption allows the same normalized name in a different apartment', async () => {
  resetRuntimeDb(tables({
    households: [
      { id: 10, buildingId: 1, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 1, apartmentId: 2, status: 'pending' },
    ],
    invitations: [{
      id: 1,
      householdId: 30,
      apartmentId: 2,
      requestId: 'r1',
      tokenDigest: 'digest',
      purpose: 'bootstrap',
      issuerMemberId: null,
      expiresAt: new Date('2026-06-02T00:00:00Z'),
      consumedAt: null,
      revokedAt: null,
    }],
    members: [],
  }));
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  const result = await redeemPendingInvitation({
    tokenDigest: 'digest',
    householdId: 30,
    buildingId: 1,
    apartmentId: 2,
    telegramUserId: 701,
    privateChatId: 701,
    language: 'en',
    aliasLabel: 'Muller',
    now: new Date('2026-06-01T00:00:00Z'),
  });

  assert.equal(result.ok, true);
  assert.equal(runtimeTable('delivery_aliases').length, 2);
  assert.equal(runtimeTable('delivery_aliases')[1].apartmentId, 2);
});
