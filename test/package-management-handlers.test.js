import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import {
  queueRawRunResult,
  resetRuntimeDb,
  runtimeDbCalls,
  runtimeTable,
} from './helpers/runtimeSdkDb.js';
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

const { default: handleMessage } = await import('../tgcloud/handlers/message.js');
const { default: handleCallbackQuery } = await import('../tgcloud/handlers/callback_query.js');

const holder = {
  id: 1,
  telegramUserId: 10,
  privateChatId: 10,
  householdId: 20,
  buildingId: 5,
  status: 'active',
  language: 'en',
  notificationsPausedAt: null,
};
const recipientMember = {
  ...holder,
  id: 2,
  telegramUserId: 20,
  privateChatId: 20,
  householdId: 30,
};
const otherRecipientMember = {
  ...holder,
  id: 3,
  telegramUserId: 30,
  privateChatId: 30,
  householdId: 40,
};

function fixture({ packages = null } = {}) {
  return {
    members: [holder, recipientMember, otherRecipientMember],
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 5, apartmentId: 2, status: 'active' },
      { id: 40, buildingId: 5, apartmentId: 3, status: 'active' },
    ],
    apartments: [
      { id: 1, buildingId: 5, floor: '1', addressLabel: 'Flat 1', status: 'active' },
      { id: 2, buildingId: 5, floor: '2', addressLabel: 'Flat 2', status: 'active' },
      { id: 3, buildingId: 5, floor: '3', addressLabel: 'Flat 3', status: 'active' },
    ],
    delivery_aliases: [
      { id: 4, householdId: 20, apartmentId: 1, memberId: 1, displayLabel: 'Owner', normalizedSearchLabel: 'owner' },
      { id: 5, householdId: 30, apartmentId: 2, memberId: 2, displayLabel: 'Ada', normalizedSearchLabel: 'ada' },
      { id: 6, householdId: 40, apartmentId: 3, memberId: null, displayLabel: 'Bo', normalizedSearchLabel: 'bo' },
    ],
    pickup_preferences: [{
      id: 1,
      householdId: 20,
      timesText: 'Evenings',
      noteText: 'Ring twice',
      updatedAt: new Date('2026-06-01T10:00:00.000Z'),
    }],
    package_notifications: [],
    packages: packages ?? [
      {
        id: 7,
        buildingId: 5,
        holdingHouseholdId: 20,
        recipientHouseholdId: 30,
        recipientAliasId: 5,
        recipientLabel: 'Ada',
        status: 'waiting',
        createdAt: new Date('2026-06-01T10:00:00.000Z'),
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
        createdAt: new Date('2026-06-01T09:00:00.000Z'),
        pickedUpAt: new Date('2026-06-01T11:00:00.000Z'),
        cancelledAt: null,
      },
      {
        id: 11,
        buildingId: 5,
        holdingHouseholdId: 30,
        recipientHouseholdId: 20,
        recipientAliasId: 4,
        recipientLabel: 'Owner',
        status: 'waiting',
        createdAt: new Date('2026-06-01T11:00:00.000Z'),
        pickedUpAt: null,
        cancelledAt: null,
      },
    ],
    state_entries: [],
  };
}

function callback(data, userId = 10, messageId = 70) {
  return {
    id: `cb-${data}`,
    from: { id: userId, language_code: 'en' },
    data,
    message: { message_id: messageId, chat: { id: userId, type: 'private' }, text: 'screen' },
  };
}

test('packages hub renders the package destinations and back to menu', async () => {
  resetRuntimeDb(fixture());
  resetRuntimeSdk();

  await handleCallbackQuery(callback('pkg:home'), { update: { update_id: 799 } });

  const edited = runtimeSdkState().editedMessages.at(-1);
  assert.equal(edited.text, '<b>My packages</b>');
  assert.deepEqual(edited.reply_markup.inline_keyboard, [
    [
      { text: '📬 Packages for me', callback_data: 'pkg:mine' },
      { text: '📤 Held by me', callback_data: 'pkg:held:1' },
    ],
    [{ text: '📜 History', callback_data: 'hist:open' }],
    [{ text: '⬅️ Back', callback_data: 'menu:main' }],
  ]);
});

test('held list shows only the caller household waiting packages with manage actions', async () => {
  resetRuntimeDb(fixture());
  resetRuntimeSdk();

  await handleCallbackQuery(callback('pkg:held:1'), { update: { update_id: 800 } });

  const edited = runtimeSdkState().editedMessages.at(-1);
  assert.equal(edited.text, "<b>Packages you're holding:</b>\n\n• For Ada · received Mon 12:00");
  assert.deepEqual(edited.reply_markup.inline_keyboard, [
    [
      { text: '✏️ Change recipient', callback_data: 'pkg:edit:7' },
      { text: '🗑 Cancel package', callback_data: 'pkg:cancel:7' },
    ],
    [{ text: '⬅️ Back', callback_data: 'pkg:home' }],
  ]);
});

test('edit search reassigns the waiting package and notifies old and new recipients', async () => {
  resetRuntimeDb(fixture());
  resetRuntimeSdk();

  await handleCallbackQuery(callback('pkg:edit:7'), { update: { update_id: 810 } });
  const awaiting = runtimeTable('state_entries').find((row) => row.key === 'awaiting:10');
  assert.equal(awaiting.value.editPackageId, 7);
  assert.match(runtimeSdkState().editedMessages.at(-1).text, /Who is the package for\?/);

  const results = await handleMessage({
    chat: { id: 10, type: 'private' },
    from: { id: 10, language_code: 'en' },
    text: 'Bo',
  }, { update: { update_id: 811 } });
  assert.deepEqual(results.reply_markup.inline_keyboard.slice(0, 3), [
    [{ text: 'Bo', callback_data: 'pkg:reassign:6' }],
    [{ text: '🔍 Search again', callback_data: 'pkg:edit:7' }],
    [{ text: '⬅️ Back', callback_data: 'pkg:held:1' }],
  ]);

  queueRawRunResult({ rowsAffected: 1 });
  await handleCallbackQuery(callback('pkg:reassign:6'), { update: { update_id: 812 } });

  const sent = runtimeSdkState().sentMessages;
  assert.equal(sent.length, 3);
  assert.equal(sent[0].reply_markup.inline_keyboard[0][0].callback_data, 'pkg:reassign:6');
  assert.deepEqual(sent[1], {
    chat_id: 20,
    text: 'A package listed for you is no longer waiting.',
    parse_mode: 'HTML',
  });
  assert.equal(sent[2].chat_id, 30);
  assert.match(sent[2].text, /<b>📦 A package for Bo is waiting at Owner \(flat Flat 1\)\.<\/b>/);
  assert.match(sent[2].text, /Evenings/);
  assert.equal(sent[2].reply_markup.inline_keyboard.at(-1)[0].callback_data, 'pkg:picked:7');
  assert.equal(runtimeSdkState().editedMessages.at(-1).text, 'Recipient updated.');
  const run = runtimeDbCalls('run')[0];
  assert.equal(run.params[':recipientAliasId'], 6);
  assert.equal(run.params[':recipientLabel'], 'Bo');
  const notice = runtimeTable('state_entries').find((row) => row.key === 'notice:20');
  assert.ok(notice);
});

test('reassigning to the same recipient sends no notifications', async () => {
  resetRuntimeDb(fixture());
  resetRuntimeSdk();
  runtimeTable('state_entries').push({
    id: 1,
    key: 'search:10',
    value: { results: [{ id: 5, displayLabel: 'Ada', showFlat: false }], editPackageId: 7 },
    expiresAt: new Date(Date.now() + 3600 * 1000),
  });

  await handleCallbackQuery(callback('pkg:reassign:5'), { update: { update_id: 820 } });

  assert.equal(runtimeSdkState().sentMessages.length, 0);
  assert.equal(runtimeDbCalls('run').length, 0);
  assert.equal(runtimeSdkState().editedMessages.at(-1).text, 'Recipient updated.');
});

test('cancel confirms, cancels atomically, and notifies the original recipient', async () => {
  resetRuntimeDb(fixture());
  resetRuntimeSdk();

  await handleCallbackQuery(callback('pkg:cancel:7'), { update: { update_id: 830 } });
  const confirm = runtimeSdkState().editedMessages.at(-1);
  assert.equal(confirm.text, '<b>Cancel the waiting package for Ada?</b>');
  assert.deepEqual(confirm.reply_markup.inline_keyboard, [
    [{ text: '🗑 Yes, cancel package', callback_data: 'pkg:cancelok:7' }],
    [{ text: '⬅️ Back', callback_data: 'pkg:held:1' }],
  ]);

  queueRawRunResult({ rowsAffected: 1 });
  await handleCallbackQuery(callback('pkg:cancelok:7'), { update: { update_id: 831 } });

  assert.deepEqual(runtimeSdkState().sentMessages, [{
    chat_id: 20,
    text: 'A package listed for you is no longer waiting.',
    parse_mode: 'HTML',
  }]);
  assert.equal(runtimeSdkState().editedMessages.at(-1).text, 'Package cancelled.');
  const run = runtimeDbCalls('run')[0];
  assert.equal(run.params[':packageId'], 7);
  assert.equal(run.params[':householdId'], 20);
});

test('cancel deletes tracked recipient notifications instead of sending a notice', async () => {
  const data = fixture();
  data.package_notifications = [{ id: 1, packageId: 7, chatId: 20, messageId: 100 }];
  resetRuntimeDb(data);
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery(callback('pkg:cancelok:7'), { update: { update_id: 835 } });

  assert.deepEqual(runtimeSdkState().deletedMessages, [{ chat_id: 20, message_id: 100 }]);
  assert.equal(runtimeSdkState().sentMessages.length, 0);
  assert.deepEqual(runtimeTable('package_notifications'), []);
});

test('cancel falls back to a notice when tracked notification deletion fails', async () => {
  const data = fixture();
  data.package_notifications = [{ id: 1, packageId: 7, chatId: 20, messageId: 100 }];
  resetRuntimeDb(data);
  resetRuntimeSdk({ deleteError: Object.assign(new Error('blocked'), { name: 'BotApiError' }) });
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery(callback('pkg:cancelok:7'), { update: { update_id: 836 } });

  assert.deepEqual(runtimeSdkState().deletedMessages, []);
  assert.deepEqual(runtimeSdkState().sentMessages, [{
    chat_id: 20,
    text: 'A package listed for you is no longer waiting.',
    parse_mode: 'HTML',
  }]);
  assert.deepEqual(runtimeTable('package_notifications'), []);
});

test('reassign deletes the old notification and tracks the new one', async () => {
  const data = fixture();
  data.package_notifications = [{ id: 1, packageId: 7, chatId: 20, messageId: 100 }];
  data.state_entries = [{
    id: 1,
    key: 'search:10',
    value: { results: [{ id: 6, displayLabel: 'Bo', showFlat: false }], editPackageId: 7 },
    expiresAt: new Date(Date.now() + 3600 * 1000),
  }];
  resetRuntimeDb(data);
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery(callback('pkg:reassign:6'), { update: { update_id: 837 } });

  assert.deepEqual(runtimeSdkState().deletedMessages, [{ chat_id: 20, message_id: 100 }]);
  assert.equal(runtimeSdkState().sentMessages.length, 1);
  assert.equal(runtimeSdkState().sentMessages[0].chat_id, 30);
  assert.match(runtimeSdkState().sentMessages[0].text, /A package for Bo is waiting/);
  assert.deepEqual(runtimeTable('package_notifications').map((row) => ({
    packageId: row.packageId,
    chatId: row.chatId,
    messageId: row.messageId,
  })), [{ packageId: 7, chatId: 30, messageId: 1 }]);
});

test('pickup deletes tracked copies and leaves the callback message to the pickup flow', async () => {
  const data = fixture();
  data.package_notifications = [
    { id: 1, packageId: 7, chatId: 20, messageId: 77 },
    { id: 2, packageId: 7, chatId: 21, messageId: 88 },
  ];
  resetRuntimeDb(data);
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery({
    id: 'cb-pickup',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:picked:7',
    message: { message_id: 77, chat: { id: 20, type: 'private' }, text: 'notification' },
  }, { update: { update_id: 838 } });

  assert.deepEqual(runtimeSdkState().deletedMessages, [
    { chat_id: 21, message_id: 88 },
    { chat_id: 20, message_id: 77 },
  ]);
  assert.deepEqual(runtimeTable('package_notifications'), []);
});

test('preview callbacks do not delete tracked notifications', async () => {
  const data = fixture();
  data.package_notifications = [{ id: 1, packageId: 7, chatId: 20, messageId: 100 }];
  resetRuntimeDb(data);
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery(callback('pkg:cancelok:7'));

  assert.deepEqual(runtimeSdkState().deletedMessages, []);
  assert.equal(runtimeTable('package_notifications').length, 1);
});

test('last-member deletion removes tracked waiting notifications', async () => {
  const data = fixture();
  data.package_notifications = [{ id: 1, packageId: 7, chatId: 20, messageId: 100 }];
  resetRuntimeDb(data);
  resetRuntimeSdk();

  await handleCallbackQuery(callback('acct:delete:confirm'), { update: { update_id: 839 } });

  assert.ok(runtimeSdkState().deletedMessages.some(
    (message) => message.chat_id === 20 && message.message_id === 100,
  ));
  assert.deepEqual(runtimeTable('package_notifications'), []);
});

test('stale and foreign package management callbacks are harmless', async () => {
  resetRuntimeDb(fixture());
  resetRuntimeSdk();

  await handleCallbackQuery(callback('pkg:edit:11'), { update: { update_id: 840 } });
  assert.equal(
    runtimeTable('state_entries').some((row) => row.key === 'awaiting:10'),
    false,
  );
  assert.match(runtimeSdkState().editedMessages.at(-1).text, /Packages you're holding/);

  resetRuntimeDb(fixture());
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 0 });
  await handleCallbackQuery(callback('pkg:cancelok:7'), { update: { update_id: 841 } });
  assert.equal(runtimeSdkState().sentMessages.length, 0);
  assert.match(runtimeSdkState().editedMessages.at(-1).text, /Packages you're holding/);
});

test('failed search result delivery keeps the search state for retry', async () => {
  resetRuntimeDb(fixture());
  resetRuntimeSdk({ sendMessageError: Object.assign(new Error('blocked'), { name: 'BotApiError' }) });
  runtimeTable('state_entries').push({
    id: 1,
    key: 'awaiting:10',
    value: { state: 'search', promptChatId: 10, promptMessageId: 9 },
    expiresAt: new Date(Date.now() + 3600 * 1000),
  });

  const failed = await handleMessage({
    chat: { id: 10, type: 'private' },
    from: { id: 10, language_code: 'en' },
    text: 'Bo',
  }, { update: { update_id: 850 } });

  assert.equal(failed, null);
  assert.equal(
    runtimeTable('state_entries').some((row) => row.key === 'awaiting:10'),
    true,
  );
  assert.deepEqual(runtimeSdkState().clearedMarkups, []);

  resetRuntimeSdk();
  const results = await handleMessage({
    chat: { id: 10, type: 'private' },
    from: { id: 10, language_code: 'en' },
    text: 'Bo',
  }, { update: { update_id: 851 } });

  assert.deepEqual(results.reply_markup.inline_keyboard[0], [
    { text: 'Bo', callback_data: 'pkg:for:6' },
  ]);
  assert.equal(
    runtimeTable('state_entries').some((row) => row.key === 'awaiting:10'),
    false,
  );
  assert.deepEqual(runtimeSdkState().clearedMarkups.map((call) => call.message_id), [9]);
});
