import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import {
  queueRawRunResult,
  resetRuntimeDb,
  runtimeDbCalls,
  runtimeTable,
} from './helpers/runtimeSdkDb.js';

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

const { requireMember, requirePackageAccess } = await import('../tgcloud/lib/auth.js');
const { deactivateHouseholdIfEmpty } = await import('../tgcloud/lib/store/households.js');
const { createPackage, markPackagePickedUp } = await import('../tgcloud/lib/store/packages.js');

const NOW = new Date('2026-06-01T12:00:00.500Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

const holder = {
  id: 1,
  telegramUserId: 10,
  privateChatId: 10,
  householdId: 20,
  buildingId: 5,
  status: 'active',
  language: 'de',
  notificationsPausedAt: null,
};

const recipient = {
  ...holder,
  id: 2,
  telegramUserId: 20,
  privateChatId: 20,
  householdId: 30,
};

const packageRow = {
  id: 7,
  buildingId: 5,
  holdingHouseholdId: 20,
  recipientHouseholdId: 30,
  recipientAliasId: 5,
  recipientLabel: 'Ada',
  status: 'waiting',
  createdAt: new Date(NOW_SECONDS * 1000),
  pickedUpAt: null,
  cancelledAt: null,
};

test('requireMember loads active members and rejects wrong building or revoked accounts', async () => {
  resetRuntimeDb({
    members: [holder, { ...holder, id: 3, telegramUserId: 30, status: 'revoked' }],
    packages: [],
  });

  const active = await requireMember(10);
  assert.equal(active.ok, true);
  assert.equal(active.member.id, 1);
  assert.deepEqual(await requireMember(10, { buildingId: 6 }), {
    ok: false,
    reason: 'forbidden',
  });
  assert.deepEqual(await requireMember(30), { ok: false, reason: 'not_member' });
  assert.deepEqual(await requireMember(99), { ok: false, reason: 'not_member' });
  assert.deepEqual(await requireMember('10'), { ok: false, reason: 'not_member' });
});

test('requirePackageAccess checks participant side, building, and package existence', async () => {
  resetRuntimeDb({ members: [holder, recipient], packages: [packageRow] });

  const holderAccess = await requirePackageAccess(10, 7, { as: 'holder' });
  assert.equal(holderAccess.ok, true);
  assert.equal(holderAccess.member.id, 1);
  assert.equal(holderAccess.package.id, 7);

  assert.deepEqual(await requirePackageAccess(10, 7, { as: 'recipient' }), {
    ok: false,
    reason: 'forbidden',
  });
  assert.deepEqual(await requirePackageAccess(20, 7, { as: 'holder' }), {
    ok: false,
    reason: 'forbidden',
  });
  assert.equal((await requirePackageAccess(20, 7)).ok, true);
  assert.deepEqual(await requirePackageAccess(10, 99, { as: 'holder' }), {
    ok: false,
    reason: 'not_found',
  });
  assert.deepEqual(await requirePackageAccess(10, 0, { as: 'holder' }), {
    ok: false,
    reason: 'not_found',
  });
  assert.deepEqual(await requirePackageAccess(99, 7, { as: 'holder' }), {
    ok: false,
    reason: 'not_member',
  });
  resetRuntimeDb({ members: [holder], packages: [{ ...packageRow, buildingId: 6 }] });
  assert.deepEqual(await requirePackageAccess(10, 7, { as: 'holder' }), {
    ok: false,
    reason: 'forbidden',
  });
});

test('createPackage derives scope and alias snapshot from the active member', async () => {
  const alias = {
    id: 5,
    householdId: 30,
    apartmentId: 2,
    memberId: null,
    displayLabel: 'Ada',
    normalizedSearchLabel: 'ada',
  };
  resetRuntimeDb({
    members: [holder],
    delivery_aliases: [alias],
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 5, apartmentId: 2, status: 'active' },
    ],
    apartments: [
      { id: 1, buildingId: 5, addressLabel: 'Flat A' },
      { id: 2, buildingId: 5, addressLabel: 'Flat B' },
    ],
    packages: [],
  });

  const created = await createPackage({ telegramUserId: 10 }, 5, { now: NOW });
  assert.equal(created.id, 1);
  assert.equal(created.buildingId, 5);
  assert.equal(created.holdingHouseholdId, 20);
  assert.equal(created.recipientHouseholdId, 30);
  assert.equal(created.recipientAliasId, 5);
  assert.equal(created.recipientLabel, 'Ada');
  assert.equal(created.status, 'waiting');
  assert.equal(created.createdAt.getTime(), NOW_SECONDS * 1000);

  resetRuntimeDb({
    members: [holder],
    delivery_aliases: [{ ...alias, id: 6, householdId: 20 }],
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
    ],
    apartments: [{ id: 1, buildingId: 5, addressLabel: 'Flat A' }],
    packages: [],
  });
  assert.equal(await createPackage({ telegramUserId: 10 }, 6, { now: NOW }), null);
});

test('markPackagePickedUp routes recipient access through the package seam', async () => {
  resetRuntimeDb({ members: [holder, recipient], packages: [packageRow] });
  assert.deepEqual(await markPackagePickedUp({ packageId: 7, telegramUserId: 10 }), {
    kind: 'forbidden',
  });
  assert.equal(runtimeDbCalls('run').length, 0);

  resetRuntimeDb({ members: [holder, recipient], packages: [packageRow] });
  queueRawRunResult({ rowsAffected: 1 });
  const result = await markPackagePickedUp({ packageId: 7, telegramUserId: 20, now: NOW });
  assert.equal(result.kind, 'picked_up');
  assert.equal(result.changed, true);
  const runCall = runtimeDbCalls('run')[0];
  assert.equal(runCall.params[':householdId'], 30);
  assert.equal(runCall.params[':buildingId'], 5);
  assert.equal(runCall.params[':now'], NOW_SECONDS);
});

test('deactivation skips destructive cleanup when the conditional update loses the race', async () => {
  resetRuntimeDb({ members: [], packages: [] });
  queueRawRunResult({ rowsAffected: 0 });

  const result = await deactivateHouseholdIfEmpty({ householdId: 20, now: NOW });

  assert.deepEqual(result, {
    householdDeactivated: false,
    cancellationNotifyMembers: [],
    cancelledPackageIds: [],
  });
  assert.equal(runtimeDbCalls('delete').length, 0);
  assert.equal(runtimeDbCalls('update').length, 0);
  assert.equal(runtimeDbCalls('run').length, 1);
});

test('deactivation cleans up and stamps cancelled packages with cancelled_at', async () => {
  resetRuntimeDb({
    members: [{ ...recipient, id: 2, householdId: 10 }],
    packages: [{ ...packageRow, holdingHouseholdId: 10, recipientHouseholdId: 20 }],
  });
  queueRawRunResult({ rowsAffected: 1 });

  const result = await deactivateHouseholdIfEmpty({ householdId: 20, now: NOW });

  assert.equal(result.householdDeactivated, true);
  assert.deepEqual(result.cancellationNotifyMembers.map((member) => member.id), [2]);
  const cancelled = runtimeTable('packages')[0];
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.cancelledAt.getTime(), NOW_SECONDS * 1000);
  assert.ok(runtimeDbCalls('delete').some((call) => call.table === 'delivery_aliases'));
  assert.ok(runtimeDbCalls('update').some((call) => call.table === 'invitations'));
  assert.ok(runtimeDbCalls('update').some(
    (call) => call.table === 'packages' && call.values.cancelledAt instanceof Date,
  ));
  const deactivateRun = runtimeDbCalls('run')[0];
  assert.match(deactivateRun.sql, /inactive_at = :inactiveAt/);
  assert.equal(deactivateRun.params[':inactiveAt'], NOW_SECONDS);
});
