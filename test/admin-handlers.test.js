import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import {
  resetRuntimeDb as resetRuntimeDbRaw,
  runtimeTable as runtimeTableRaw,
} from './helpers/runtimeSdkDb.js';
import { resetRuntimeSdk, runtimeSdkState } from './helpers/runtimeSdk.js';

function normalizeAdminTables(tables) {
  if (!tables || !Object.hasOwn(tables, 'deliveryAliases')) return tables;
  const { deliveryAliases, ...rest } = tables;
  return { ...rest, delivery_aliases: deliveryAliases };
}

function resetRuntimeDb(tables = {}) {
  return resetRuntimeDbRaw(normalizeAdminTables(tables));
}

function runtimeTable(name) {
  return runtimeTableRaw(name === 'deliveryAliases' ? 'delivery_aliases' : name);
}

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
    provisioning_drafts: [],
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      organizerTelegramUsername: 'Organizer_1',
      organizerTelegramUserId: 900,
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

test('non-organizer /admin and adm callbacks are ignored for admin access', async () => {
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

test('organizer /admin previews the admin home menu without sending outbound messages', async () => {
  resetRuntimeDb(adminTables());
  resetRuntimeSdk();

  const reply = await handleMessage(adminMessage('/admin'), {});
  assert.equal(reply.text, 'Admin');
  assert.equal(reply.reply_markup.inline_keyboard[0][0].callback_data, 'adm:settings');
  assert.equal(runtimeSdkState().sentMessages.length, 0);
});

test('organizer updates organizer contact through the settings wizard', async () => {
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

test('organizer provisions a building and apartment through the wizard', async () => {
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
  assert.equal(runtimeTable('provisioning_drafts').length, 1);
  await handleCallbackQuery(adminCallback('adm:provconfirm'), updateContext());

  assert.equal(runtimeTable('buildings').length, 1);
  assert.equal(runtimeTable('apartments').length, 1);
  assert.deepEqual(runtimeTable('apartments')[0].addressLabels, {
    de: 'Wohnung 1',
    en: 'Flat 1',
  });
  assert.equal(runtimeTable('provisioning_drafts').length, 0);
  assert.match(lastEditedText(), /created 1 building\(s\), 1 flat\(s\)/);
});

test('provisioning draft survives an expired admin session and resumes from the saved list', async () => {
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
  await handleMessage(adminMessage('skip'), updateContext());
  assert.equal(runtimeTable('provisioning_drafts').length, 1);

  const stateRow = runtimeTable('state_entries').find((row) => row.key === 'admin:900');
  stateRow.expiresAt = new Date(0);
  resetRuntimeSdk();

  await handleCallbackQuery(adminCallback('adm:provision'), updateContext());
  assert.match(lastEditedText(), /Provisioning draft/);
  assert.match(lastEditedText(), /apt-01 \/ floor 1 \/ Example flat/);
  const state = runtimeTable('state_entries').find((row) => row.key === 'admin:900')?.value;
  assert.equal(state.step, 'provision_draft');
  assert.equal(state.draft.apartments.length, 1);
});

test('Back from adding another apartment returns to the saved draft screen', async () => {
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
  await handleMessage(adminMessage('skip'), updateContext());
  await handleCallbackQuery(adminCallback('adm:provadd'), updateContext());
  assert.match(lastEditedText(), /Send the apartment key/);
  await handleCallbackQuery(adminCallback('adm:back'), updateContext());

  assert.match(lastEditedText(), /Provisioning draft/);
  assert.match(lastEditedText(), /apt-01 \/ floor 1 \/ Example flat/);
  const state = runtimeTable('state_entries').find((row) => row.key === 'admin:900')?.value;
  assert.equal(state.step, 'provision_draft');
});

test('failed provisioning keeps the durable draft for correction or discard', async () => {
  resetRuntimeDb({
    ...adminTables(),
    buildings: [{ id: 1, provisioningKey: 'pilot-building', status: 'active' }],
    apartments: [{
      id: 1,
      buildingId: 1,
      provisioningKey: 'apt-01',
      floor: '1',
      addressLabel: 'Existing flat',
      addressLabels: null,
      status: 'active',
    }],
    households: [],
  });
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:provision'), updateContext());
  await handleMessage(adminMessage('pilot-building'), updateContext());
  await handleMessage(adminMessage('apt-01'), updateContext());
  await handleMessage(adminMessage('1'), updateContext());
  await handleMessage(adminMessage('Changed flat'), updateContext());
  await handleMessage(adminMessage('skip'), updateContext());
  await handleCallbackQuery(adminCallback('adm:provreview'), updateContext());
  await handleCallbackQuery(adminCallback('adm:provconfirm'), updateContext());

  assert.match(lastEditedText(), /Provisioning conflicts with existing immutable data/);
  assert.equal(runtimeTable('provisioning_drafts').length, 1);
  assert.equal(runtimeTable('provisioning_drafts')[0].apartments.length, 1);
});

test('cancelling a non-empty provisioning draft requires confirmation and discarding removes it', async () => {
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
  await handleMessage(adminMessage('skip'), updateContext());

  await handleCallbackQuery(adminCallback('adm:cancel'), updateContext());
  assert.match(lastEditedText(), /Discard provisioning draft/);
  assert.equal(runtimeTable('provisioning_drafts').length, 1);

  await handleCallbackQuery(adminCallback('adm:provkeep'), updateContext());
  assert.match(lastEditedText(), /Provisioning draft/);
  assert.equal(runtimeTable('provisioning_drafts').length, 1);

  await handleCallbackQuery(adminCallback('adm:cancel'), updateContext());
  await handleCallbackQuery(adminCallback('adm:provdiscard'), updateContext());
  assert.equal(lastEditedText(), 'Admin');
  assert.equal(runtimeTable('provisioning_drafts').length, 0);
});

test('/cancel asks before discarding a non-empty provisioning draft', async () => {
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
  await handleMessage(adminMessage('skip'), updateContext());

  const reply = await handleMessage(adminMessage('/cancel'), updateContext());
  assert.match(reply.text, /Discard provisioning draft/);
  assert.equal(runtimeTable('provisioning_drafts').length, 1);
});

test('organizer provisioning wizard stores admin state after the building key', async () => {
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
    expiresAt: new Date(Date.now() + 3600000),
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

test('organizer issues invitations and receives printable blocks only in the organizer chat', async () => {
  resetRuntimeDb({ ...adminTables(), households: [], invitations: [] });
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:invite'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:invdone'), updateContext());
  assert.match(lastEditedText(), /Issue apartment invitations/);
  await handleCallbackQuery(adminCallback('adm:invissue'), updateContext());

  assert.equal(runtimeTable('invitations').length, 1);
  assert.equal(runtimeTable('households').length, 1);
  assert.equal(runtimeTable('households')[0].status, 'pending');
  assert.ok(runtimeSdkState().sentMessages.some((message) => message.text.includes('PAKETPING_INVITATION_V1')));
  assert.match(lastEditedText(), /Issued|issued/);
});

test('invitation flow reports missing settings and keeps the organizer on an error screen', async () => {
  resetRuntimeDb({
    ...adminTables(),
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer',
      organizerTelegramUserId: 900,
      updatedAt: NOW,
    }],
    households: [],
    invitations: [],
  });
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:invite'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:invdone'), updateContext());
  await handleCallbackQuery(adminCallback('adm:invissue'), updateContext());

  assert.match(lastEditedText(), /Organizer username is not configured/);
  assert.doesNotMatch(lastEditedText(), /Send the value again/);
  const callbacks = runtimeSdkState().editedMessages.at(-1).reply_markup.inline_keyboard
    .flat()
    .map((button) => button.callback_data);
  assert.deepEqual(callbacks, ['adm:back', 'adm:cancel']);
  assert.equal(runtimeTable('invitations').length, 0);
});

test('organizer stores a floor plan photo through the plan wizard', async () => {
  resetRuntimeDb(adminTables());
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:plan'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  assert.match(lastEditedText(), /Send the floor plan photo/);

  const photo = {
    chat: { id: 900, type: 'private' },
    from: { id: 900, language_code: 'en' },
    photo: [
      { file_id: 'small-id', file_unique_id: 'u1', width: 90, height: 90, file_size: 100 },
      { file_id: 'selected-id', file_unique_id: 'u2', width: 800, height: 600, file_size: 900 },
    ],
  };
  const reply = await handleMessage(photo, updateContext());
  assert.match(reply.text, /Floor plan stored/);
  assert.deepEqual([...runtimeTable('apartments')[0].planBlob], [1, 2, 3]);
});

test('organizer photo without an active plan wizard still returns the file id', async () => {
  resetRuntimeDb(adminTables());
  resetRuntimeSdk();
  const photo = {
    chat: { id: 900, type: 'private' },
    from: { id: 900, language_code: 'en' },
    photo: [{ file_id: 'selected-id', file_unique_id: 'u2', width: 800, height: 600 }],
  };
  const reply = await handleMessage(photo, updateContext());
  assert.equal(reply.text, 'selected-id');
});

test('organizer revokes a member-backed alias through confirmation', async () => {
  resetRuntimeDb(adminTables({
    members: [{
      id: 5,
      telegramUserId: 501,
      privateChatId: 501,
      householdId: 10,
      buildingId: 1,
      status: 'active',
      language: 'de',
      notificationsPausedAt: null,
    }],
    deliveryAliases: [{
      id: 7,
      householdId: 10,
      apartmentId: 1,
      memberId: 5,
      displayLabel: 'Ada',
      normalizedSearchLabel: 'ada',
    }],
  }));
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:revoke'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:al:7'), updateContext());
  assert.match(lastEditedText(), /Confirm revocation/);
  await handleCallbackQuery(adminCallback('adm:revconfirm'), updateContext());

  assert.equal(runtimeTable('members')[0].status, 'revoked');
  assert.equal(runtimeTable('deliveryAliases').length, 0);
  assert.match(lastEditedText(), /Member revoked/);
});

test('organizer lists, creates, and deletes a non-Telegram alias', async () => {
  resetRuntimeDb(adminTables());
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:aliaslist'), updateContext());
  assert.match(lastEditedText(), /No aliases/);

  await handleCallbackQuery(adminCallback('adm:aliascreate'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  assert.match(lastEditedText(), /Send the target household ID/);
  assert.match(lastEditedText(), /Household 10 \(active\)/);
  await handleMessage(adminMessage('10'), updateContext());
  await handleMessage(adminMessage('Oma'), updateContext());
  await handleCallbackQuery(adminCallback('adm:aliasconfirm'), updateContext());
  assert.equal(runtimeTable('deliveryAliases').length, 1);
  assert.equal(runtimeTable('deliveryAliases')[0].displayLabel, 'Oma');

  await handleCallbackQuery(adminCallback('adm:aliasdelete'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:al:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:aliasconfirm'), updateContext());
  assert.equal(runtimeTable('deliveryAliases').length, 0);
});

test('plan Back from apartment picker returns to the building picker and reset state', async () => {
  resetRuntimeDb(adminTables());
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:plan'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  assert.match(lastEditedText(), /Choose an apartment for the floor plan/);
  await handleCallbackQuery(adminCallback('adm:back'), updateContext());

  assert.match(lastEditedText(), /Choose a building for the floor plan/);
  const callbacks = runtimeSdkState().editedMessages.at(-1).reply_markup.inline_keyboard
    .flat()
    .map((button) => button.callback_data);
  assert.ok(callbacks.includes('adm:bld:1'));
  assert.equal(callbacks.includes('adm:apt:1'), false);
  const state = runtimeTable('state_entries').find((row) => row.key === 'admin:900')?.value;
  assert.equal(state.step, 'plan_pick_building');
  assert.equal(state.draft.buildingId, null);

  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  assert.match(lastEditedText(), /Send the floor plan photo/);
});

test('stale alias confirmation during revoke flow is ignored and preserves the revoke draft', async () => {
  resetRuntimeDb(adminTables({
    deliveryAliases: [{
      id: 7,
      householdId: 10,
      apartmentId: 1,
      memberId: null,
      displayLabel: 'Oma',
      normalizedSearchLabel: 'oma',
    }],
  }));
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:revoke'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:al:7'), updateContext());
  assert.match(lastEditedText(), /Confirm revocation/);

  await handleCallbackQuery(adminCallback('adm:aliasconfirm'), updateContext());
  assert.equal(runtimeTable('deliveryAliases').length, 1);
  const state = runtimeTable('state_entries').find((row) => row.key === 'admin:900')?.value;
  assert.equal(state.flow, 'revoke');
  assert.equal(state.step, 'revoke_confirm');

  await handleCallbackQuery(adminCallback('adm:revconfirm'), updateContext());
  assert.equal(runtimeTable('deliveryAliases').length, 0);
  assert.match(lastEditedText(), /Alias removed/);
});

test('stale revoke confirmation during alias delete flow is ignored and preserves the alias draft', async () => {
  resetRuntimeDb(adminTables({
    deliveryAliases: [{
      id: 7,
      householdId: 10,
      apartmentId: 1,
      memberId: null,
      displayLabel: 'Oma',
      normalizedSearchLabel: 'oma',
    }],
  }));
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:aliasdelete'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:al:7'), updateContext());
  assert.match(lastEditedText(), /Confirm alias deletion/);

  await handleCallbackQuery(adminCallback('adm:revconfirm'), updateContext());
  assert.equal(runtimeTable('deliveryAliases').length, 1);
  const state = runtimeTable('state_entries').find((row) => row.key === 'admin:900')?.value;
  assert.equal(state.flow, 'alias');
  assert.equal(state.step, 'alias_confirm');

  await handleCallbackQuery(adminCallback('adm:aliasconfirm'), updateContext());
  assert.equal(runtimeTable('deliveryAliases').length, 0);
  assert.match(lastEditedText(), /Alias operation result: alias_removed/);
});

function apartmentRow(id, key) {
  return {
    id,
    buildingId: 1,
    provisioningKey: key,
    floor: String(id),
    addressLabel: `Flat ${id}`,
    addressLabels: null,
    planBlob: null,
    planFileId: null,
    status: 'active',
  };
}

test('resident /menu clears admin wizard state so later text is not captured', async () => {
  resetRuntimeDb(adminTables({
    households: [{ id: 10, buildingId: 1, apartmentId: 1, status: 'active' }],
    members: [{
      id: 5,
      telegramUserId: 900,
      privateChatId: 900,
      householdId: 10,
      buildingId: 1,
      status: 'active',
      language: 'en',
      notificationsPausedAt: null,
    }],
  }));
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:sfield:1'), updateContext());
  assert.ok(runtimeTable('state_entries').some((row) => row.key === 'admin:900'));

  const menuReply = await handleMessage(adminMessage('/menu'), updateContext());
  assert.ok(menuReply.text);
  assert.equal(
    runtimeTable('state_entries').some((row) => row.key === 'admin:900'),
    false,
  );

  const textReply = await handleMessage(adminMessage('Not an organizer contact'), updateContext());
  assert.doesNotMatch(textReply.text, /Organizer contact:|Send the organizer contact|Settings saved/);
  assert.equal(
    runtimeTable('operator_settings')[0].organizerContact,
    'Organizer, organizer@example.test',
  );
});

test('resident callback clears admin wizard state', async () => {
  resetRuntimeDb(adminTables({
    households: [{ id: 10, buildingId: 1, apartmentId: 1, status: 'active' }],
    members: [{
      id: 5,
      telegramUserId: 900,
      privateChatId: 900,
      householdId: 10,
      buildingId: 1,
      status: 'active',
      language: 'en',
      notificationsPausedAt: null,
    }],
  }));
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:sfield:1'), updateContext());
  assert.ok(runtimeTable('state_entries').some((row) => row.key === 'admin:900'));
  await handleCallbackQuery(adminCallback('menu:main'), updateContext());

  assert.equal(
    runtimeTable('state_entries').some((row) => row.key === 'admin:900'),
    false,
  );
  assert.ok(runtimeSdkState().editedMessages.at(-1).text.length > 0);
});

test('cross-apartment stale adm:al callback is rejected and keeps revoke picker state', async () => {
  resetRuntimeDb(adminTables({
    apartments: [apartmentRow(1, 'apt-01'), apartmentRow(2, 'apt-02')],
    households: [
      { id: 10, buildingId: 1, apartmentId: 1, status: 'active' },
      { id: 11, buildingId: 1, apartmentId: 2, status: 'active' },
    ],
    deliveryAliases: [
      {
        id: 7,
        householdId: 10,
        apartmentId: 1,
        memberId: null,
        displayLabel: 'Oma',
        normalizedSearchLabel: 'oma',
      },
      {
        id: 8,
        householdId: 11,
        apartmentId: 2,
        memberId: null,
        displayLabel: 'Ada',
        normalizedSearchLabel: 'ada',
      },
    ],
  }));
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:revoke'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  assert.match(lastEditedText(), /Choose the alias to revoke/);

  await handleCallbackQuery(adminCallback('adm:al:8'), updateContext());
  assert.doesNotMatch(lastEditedText(), /Confirm revocation/);
  let state = runtimeTable('state_entries').find((row) => row.key === 'admin:900')?.value;
  assert.equal(state.flow, 'revoke');
  assert.equal(state.step, 'revoke_pick_alias');
  assert.equal(state.draft.aliasRow, null);

  await handleCallbackQuery(adminCallback('adm:al:7'), updateContext());
  assert.match(lastEditedText(), /Confirm revocation/);
  state = runtimeTable('state_entries').find((row) => row.key === 'admin:900')?.value;
  assert.equal(state.step, 'revoke_confirm');
});

test('stale adm:al callback during alias create does not open delete confirmation', async () => {
  resetRuntimeDb(adminTables({
    deliveryAliases: [{
      id: 7,
      householdId: 10,
      apartmentId: 1,
      memberId: null,
      displayLabel: 'Oma',
      normalizedSearchLabel: 'oma',
    }],
  }));
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:aliascreate'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:al:7'), updateContext());

  assert.doesNotMatch(lastEditedText(), /Confirm alias deletion/);
  const state = runtimeTable('state_entries').find((row) => row.key === 'admin:900')?.value;
  assert.equal(state.flow, 'alias');
  assert.equal(state.step, 'alias_create_household');
});

test('admin invitation sends partial printables before showing household limit error', async () => {
  const households = Array.from({ length: 20 }, (_, index) => ({
    id: index + 1,
    buildingId: 1,
    apartmentId: 2,
    status: 'active',
  }));
  resetRuntimeDb(adminTables({
    apartments: [apartmentRow(1, 'apt-01'), apartmentRow(2, 'apt-02')],
    households,
    invitations: [],
  }));
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:invite'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:2'), updateContext());
  await handleCallbackQuery(adminCallback('adm:invdone'), updateContext());
  await handleCallbackQuery(adminCallback('adm:invissue'), updateContext());

  assert.equal(runtimeTable('invitations').length, 1);
  assert.ok(runtimeSdkState().sentMessages.some((message) => message.text.includes('PAKETPING_INVITATION_V1')));
  assert.match(lastEditedText(), /Household limit reached/);
  assert.doesNotMatch(lastEditedText(), /Send the value again/);
  const callbacks = runtimeSdkState().editedMessages.at(-1).reply_markup.inline_keyboard
    .flat()
    .map((button) => button.callback_data);
  assert.deepEqual(callbacks, ['adm:back', 'adm:cancel']);
});

test('unexpected admin callback failure clears state and returns to admin home', async () => {
  resetRuntimeDb(adminTables({
    state_entries: [{
      id: 1,
      key: 'admin:900',
      value: {
        flow: 'alias',
        step: 'alias_confirm',
        draft: { intent: 'rename', buildingKey: 'pilot-building', apartmentKey: 'apt-01' },
      },
      expiresAt: new Date(Date.now() + 3600000),
    }],
  }));
  resetRuntimeSdk();

  await handleCallbackQuery(adminCallback('adm:aliasconfirm'), updateContext());

  assert.equal(
    runtimeTable('state_entries').some((row) => row.key === 'admin:900'),
    false,
  );
  assert.match(lastEditedText(), /The operation failed\. Try again\./);
  assert.match(lastEditedText(), /Admin/);
});

test('alias list and alias picker cap at 30 rows with an explicit count', async () => {
  const deliveryAliases = Array.from({ length: 31 }, (_, index) => ({
    id: index + 1,
    householdId: 10,
    apartmentId: 1,
    memberId: null,
    displayLabel: `Alias ${index + 1}`,
    normalizedSearchLabel: `alias-${index + 1}`,
  }));
  resetRuntimeDb(adminTables({ deliveryAliases }));
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:aliaslist'), updateContext());
  assert.match(lastEditedText(), /Showing 30 of 31 aliases/);

  await handleCallbackQuery(adminCallback('adm:aliasdelete'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  await handleCallbackQuery(adminCallback('adm:apt:1'), updateContext());
  assert.match(lastEditedText(), /Showing 30 of 31 aliases/);
  const aliasButtons = runtimeSdkState().editedMessages.at(-1).reply_markup.inline_keyboard
    .flat()
    .filter((button) => button.callback_data.startsWith('adm:al:'));
  assert.equal(aliasButtons.length, 30);
});

test('invite apartment picker caps at 30 rows with an explicit count', async () => {
  const apartments = Array.from({ length: 31 }, (_, index) => apartmentRow(index + 1, `apt-${index + 1}`));
  resetRuntimeDb(adminTables({ apartments }));
  resetRuntimeSdk();

  await handleMessage(adminMessage('/admin'), updateContext());
  await handleCallbackQuery(adminCallback('adm:invite'), updateContext());
  await handleCallbackQuery(adminCallback('adm:bld:1'), updateContext());
  assert.match(lastEditedText(), /Showing 30 of 31 apartments/);
  const apartmentButtons = runtimeSdkState().editedMessages.at(-1).reply_markup.inline_keyboard
    .flat()
    .filter((button) => button.callback_data.startsWith('adm:apt:'));
  assert.equal(apartmentButtons.length, 30);
});
