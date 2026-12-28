import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import {
  resetRuntimeDb,
  runtimeTable,
} from './helpers/runtimeSdkDb.js';
import { resetRuntimeSdk, runtimeSdkState } from './helpers/runtimeSdk.js';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'sdk') {
      return { url: new URL('./helpers/runtimeSdk.js', import.meta.url).href, shortCircuit: true };
    }
    if (specifier === 'sdk/db') {
      return { url: new URL('./helpers/runtimeSdkDb.js', import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { default: handleMessage } = await import('../tgcloud/handlers/message.js');
const { default: handleCallbackQuery } = await import('../tgcloud/handlers/callback_query.js');

const NOW = new Date('2026-12-28T12:00:00.000Z');
let nextUpdateId = 1000;

function updateContext() {
  nextUpdateId += 1;
  return { update: { update_id: nextUpdateId } };
}

function adminTables(overrides = {}) {
  return {
    buildings: [{ id: 1, provisioningKey: 'pilot-building', status: 'active' }],
    apartments: [{
      id: 1,
      buildingId: 1,
      provisioningKey: 'apt-01',
      floor: '1',
      addressLabel: 'Example flat',
      addressLabels: null,
      planBlob: null,
      planFileId: null,
      status: 'active',
    }],
    households: [{ id: 10, buildingId: 1, apartmentId: 1, status: 'active' }],
    members: [],
    deliveryAliases: [],
    invitations: [],
    state_entries: [],
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      organizerTelegramUsername: 'Organizer_1',
      ownerTelegramUserId: 900,
      updatedAt: NOW,
    }],
    privacy_policy_settings: [{
      id: 1,
      privacyPolicyUrl: 'https://example.test/privacy',
      updatedAt: NOW,
    }],
    ...overrides,
  };
}

function adminMessage(text, userId = 900) {
  return {
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'en' },
    text,
  };
}

function adminCallback(data, userId = 900) {
  return {
    id: `cb-${nextUpdateId}`,
    from: { id: userId, language_code: 'en' },
    data,
    message: { message_id: 50, chat: { id: userId, type: 'private' }, text: 'admin' },
  };
}

function lastEditedText() {
  return runtimeSdkState().editedMessages.at(-1)?.text ?? '';
}

test('non-owner /admin and adm callbacks are ignored for admin access', async () => {
  resetRuntimeDb(adminTables());
  resetRuntimeSdk();

  const reply = await handleMessage(adminMessage('/admin', 901), updateContext());
  assert.equal(reply?.text, "I didn't get that. Use the menu.");
  assert.equal(runtimeSdkState().sentMessages.length, 1);

  resetRuntimeSdk();
  await handleCallbackQuery(adminCallback('adm:settings', 901), updateContext());
  assert.equal(runtimeSdkState().editedMessages.length, 0);
  assert.equal(
    runtimeTable('state_entries').some((row) => row.key.startsWith('admin:')),
    false,
  );
});

test('owner /admin previews the admin home menu without sending outbound messages', async () => {
  resetRuntimeDb(adminTables());
  resetRuntimeSdk();

  const reply = await handleMessage(adminMessage('/admin'), {});
  assert.equal(reply.text, 'Admin');
  assert.equal(reply.reply_markup.inline_keyboard[0][0].callback_data, 'adm:settings');
  assert.equal(runtimeSdkState().sentMessages.length, 0);
});

test('owner updates organizer contact through the settings wizard', async () => {
  resetRuntimeDb(adminTables());
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:settings'), updateContext());
  assert.match(lastEditedText(), /Organizer contact: Organizer, organizer@example\.test/);

  await handleCallbackQuery(adminCallback('adm:sfield:1'), updateContext());
  assert.match(lastEditedText(), /Send the organizer contact/);

  const reply = await handleMessage(adminMessage('New contact, new@example.test'), updateContext());
  assert.match(reply.text, /Organizer contact: New contact, new@example\.test/);
  assert.equal(runtimeTable('operator_settings')[0].organizerContact, 'New contact, new@example.test');
  assert.equal(
    runtimeTable('state_entries').some((row) => row.key === 'admin:900'),
    false,
  );
});

test('settings wizard keeps the step open on invalid privacy URL', async () => {
  resetRuntimeDb(adminTables());
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:sfield:2'), updateContext());
  const failed = await handleMessage(adminMessage('http://not-https.example'), updateContext());
  assert.match(failed.text, /That value is not valid/);
  assert.equal(
    runtimeTable('operator_settings')[0].organizerContact,
    'Organizer, organizer@example.test',
  );
  assert.ok(runtimeTable('state_entries').some((row) => row.key === 'admin:900'));

  const succeeded = await handleMessage(adminMessage('https://example.test/new-policy'), updateContext());
  assert.match(succeeded.text, /Privacy URL: https:\/\/example\.test\/new-policy/);
});

test('owner provisions a building and apartment through the wizard', async () => {
  resetRuntimeDb({
    ...adminTables(),
    buildings: [],
    apartments: [],
    households: [],
  });
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:provision'), updateContext());
  await handleMessage(adminMessage('pilot-building'), updateContext());
  await handleMessage(adminMessage('apt-01'), updateContext());
  await handleMessage(adminMessage('1'), updateContext());
  await handleMessage(adminMessage('Example flat'), updateContext());
  const draft = await handleMessage(adminMessage('de=Wohnung 1; en=Flat 1'), updateContext());
  assert.match(draft.text, /Provisioning draft/);

  await handleCallbackQuery(adminCallback('adm:provreview'), updateContext());
  assert.match(lastEditedText(), /Provision pilot-building with 1 apartment/);
  await handleCallbackQuery(adminCallback('adm:provconfirm'), updateContext());

  assert.equal(runtimeTable('buildings').length, 1);
  assert.equal(runtimeTable('apartments').length, 1);
  assert.deepEqual(runtimeTable('apartments')[0].addressLabels, {
    de: 'Wohnung 1',
    en: 'Flat 1',
  });
  assert.match(lastEditedText(), /created 1 building\(s\), 1 flat\(s\)/);
});

test('owner provisioning wizard stores admin state after the building key', async () => {
  resetRuntimeDb(adminTables({ state_entries: [] }));
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:provision'), updateContext());
  await handleMessage(adminMessage('building-key'), updateContext());
  assert.ok(runtimeTable('state_entries').some((row) => row.key === 'admin:900'));
});

test('cancel returns admin home and leaves resident awaiting state untouched', async () => {
  resetRuntimeDb(adminTables());
  runtimeTable('state_entries').push({
    id: 1,
    key: 'awaiting:900',
    value: { state: 'search' },
    expiresAt: new Date(NOW.getTime() + 3600000),
  });
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:provision'), updateContext());
  await handleMessage(adminMessage('building-key'), updateContext());
  const reply = await handleMessage(adminMessage('/cancel'), updateContext());

  assert.equal(reply.text, 'Admin');
  const keys = runtimeTable('state_entries').map((row) => row.key);
  assert.ok(keys.includes('awaiting:900'));
  assert.equal(keys.includes('admin:900'), false);
});
