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

const {
  cancelWaitingPackageStatement,
  reassignWaitingPackageStatement,
} = await import('../tgcloud/lib/domain/concurrency.js');
const {
  cancelWaitingPackage,
  findPackageRecipientMembers,
  getHeldWaitingPackage,
  listHeldWaitingPackages,
  reassignWaitingPackage,
} = await import('../tgcloud/lib/store/packages.js');

const NOW = new Date('2026-06-01T12:00:00.500Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);
const at = (hour) => new Date(`2026-06-01T${String(hour).padStart(2, '0')}:00:00.000Z`);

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
const otherMember = {
  ...holder,
  id: 2,
  telegramUserId: 11,
  privateChatId: 11,
};
const recipientMember = {
  ...holder,
  id: 3,
  telegramUserId: 20,
  privateChatId: 20,
  householdId: 30,
};

function fixture() {
  return {
    members: [holder, otherMember, recipientMember],
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 5, apartmentId: 2, status: 'active' },
      { id: 40, buildingId: 5, apartmentId: 3, status: 'active' },
    ],
    apartments: [
      { id: 1, buildingId: 5, addressLabel: 'Flat 1', addressLabels: null },
      { id: 2, buildingId: 5, addressLabel: 'Flat 2', addressLabels: null },
      { id: 3, buildingId: 5, addressLabel: 'Flat 3', addressLabels: null },
    ],
    delivery_aliases: [
      { id: 5, householdId: 30, apartmentId: 2, memberId: 3, displayLabel: 'Ada', normalizedSearchLabel: 'ada' },
      { id: 6, householdId: 40, apartmentId: 3, memberId: null, displayLabel: 'Bo', normalizedSearchLabel: 'bo' },
    ],
    packages: [
      {
        id: 7,
        buildingId: 5,
        holdingHouseholdId: 20,
        recipientHouseholdId: 30,
        recipientAliasId: 5,
        recipientLabel: 'Ada',
        status: 'waiting',
        createdAt: at(9),
        pickedUpAt: null,
        cancelledAt: null,
      },
      {
        id: 8,
        buildingId: 5,
        holdingHouseholdId: 20,
        recipientHouseholdId: 30,
        recipientAliasId: 5,
        recipientLabel: 'Ada',
        status: 'picked_up',
        createdAt: at(10),
        pickedUpAt: at(11),
        cancelledAt: null,
      },
      {
        id: 9,
        buildingId: 5,
        holdingHouseholdId: 20,
        recipientHouseholdId: 30,
        recipientAliasId: 5,
        recipientLabel: 'Ada',
        status: 'cancelled',
        createdAt: at(8),
        pickedUpAt: null,
        cancelledAt: at(10),
      },
      {
        id: 10,
        buildingId: 5,
        holdingHouseholdId: 20,
        recipientHouseholdId: 30,
        recipientAliasId: 5,
        recipientLabel: 'Ada',
        status: 'waiting',
        createdAt: at(11),
        pickedUpAt: null,
        cancelledAt: null,
      },
      {
        id: 11,
        buildingId: 5,
        holdingHouseholdId: 30,
        recipientHouseholdId: 20,
        recipientAliasId: 5,
        recipientLabel: 'Owner',
        status: 'waiting',
        createdAt: at(12),
        pickedUpAt: null,
        cancelledAt: null,
      },
    ],
  };
}

test('cancel and reassign statements guard by id, building, holder, and waiting status', () => {
  const cancel = cancelWaitingPackageStatement({
    packageId: 7,
    buildingId: 5,
    householdId: 20,
    now: NOW,
  });
  assert.match(cancel.sql, /status = 'cancelled'/);
  assert.match(cancel.sql, /cancelled_at = :now/);
  assert.match(cancel.sql, /holding_household_id = :householdId/);
  assert.match(cancel.sql, /status = 'waiting'/);
  assert.equal(cancel.params[':now'], NOW_SECONDS);

  const reassign = reassignWaitingPackageStatement({
    packageId: 7,
    buildingId: 5,
    householdId: 20,
    recipientHouseholdId: 40,
    recipientAliasId: 6,
    recipientLabel: 'Bo',
    now: NOW,
  });
  assert.match(reassign.sql, /recipient_alias_id = :recipientAliasId/);
  assert.match(reassign.sql, /recipient_label = :recipientLabel/);
  assert.match(reassign.sql, /holding_household_id = :householdId/);
  assert.match(reassign.sql, /status = 'waiting'/);
  assert.equal(reassign.params[':recipientHouseholdId'], 40);
  assert.equal(reassign.params[':recipientAliasId'], 6);
  assert.equal(reassign.params[':recipientLabel'], 'Bo');
});

test('lists held waiting packages newest first, scoped and paginated', async () => {
  resetRuntimeDb(fixture());
  const first = await listHeldWaitingPackages({
    buildingId: 5,
    householdId: 20,
    pageSize: 1,
  });
  assert.deepEqual(first.items.map((item) => item.id), [10]);
  assert.equal(first.hasMore, true);

  const second = await listHeldWaitingPackages({
    buildingId: 5,
    householdId: 20,
    page: 2,
    pageSize: 1,
  });
  assert.deepEqual(second.items.map((item) => item.id), [7]);
  assert.equal(second.hasMore, false);

  const otherHousehold = await listHeldWaitingPackages({ buildingId: 5, householdId: 30 });
  assert.deepEqual(otherHousehold.items.map((item) => item.id), [11]);
});

test('gets a held waiting package only within the caller scope', async () => {
  resetRuntimeDb(fixture());
  assert.equal((await getHeldWaitingPackage({ buildingId: 5, householdId: 20, packageId: 7 }))?.id, 7);
  assert.equal(await getHeldWaitingPackage({ buildingId: 5, householdId: 20, packageId: 8 }), null);
  assert.equal(await getHeldWaitingPackage({ buildingId: 5, householdId: 20, packageId: 11 }), null);
  assert.equal(await getHeldWaitingPackage({ buildingId: 6, householdId: 20, packageId: 7 }), null);
});

test('cancels a waiting package atomically and reports stale or forbidden packages', async () => {
  resetRuntimeDb(fixture());
  queueRawRunResult({ rowsAffected: 1 });
  const cancelled = await cancelWaitingPackage({
    packageId: 7,
    telegramUserId: 10,
    now: NOW,
  });
  assert.equal(cancelled.kind, 'cancelled');
  assert.equal(cancelled.package.status, 'cancelled');
  assert.equal(cancelled.package.cancelledAt.getTime(), NOW_SECONDS * 1000);
  const call = runtimeDbCalls('run')[0];
  assert.equal(call.params[':packageId'], 7);
  assert.equal(call.params[':buildingId'], 5);
  assert.equal(call.params[':householdId'], 20);
  assert.equal(call.params[':now'], NOW_SECONDS);

  resetRuntimeDb(fixture());
  queueRawRunResult({ rowsAffected: 0 });
  const stale = await cancelWaitingPackage({ packageId: 7, telegramUserId: 10, now: NOW });
  assert.equal(stale.kind, 'not_waiting');

  resetRuntimeDb(fixture());
  assert.equal((await cancelWaitingPackage({ packageId: 7, telegramUserId: 20 })).kind, 'forbidden');
  assert.equal((await cancelWaitingPackage({ packageId: 7, telegramUserId: 99 })).kind, 'not_member');
  assert.equal(runtimeDbCalls('run').length, 0);
});

test('reassigns a waiting package with recipient snapshot and handles no-op or races', async () => {
  resetRuntimeDb(fixture());
  queueRawRunResult({ rowsAffected: 1 });
  const result = await reassignWaitingPackage({
    packageId: 7,
    telegramUserId: 10,
    aliasId: 6,
    now: NOW,
  });
  assert.equal(result.kind, 'reassigned');
  assert.equal(result.package.recipientHouseholdId, 40);
  assert.equal(result.package.recipientAliasId, 6);
  assert.equal(result.package.recipientLabel, 'Bo');
  assert.equal(result.previous.recipientAliasId, 5);
  assert.equal(result.resolved.household.id, 40);
  const call = runtimeDbCalls('run')[0];
  assert.equal(call.params[':recipientHouseholdId'], 40);
  assert.equal(call.params[':recipientAliasId'], 6);
  assert.equal(call.params[':recipientLabel'], 'Bo');

  resetRuntimeDb(fixture());
  const unchanged = await reassignWaitingPackage({
    packageId: 7,
    telegramUserId: 10,
    aliasId: 5,
    now: NOW,
  });
  assert.equal(unchanged.kind, 'unchanged');
  assert.equal(runtimeDbCalls('run').length, 0);

  resetRuntimeDb(fixture());
  queueRawRunResult({ rowsAffected: 0 });
  const raced = await reassignWaitingPackage({
    packageId: 7,
    telegramUserId: 10,
    aliasId: 6,
    now: NOW,
  });
  assert.equal(raced.kind, 'not_waiting');

  resetRuntimeDb(fixture());
  assert.equal(
    (await reassignWaitingPackage({ packageId: 7, telegramUserId: 10, aliasId: 4 })).kind,
    'unavailable',
  );
});

test('resolves original recipient members for member-backed and non-Telegram aliases', async () => {
  resetRuntimeDb(fixture());
  const packageRow = runtimeTable('packages').find((row) => row.id === 7);
  assert.deepEqual(
    (await findPackageRecipientMembers(packageRow)).map((member) => member.id),
    [3],
  );

  resetRuntimeDb({
    ...fixture(),
    packages: [{
      ...runtimeTable('packages')[0],
      recipientHouseholdId: 20,
    }],
  });
  const fixtureData = fixture();
  fixtureData.delivery_aliases[0].memberId = null;
  fixtureData.delivery_aliases[0].householdId = 20;
  fixtureData.packages = [{ ...fixtureData.packages[0], recipientHouseholdId: 20 }];
  resetRuntimeDb(fixtureData);
  const shared = await findPackageRecipientMembers(fixtureData.packages[0]);
  assert.deepEqual(shared.map((member) => member.id).sort(), [1, 2]);
});

test('search context carries an optional edit package id', async () => {
  const {
    clearSearchContext,
    getSearchContext,
    saveSearchContext,
  } = await import('../tgcloud/lib/store/searchContext.js');
  resetRuntimeDb({ state_entries: [] });
  await saveSearchContext(10, {
    results: [{ id: 5, displayLabel: 'Ada', showFlat: false }],
    editPackageId: 7,
  });
  const context = await getSearchContext(10);
  assert.equal(context.editPackageId, 7);
  assert.deepEqual(context.results.map((item) => item.id), [5]);

  await saveSearchContext(10, { results: [], editPackageId: null });
  assert.equal((await getSearchContext(10)).editPackageId, null);

  await clearSearchContext(10);
  assert.equal(await getSearchContext(10), null);
});

test('stores, lists, and clears tracked package notification references', async () => {
  const {
    addPackageNotification,
    clearPackageNotifications,
    listPackageNotifications,
  } = await import('../tgcloud/lib/store/packageNotifications.js');
  resetRuntimeDb({ package_notifications: [] });
  assert.equal(await addPackageNotification({ packageId: 7, chatId: 20, messageId: 100 }), true);
  assert.equal(await addPackageNotification({ packageId: 7, chatId: 21, messageId: 101 }), true);
  assert.equal(await addPackageNotification({ packageId: 7, chatId: 20, messageId: null }), false);
  assert.deepEqual(
    (await listPackageNotifications(7)).map((row) => [row.chatId, row.messageId]),
    [[20, 100], [21, 101]],
  );
  await clearPackageNotifications(7);
  assert.deepEqual(await listPackageNotifications(7), []);
});
