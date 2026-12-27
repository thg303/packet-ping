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

const { default: operatorAlias } = await import('../tgcloud/tasks/operatorAlias.js');

const base = {
  buildingKey: 'pilot-building',
  apartmentKey: 'apt-01',
};

function tables(extra = {}) {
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
      { id: 40, buildingId: 1, apartmentId: 1, status: 'inactive' },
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
      {
        id: 5,
        telegramUserId: 500,
        privateChatId: 500,
        householdId: 10,
        buildingId: 1,
        status: 'active',
        language: 'en',
        notificationsPausedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ],
    invitations: [],
    packages: [],
    delivery_aliases: [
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
    ],
    ...extra,
  };
}

function notifyRecipients() {
  return runtimeSdkState().sentMessages.map((message) => message.chat_id).sort((a, b) => a - b);
}

test('operator alias list returns all aliases with building keys, household status, and telegram ids', async () => {
  const multiBuilding = tables();
  multiBuilding.buildings.push({
    id: 2,
    provisioningKey: 'second-building',
    status: 'active',
  });
  multiBuilding.apartments.push({
    id: 3,
    buildingId: 2,
    provisioningKey: 'apt-03',
    floor: '3',
    addressLabel: 'Flat 3',
    status: 'active',
  });
  multiBuilding.households.push({
    id: 50,
    buildingId: 2,
    apartmentId: 3,
    status: 'active',
  });
  multiBuilding.members.push({
    id: 6,
    telegramUserId: 600,
    privateChatId: 600,
    householdId: 50,
    buildingId: 2,
    status: 'active',
    language: 'en',
    notificationsPausedAt: null,
  });
  multiBuilding.delivery_aliases.push({
    id: 5,
    householdId: 50,
    apartmentId: 3,
    memberId: 6,
    displayLabel: 'Second',
    normalizedSearchLabel: 'second',
  });
  resetRuntimeDb(multiBuilding);
  resetRuntimeSdk();

  const result = await operatorAlias({ action: 'list' });

  assert.deepEqual(result, {
    aliases: [
      {
        buildingKey: 'pilot-building',
        apartmentKey: 'apt-01',
        householdId: 10,
        householdStatus: 'active',
        aliasId: 1,
        alias: 'Ada',
        normalizedAlias: 'ada',
        memberBacked: true,
        telegramUserId: 100,
      },
      {
        buildingKey: 'pilot-building',
        apartmentKey: 'apt-01',
        householdId: 10,
        householdStatus: 'active',
        aliasId: 2,
        alias: 'Oma',
        normalizedAlias: 'oma',
        memberBacked: false,
        telegramUserId: null,
      },
      {
        buildingKey: 'pilot-building',
        apartmentKey: 'apt-01',
        householdId: 20,
        householdStatus: 'active',
        aliasId: 3,
        alias: 'Max',
        normalizedAlias: 'max',
        memberBacked: true,
        telegramUserId: 200,
      },
      {
        buildingKey: 'pilot-building',
        apartmentKey: 'apt-02',
        householdId: 30,
        householdStatus: 'active',
        aliasId: 4,
        alias: 'Oma',
        normalizedAlias: 'oma',
        memberBacked: true,
        telegramUserId: 300,
      },
      {
        buildingKey: 'second-building',
        apartmentKey: 'apt-03',
        householdId: 50,
        householdStatus: 'active',
        aliasId: 5,
        alias: 'Second',
        normalizedAlias: 'second',
        memberBacked: true,
        telegramUserId: 600,
      },
    ],
  });
  assert.equal(runtimeSdkState().sentMessages.length, 0);
});

test('operator alias list returns an empty list when no aliases exist', async () => {
  resetRuntimeDb(tables({ delivery_aliases: [] }));
  resetRuntimeSdk();

  assert.deepEqual(await operatorAlias({ action: 'list' }), { aliases: [] });
});

test('operator alias create adds a non-member alias and notifies active unpaused household members', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  const result = await operatorAlias({
    action: 'create',
    ...base,
    householdId: 10,
    alias: '  Müller  ',
  });

  assert.deepEqual(result, {
    outcome: 'created',
    alias: {
      buildingKey: 'pilot-building',
      apartmentKey: 'apt-01',
      householdId: 10,
      householdStatus: 'active',
      aliasId: 5,
      alias: 'Müller',
      normalizedAlias: 'muller',
      memberBacked: false,
      telegramUserId: null,
    },
  });
  const created = runtimeTable('delivery_aliases').find((alias) => alias.id === 5);
  assert.equal(created.displayLabel, 'Müller');
  assert.equal(created.normalizedSearchLabel, 'muller');
  assert.equal(created.householdId, 10);
  assert.equal(created.apartmentId, 1);
  assert.equal(created.memberId, null);
  assert.deepEqual(notifyRecipients(), [100, 400]);
  assert.ok(runtimeSdkState().sentMessages.every((message) => message.text.includes('Müller')));
});

test('operator alias create rejects missing, inactive, and duplicate targets without writing', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  const cases = [
    [{ householdId: 30, alias: 'Guest' }, 'HOUSEHOLD_NOT_FOUND'],
    [{ householdId: 40, alias: 'Guest' }, 'HOUSEHOLD_NOT_ACTIVE'],
    [{ householdId: 10, alias: 'Max' }, 'ALIAS_DUPLICATE'],
  ];
  for (const [input, code] of cases) {
    await assert.rejects(
      operatorAlias({ action: 'create', ...base, ...input }),
      (error) => error.code === code,
      code,
    );
  }
  assert.equal(runtimeTable('delivery_aliases').length, 4);
  assert.equal(runtimeSdkState().sentMessages.length, 0);
});

test('operator alias update renames member-backed and non-member aliases and notifies the household', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  const memberResult = await operatorAlias({
    action: 'update',
    ...base,
    alias: 'Ada',
    newAlias: 'Ada Lovelace',
  });
  assert.deepEqual(memberResult, {
    outcome: 'updated',
    alias: {
      buildingKey: 'pilot-building',
      apartmentKey: 'apt-01',
      householdId: 10,
      householdStatus: 'active',
      aliasId: 1,
      alias: 'Ada Lovelace',
      normalizedAlias: 'ada lovelace',
      memberBacked: true,
      telegramUserId: 100,
    },
  });
  assert.deepEqual(notifyRecipients(), [100, 400]);
  assert.ok(runtimeSdkState().sentMessages.every((message) => message.text.includes('Ada Lovelace')));

  resetRuntimeSdk();
  const guestResult = await operatorAlias({
    action: 'update',
    ...base,
    alias: 'Oma',
    newAlias: 'Guest',
  });
  assert.deepEqual(guestResult, {
    outcome: 'updated',
    alias: {
      buildingKey: 'pilot-building',
      apartmentKey: 'apt-01',
      householdId: 10,
      householdStatus: 'active',
      aliasId: 2,
      alias: 'Guest',
      normalizedAlias: 'guest',
      memberBacked: false,
      telegramUserId: null,
    },
  });
  assert.equal(
    runtimeTable('delivery_aliases').find((alias) => alias.id === 2).displayLabel,
    'Guest',
  );
  assert.deepEqual(notifyRecipients(), [100, 400]);
});

test('operator alias update rejects missing aliases and apartment duplicates', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  await assert.rejects(
    operatorAlias({ action: 'update', ...base, alias: 'Missing', newAlias: 'Guest' }),
    (error) => error.code === 'ALIAS_NOT_FOUND',
  );
  await assert.rejects(
    operatorAlias({ action: 'update', ...base, alias: 'Oma', newAlias: 'Max' }),
    (error) => error.code === 'ALIAS_DUPLICATE',
  );
  assert.equal(
    runtimeTable('delivery_aliases').find((alias) => alias.id === 2).displayLabel,
    'Oma',
  );
  assert.equal(runtimeSdkState().sentMessages.length, 0);
});

test('operator alias delete removes a non-member alias and notifies active household members', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  const result = await operatorAlias({ action: 'delete', ...base, alias: 'Oma' });

  assert.deepEqual(result, { outcome: 'alias_removed', householdDeactivated: false });
  assert.deepEqual(runtimeTable('delivery_aliases').map((alias) => alias.id), [1, 3, 4]);
  assert.deepEqual(notifyRecipients(), [100, 400]);
  assert.ok(runtimeSdkState().sentMessages.every((message) => message.text.includes('Oma')));
});

test('operator alias delete on a member-backed alias revokes the member', async () => {
  resetRuntimeDb(tables({
    invitations: [{
      id: 9,
      householdId: 10,
      apartmentId: 1,
      requestId: 'delegated:digest',
      tokenDigest: 'digest',
      purpose: 'delegated',
      issuerMemberId: 1,
      expiresAt: new Date('2026-06-02T00:00:00.000Z'),
      consumedAt: null,
      revokedAt: null,
      createdAt: new Date('2026-06-01T00:00:00.000Z'),
    }],
  }));
  resetRuntimeSdk();

  const result = await operatorAlias({ action: 'delete', ...base, alias: 'Ada' });

  assert.deepEqual(result, { outcome: 'revoked', householdDeactivated: false });
  assert.equal(runtimeTable('members').find((member) => member.id === 1).status, 'revoked');
  assert.equal(runtimeTable('delivery_aliases').some((alias) => alias.id === 1), false);
  assert.ok(runtimeTable('invitations').find((invitation) => invitation.id === 9).revokedAt instanceof Date);
  assert.deepEqual(notifyRecipients(), [400]);
  assert.ok(runtimeSdkState().sentMessages[0].text.includes('removed'));
});

test('operator alias delete on a last member-backed alias revokes and deactivates the household', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  const result = await operatorAlias({
    action: 'delete',
    buildingKey: 'pilot-building',
    apartmentKey: 'apt-02',
    alias: 'Oma',
  });

  assert.deepEqual(result, { outcome: 'revoked_deactivated', householdDeactivated: true });
  assert.equal(runtimeTable('members').find((member) => member.id === 4).status, 'revoked');
  assert.equal(runtimeTable('delivery_aliases').some((alias) => alias.id === 4), false);
});

test('operator alias delete rejects an unknown alias', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  await assert.rejects(
    operatorAlias({ action: 'delete', ...base, alias: 'Missing' }),
    (error) => error.code === 'ALIAS_NOT_FOUND',
  );
  assert.equal(runtimeTable('delivery_aliases').length, 4);
  assert.equal(runtimeSdkState().sentMessages.length, 0);
});
