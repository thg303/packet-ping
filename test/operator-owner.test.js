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

const { default: operatorOwner } = await import('../tgcloud/tasks/operatorOwner.js');
const {
  getOrganizerContact,
  getOrganizerTelegramUsername,
  getOwnerTelegramUserId,
} = await import('../tgcloud/lib/store/operatorSettings.js');
const { filterWipeTables } = await import('../tgcloud/tasks/operatorWipe.js');

test('operator configures and updates the owner Telegram user id', async () => {
  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });

  assert.deepEqual(await operatorOwner({ ownerTelegramUserId: 7001 }), { configured: true });
  assert.equal(await getOwnerTelegramUserId(), 7001);
  assert.equal(
    runtimeTable('operator_settings')[0].organizerContact,
    'Organizer, organizer@example.test',
  );

  assert.deepEqual(await operatorOwner({ ownerTelegramUserId: 7002 }), { configured: true });
  assert.equal(await getOwnerTelegramUserId(), 7002);
});

test('operator configures and updates the organizer Telegram username without touching other settings', async () => {
  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      ownerTelegramUserId: 7001,
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });

  assert.deepEqual(
    await operatorOwner({ organizerTelegramUsername: '  @Organizer_1  ' }),
    { configured: true },
  );
  assert.equal(await getOrganizerTelegramUsername(), 'Organizer_1');
  assert.equal(await getOwnerTelegramUserId(), 7001);
  assert.equal(
    runtimeTable('operator_settings')[0].organizerContact,
    'Organizer, organizer@example.test',
  );

  assert.deepEqual(
    await operatorOwner({
      ownerTelegramUserId: 7002,
      organizerTelegramUsername: 'Organizer_2',
    }),
    { configured: true },
  );
  assert.equal(await getOrganizerTelegramUsername(), 'Organizer_2');
  assert.equal(await getOwnerTelegramUserId(), 7002);
});

test('operator rejects invalid organizer usernames and empty updates without changing stored values', async () => {
  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      ownerTelegramUserId: 7001,
      organizerTelegramUsername: 'Organizer_1',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });

  for (const organizerTelegramUsername of [
    '',
    '   ',
    '@',
    '@abc',
    '@abcde-',
    '@abcde.',
    'abcde fghij',
    'organizer\nline',
    'x'.repeat(33),
    42,
    null,
  ]) {
    await assert.rejects(
      operatorOwner({ organizerTelegramUsername }),
      (error) => error.code === 'INVALID_INPUT' && error.field === 'organizerTelegramUsername',
      String(organizerTelegramUsername),
    );
  }
  await assert.rejects(
    operatorOwner({}),
    (error) => error.code === 'INVALID_INPUT' && error.field === 'input',
  );

  assert.equal(await getOrganizerTelegramUsername(), 'Organizer_1');
  assert.equal(await getOwnerTelegramUserId(), 7001);
});

test('operator configures the owner before an organizer contact exists', async () => {
  resetRuntimeDb({ operator_settings: [] });

  await operatorOwner({ ownerTelegramUserId: 7001 });

  assert.equal(await getOwnerTelegramUserId(), 7001);
  assert.equal(await getOrganizerContact(), null);
});

test('operator rejects invalid owner ids without changing the stored value', async () => {
  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      ownerTelegramUserId: 7001,
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });

  for (const ownerTelegramUserId of [0, -1, 1.5, '7001', null, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(
      operatorOwner({ ownerTelegramUserId }),
      (error) => error.code === 'INVALID_INPUT' && error.field === 'ownerTelegramUserId',
      String(ownerTelegramUserId),
    );
  }
  await assert.rejects(
    operatorOwner({ ownerTelegramUserId: 7002, extra: true }),
    (error) => error.code === 'INVALID_INPUT' && error.field === 'extra',
  );

  assert.equal(await getOwnerTelegramUserId(), 7001);
});

test('reads null owner and organizer settings when none are configured', async () => {
  resetRuntimeDb({ operator_settings: [] });
  assert.equal(await getOwnerTelegramUserId(), null);
  assert.equal(await getOrganizerTelegramUsername(), null);
  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer',
      organizerTelegramUsername: 'not a username',
      updatedAt: new Date(),
    }],
  });
  assert.equal(await getOwnerTelegramUserId(), null);
  assert.equal(await getOrganizerTelegramUsername(), null);
});

test('owner setting lives in the settings table preserved by keepSettings', () => {
  assert.deepEqual(filterWipeTables(['buildings', 'operator_settings'], true), ['buildings']);
  assert.deepEqual(filterWipeTables(['buildings', 'operator_settings'], false), [
    'buildings',
    'operator_settings',
  ]);
});
