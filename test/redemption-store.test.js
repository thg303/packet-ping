import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import {
  queueRawRunResult,
  queueUpdateResult,
  resetRuntimeDb,
  runtimeDbCalls,
  runtimeTable,
} from './helpers/runtimeSdkDb.js';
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

const { redeemPendingInvitation } = await import('../tgcloud/lib/store/redemption.js');

const NOW = new Date('2026-06-01T12:00:00Z');

function householdTables(alias) {
  return {
    buildings: [{ id: 1, provisioningKey: 'b', status: 'active' }],
    apartments: [{
      id: 1,
      buildingId: 1,
      provisioningKey: 'a',
      floor: '1',
      addressLabel: 'Example flat',
      status: 'active',
    }],
    households: [{
      id: 1,
      buildingId: 1,
      apartmentId: 1,
      status: alias.householdStatus,
    }],
    invitations: [{
      id: 1,
      householdId: 1,
      apartmentId: 1,
      requestId: 'r1',
      tokenDigest: 'digest',
      purpose: alias.purpose,
      issuerMemberId: null,
      expiresAt: new Date('2026-06-02T00:00:00Z'),
      consumedAt: null,
      revokedAt: null,
    }],
    members: [],
    delivery_aliases: [{
      id: 1,
      householdId: 1,
      apartmentId: 1,
      memberId: null,
      displayLabel: 'Ada',
      normalizedSearchLabel: 'ada',
    }],
  };
}

test('joining with an existing non-Telegram alias name adopts that alias instead of duplicating it', async () => {
  resetRuntimeDb(householdTables({ householdStatus: 'pending', purpose: 'bootstrap' }));
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  const result = await redeemPendingInvitation({
    tokenDigest: 'digest',
    householdId: 1,
    buildingId: 1,
    apartmentId: 1,
    telegramUserId: 701,
    privateChatId: 701,
    language: 'de',
    aliasLabel: 'ADA',
    now: NOW,
  });

  assert.equal(result.ok, true);
  assert.equal(result.created, true);
  assert.equal(result.aliasId, 1);
  const aliases = runtimeTable('delivery_aliases');
  assert.equal(aliases.length, 1);
  assert.equal(aliases[0].id, 1);
  assert.equal(aliases[0].memberId, result.memberId);
  assert.equal(aliases[0].displayLabel, 'ADA');
  assert.equal(aliases[0].normalizedSearchLabel, 'ada');
  assert.equal(
    runtimeDbCalls('insert').some((call) => call.table === 'delivery_aliases'),
    false,
  );
  assert.equal(runtimeTable('households')[0].status, 'active');
});

test('failed household activation restores an adopted alias to a non-Telegram alias', async () => {
  resetRuntimeDb(householdTables({ householdStatus: 'pending', purpose: 'bootstrap' }));
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });
  queueUpdateResult('households', []);

  const result = await redeemPendingInvitation({
    tokenDigest: 'digest',
    householdId: 1,
    buildingId: 1,
    apartmentId: 1,
    telegramUserId: 701,
    privateChatId: 701,
    language: 'de',
    aliasLabel: 'ADA',
    now: NOW,
  });

  assert.deepEqual(result, { ok: false });
  assert.equal(runtimeTable('members').length, 0);
  const aliases = runtimeTable('delivery_aliases');
  assert.equal(aliases.length, 1);
  assert.equal(aliases[0].id, 1);
  assert.equal(aliases[0].memberId, null);
  assert.equal(aliases[0].displayLabel, 'Ada');
  assert.equal(aliases[0].normalizedSearchLabel, 'ada');
  assert.equal(runtimeTable('households')[0].status, 'pending');
});
