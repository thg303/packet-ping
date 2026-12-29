import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import { resetRuntimeDb, runtimeTable } from './helpers/runtimeSdkDb.js';
import { resetRuntimeSdk, runtimeSdkState } from './helpers/runtimeSdk.js';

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

const { revokeMember } = await import('../tgcloud/lib/store/revoke.js');
const { default: operatorRevoke } = await import('../tgcloud/tasks/operatorRevoke.js');

function tables(aliases) {
  return {
    buildings: [{ id: 1, provisioningKey: 'pilot-building', status: 'active' }],
    apartments: [
      { id: 1, buildingId: 1, provisioningKey: 'apt-01', floor: '1', addressLabel: 'Flat 1', status: 'active' },
      { id: 2, buildingId: 1, provisioningKey: 'apt-02', floor: '2', addressLabel: 'Flat 2', status: 'active' },
    ],
    households: [
      { id: 10, buildingId: 1, apartmentId: 1, status: 'active' },
      { id: 20, buildingId: 1, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 1, apartmentId: 2, status: 'active' },
    ],
    members: [
      {
        id: 1,
        telegramUserId: 100,
        privateChatId: 100,
        householdId: 10,
        buildingId: 1,
        status: 'active',
        language: 'en',
        notificationsPausedAt: null,
      },
      {
        id: 2,
        telegramUserId: 400,
        privateChatId: 400,
        householdId: 10,
        buildingId: 1,
        status: 'active',
        language: 'en',
        notificationsPausedAt: null,
      },
      {
        id: 3,
        telegramUserId: 200,
        privateChatId: 200,
        householdId: 20,
        buildingId: 1,
        status: 'active',
        language: 'en',
        notificationsPausedAt: null,
      },
      {
        id: 4,
        telegramUserId: 300,
        privateChatId: 300,
        householdId: 30,
        buildingId: 1,
        status: 'active',
        language: 'en',
        notificationsPausedAt: null,
      },
    ],
    invitations: [],
    packages: [],
    delivery_aliases: aliases,
  };
}

function defaultAliases() {
  return [
    {
      id: 1,
      householdId: 10,
      apartmentId: 1,
      memberId: 1,
      displayLabel: 'Ada',
      normalizedSearchLabel: 'ada',
    },
    {
      id: 2,
      householdId: 10,
      apartmentId: 1,
      memberId: null,
      displayLabel: 'Oma',
      normalizedSearchLabel: 'oma',
    },
    {
      id: 3,
      householdId: 20,
      apartmentId: 1,
      memberId: 3,
      displayLabel: 'Max',
      normalizedSearchLabel: 'max',
    },
    {
      id: 4,
      householdId: 30,
      apartmentId: 2,
      memberId: 4,
      displayLabel: 'Oma',
      normalizedSearchLabel: 'oma',
    },
  ];
}

test('operator recovery removes a non-Telegram alias without a Telegram account', async () => {
  resetRuntimeDb(tables(defaultAliases()));
  resetRuntimeSdk();

  const result = await revokeMember({
    buildingKey: 'pilot-building',
    apartmentKey: 'apt-01',
    normalizedAlias: 'oma',
  });

  assert.equal(result.outcome, 'alias_removed');
  assert.equal(result.householdDeactivated, false);
  assert.equal(result.aliasLabel, 'Oma');
  assert.deepEqual(
    runtimeTable('delivery_aliases').map((alias) => alias.id),
    [1, 3, 4],
  );
  assert.deepEqual(result.aliasNotifyMembers.map((member) => member.id).sort(), [1, 2]);
});

test('operator recovery revokes a member matched by apartment alias and optional Telegram id', async () => {
  resetRuntimeDb(tables(defaultAliases()));
  resetRuntimeSdk();

  await assert.rejects(
    revokeMember({
      buildingKey: 'pilot-building',
      apartmentKey: 'apt-01',
      normalizedAlias: 'ada',
      telegramUserId: 999,
    }),
    (error) => error.code === 'MEMBER_NOT_FOUND',
  );

  const result = await revokeMember({
    buildingKey: 'pilot-building',
    apartmentKey: 'apt-01',
    normalizedAlias: 'ada',
    telegramUserId: 100,
  });

  assert.equal(result.outcome, 'revoked');
  assert.equal(result.householdDeactivated, false);
  assert.equal(runtimeTable('members')[0].status, 'revoked');
  assert.equal(runtimeTable('delivery_aliases').some((alias) => alias.id === 1), false);
  assert.deepEqual(result.memberNotifyMembers.map((member) => member.id), [2]);
});

test('operator task reports alias removal and notifies remaining household members', async () => {
  resetRuntimeDb(tables(defaultAliases()));
  resetRuntimeSdk();

  const result = await operatorRevoke({
    buildingKey: 'pilot-building',
    apartmentKey: 'apt-01',
    alias: 'Oma',
  });

  assert.deepEqual(result, { outcome: 'alias_removed', householdDeactivated: false });
  const sent = runtimeSdkState().sentMessages;
  assert.equal(sent.length, 2);
  assert.ok(sent.every((message) => message.text.includes('Oma')));
  assert.deepEqual(
    runtimeTable('state_entries')
      .filter((entry) => entry.key.startsWith('notice:'))
      .map((entry) => entry.key)
      .sort(),
    ['notice:100', 'notice:400'],
  );
});

test('operator recovery rejects ambiguous aliases unless a Telegram id resolves a member', async () => {
  resetRuntimeDb(tables([
    ...defaultAliases(),
    {
      id: 5,
      householdId: 20,
      apartmentId: 1,
      memberId: 3,
      displayLabel: 'Ada',
      normalizedSearchLabel: 'ada',
    },
  ]));
  resetRuntimeSdk();

  await assert.rejects(
    revokeMember({
      buildingKey: 'pilot-building',
      apartmentKey: 'apt-01',
      normalizedAlias: 'ada',
    }),
    (error) => error.code === 'ALIAS_AMBIGUOUS',
  );
  await assert.rejects(
    revokeMember({
      buildingKey: 'pilot-building',
      apartmentKey: 'apt-01',
      normalizedAlias: 'missing',
    }),
    (error) => error.code === 'ALIAS_NOT_FOUND',
  );
  await assert.rejects(
    revokeMember({
      buildingKey: 'pilot-building',
      apartmentKey: 'missing',
      normalizedAlias: 'ada',
    }),
    (error) => error.code === 'APARTMENT_NOT_FOUND',
  );
});

test('operator deactivation deletes tracked waiting-package notifications', async () => {
  const fixture = tables(defaultAliases());
  fixture.packages = [{
    id: 5,
    buildingId: 1,
    holdingHouseholdId: 10,
    recipientHouseholdId: 30,
    recipientAliasId: 4,
    recipientLabel: 'Oma',
    status: 'waiting',
    createdAt: new Date('2026-06-01T10:00:00.000Z'),
    pickedUpAt: null,
    cancelledAt: null,
  }];
  fixture.package_notifications = [{ id: 1, packageId: 5, chatId: 300, messageId: 500 }];
  resetRuntimeDb(fixture);
  resetRuntimeSdk();

  const result = await operatorRevoke({
    buildingKey: 'pilot-building',
    apartmentKey: 'apt-02',
    alias: 'Oma',
  });

  assert.deepEqual(result, { outcome: 'revoked_deactivated', householdDeactivated: true });
  assert.ok(runtimeSdkState().deletedMessages.some(
    (message) => message.chat_id === 300 && message.message_id === 500,
  ));
  assert.deepEqual(runtimeTable('package_notifications'), []);
});
