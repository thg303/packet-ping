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
const { sha256Hex } = await import('../tgcloud/lib/tokens.js');

const NOW = new Date('2026-06-01T12:00:00.500Z');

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

const pausedHolder = {
  ...holder,
  id: 3,
  telegramUserId: 30,
  privateChatId: 30,
  notificationsPausedAt: NOW,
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
  createdAt: new Date('2026-06-01T10:00:00.000Z'),
  pickedUpAt: null,
  cancelledAt: null,
};

function privateMessage(text, userId = 20) {
  return {
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'de' },
    text,
  };
}

function pickupCallback() {
  return {
    id: 'cb-pickup',
    from: { id: 20, language_code: 'de' },
    data: 'pkg:picked:7',
    message: { message_id: 77, chat: { id: 20, type: 'private' }, text: 'notification' },
  };
}

function organizerPhotoMessage(userId = 900, overrides = {}) {
  return {
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'en' },
    photo: [
      { file_id: 'small-id', file_unique_id: 'u1', width: 90, height: 90, file_size: 100 },
      { file_id: 'selected-id', file_unique_id: 'u2', width: 800, height: 600, file_size: 900 },
      { file_id: 'large-id', file_unique_id: 'u3', width: 2000, height: 1500, file_size: 5000 },
    ],
    ...overrides,
  };
}

async function onboardingTables(token, privacyPolicyUrl) {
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
      status: 'pending',
    }],
    invitations: [{
      id: 1,
      householdId: 1,
      apartmentId: 1,
      requestId: 'r1',
      tokenDigest: await sha256Hex(token),
      purpose: 'bootstrap',
      issuerMemberId: null,
      expiresAt: new Date(Date.now() + 86400 * 1000),
      consumedAt: null,
      revokedAt: null,
      createdAt: new Date(),
    }],
    members: [],
    deliveryAliases: [],
    consentRecords: [],
    state_entries: [],
    privacy_policy_settings: privacyPolicyUrl
      ? [{ id: 1, privacyPolicyUrl, updatedAt: NOW }]
      : [],
  };
}

test('retired alias, pickup, and invite commands fall back to the menu hint', async () => {
  resetRuntimeDb({ members: [recipient], packages: [], delivery_aliases: [] });
  resetRuntimeSdk();

  for (const text of ['/aliases', '/alias add Ada', '/pickup', '/pickup Mon 18:00', '/invite']) {
    const reply = await handleMessage(privateMessage(text), {});
    assert.equal(reply.text, 'Das habe ich nicht verstanden. Nutze bitte das Menü.', text);
  }
  assert.equal(runtimeSdkState().sentMessages.length, 0);
});

test('onboarding still works when the platform kv store is unavailable', async () => {
  const token = 'M6WdzMxoXpE-g5SAfgNeTQ';
  const privacyPolicyUrl = 'https://resident.example/policy/opaque-path';
  resetRuntimeDb(await onboardingTables(token, privacyPolicyUrl));
  resetRuntimeSdk({ kvUnavailable: true });

  const consent = await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: `/start ${token}`,
  }, {});
  assert.match(consent.text, /Welcome!/);
  assert.equal(consent.reply_markup.inline_keyboard[0][0].url, privacyPolicyUrl);

  await handleCallbackQuery({
    id: 'cb-consent',
    from: { id: 456, language_code: 'en' },
    data: 'consent:yes',
    message: { message_id: 10, chat: { id: 456, type: 'private' }, text: 'consent' },
  }, { update: { update_id: 701 } });
  assert.match(runtimeSdkState().editedMessages[0].text, /What's your name\?/);

  queueRawRunResult({ rowsAffected: 1 });
  const flatConfirm = await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: 'Ada',
  }, {
    update: { update_id: 702 },
  });
  assert.match(flatConfirm.text, /Is this your flat\?/);

  await handleCallbackQuery({
    id: 'cb-flat',
    from: { id: 456, language_code: 'en' },
    data: 'onboarding:flat:confirm',
    message: { message_id: 11, chat: { id: 456, type: 'private' }, text: 'flat' },
  }, { update: { update_id: 703 } });
  const menu = runtimeSdkState().editedMessages.at(-1).text;
  assert.equal(menu, 'Hi <b>Ada</b>!\n<i>Example flat</i>\n\nWhat would you like to do?');
});

test('onboarding shows the apartment flat in the selected language', async () => {
  const token = 'M6WdzMxoXpE-g5SAfgNeTQ';
  const tables = await onboardingTables(token, 'https://resident.example/policy/opaque-path');
  tables.apartments[0].addressLabel = 'ground floor, entrance left door';
  tables.apartments[0].addressLabels = { de: 'Erdgeschoss, Eingang linke Tür' };
  resetRuntimeDb(tables);
  resetRuntimeSdk();

  await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'de' },
    text: `/start ${token}`,
  }, { update: { update_id: 711 } });
  await handleCallbackQuery({
    id: 'cb-consent-de',
    from: { id: 456, language_code: 'de' },
    data: 'consent:yes',
    message: { message_id: 10, chat: { id: 456, type: 'private' }, text: 'consent' },
  }, { update: { update_id: 712 } });
  queueRawRunResult({ rowsAffected: 1 });
  const flatConfirm = await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'de' },
    text: 'Ada',
  }, { update: { update_id: 713 } });

  assert.equal(
    flatConfirm.text,
    '<b>Ist das deine Wohnung?</b>\nErdgeschoss, Eingang linke Tür\n\nWenn das nicht stimmt, kontaktiere den Organisator.',
  );

  await handleCallbackQuery({
    id: 'cb-flat-de',
    from: { id: 456, language_code: 'de' },
    data: 'onboarding:flat:confirm',
    message: { message_id: 11, chat: { id: 456, type: 'private' }, text: 'flat' },
  }, { update: { update_id: 714 } });
  assert.equal(
    runtimeSdkState().editedMessages.at(-1).text,
    'Hallo <b>Ada</b>!\n<i>Erdgeschoss, Eingang linke Tür</i>\n\nWas möchtest du tun?',
  );
});

test('onboarding shows the apartment floor plan, organizer handle, and back button', async () => {
  const token = 'M6WdzMxoXpE-g5SAfgNeTQ';
  const tables = await onboardingTables(token, 'https://resident.example/policy/opaque-path');
  tables.apartments[0].planBlob = new Uint8Array([1, 2, 3]);
  tables.apartments[0].planFileId = 'example-plan-id';
  tables.operator_settings = [{
    id: 1,
    organizerContact: 'Organizer, organizer@example.test',
    organizerTelegramUsername: 'Organizer_1',
    updatedAt: NOW,
  }];
  resetRuntimeDb(tables);
  resetRuntimeSdk();

  await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: `/start ${token}`,
  }, { update: { update_id: 721 } });
  await handleCallbackQuery({
    id: 'cb-consent-plan',
    from: { id: 456, language_code: 'en' },
    data: 'consent:yes',
    message: { message_id: 10, chat: { id: 456, type: 'private' }, text: 'consent' },
  }, { update: { update_id: 722 } });
  queueRawRunResult({ rowsAffected: 1 });
  const flatConfirm = await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: 'Ada',
  }, { update: { update_id: 723 } });

  const photos = runtimeSdkState().photoMessages;
  assert.equal(photos.length, 1);
  assert.equal(photos[0].chat_id, 456);
  assert.equal(photos[0].photo, 'example-plan-id');
  assert.equal(
    photos[0].caption,
    [
      '<b>Is this your flat?</b>',
      'Example flat',
      '',
      'Your neighbours will see this floor plan to find your flat when they pick up a package from you.',
      '',
      'If this is wrong, contact the organizer:',
      '@Organizer_1',
    ].join('\n'),
  );
  assert.deepEqual(photos[0].reply_markup, {
    inline_keyboard: [
      [{ text: "✅ Yes, that's my flat", callback_data: 'onboarding:flat:confirm' }],
      [{ text: '⬅️ Back', callback_data: 'onboarding:name:back' }],
    ],
  });
  assert.equal(
    runtimeSdkState().sentMessages.some((message) => String(message.text).includes('Is this your flat?')),
    false,
  );
  assert.equal(flatConfirm.chat_id, 456);
  assert.equal(runtimeTable('apartments')[0].planFileId, 'example-plan-id');

  resetRuntimeSdk();
  await handleCallbackQuery({
    id: 'cb-flat-plan',
    from: { id: 456, language_code: 'en' },
    data: 'onboarding:flat:confirm',
    message: {
      message_id: 11,
      chat: { id: 456, type: 'private' },
      photo: [{ file_id: 'example-plan-id', width: 800, height: 600 }],
      caption: 'flat plan',
    },
  }, { update: { update_id: 724 } });

  assert.deepEqual(runtimeSdkState().deletedMessages, [{ chat_id: 456, message_id: 11 }]);
  assert.equal(runtimeSdkState().photoMessages.length, 0);
  assert.equal(runtimeSdkState().editedMessages.length, 0);
  assert.equal(runtimeSdkState().sentMessages.length, 1);
  assert.equal(
    runtimeSdkState().sentMessages[0].text,
    'Hi <b>Ada</b>!\n<i>Example flat</i>\n\nWhat would you like to do?',
  );
  assert.equal(
    runtimeSdkState().sentMessages[0].reply_markup.inline_keyboard[0][0].callback_data,
    'pkg:new',
  );
});

test('onboarding caches the Telegram file id after uploading the apartment plan', async () => {
  const token = 'M6WdzMxoXpE-g5SAfgNeTQ';
  const tables = await onboardingTables(token, 'https://resident.example/policy/opaque-path');
  tables.apartments[0].planBlob = new Uint8Array([1, 2, 3]);
  tables.apartments[0].planFileId = null;
  resetRuntimeDb(tables);
  resetRuntimeSdk({
    photoResult: {
      photo: [{ file_id: 'cached-plan-id', file_unique_id: 'u1', width: 800, height: 600 }],
    },
  });

  await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: `/start ${token}`,
  }, { update: { update_id: 725 } });
  await handleCallbackQuery({
    id: 'cb-consent-plan-cache',
    from: { id: 456, language_code: 'en' },
    data: 'consent:yes',
    message: { message_id: 10, chat: { id: 456, type: 'private' }, text: 'consent' },
  }, { update: { update_id: 726 } });
  queueRawRunResult({ rowsAffected: 1 });
  await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: 'Ada',
  }, { update: { update_id: 727 } });

  assert.equal(runtimeSdkState().photoMessages.length, 1);
  assert.equal(runtimeTable('apartments')[0].planFileId, 'cached-plan-id');
});

test('onboarding falls back to the text flat confirmation when plan photo delivery fails', async () => {
  const token = 'M6WdzMxoXpE-g5SAfgNeTQ';
  const tables = await onboardingTables(token, 'https://resident.example/policy/opaque-path');
  tables.apartments[0].planBlob = new Uint8Array([1, 2, 3]);
  tables.apartments[0].planFileId = 'example-plan-id';
  tables.operator_settings = [{
    id: 1,
    organizerContact: 'Organizer, organizer@example.test',
    organizerTelegramUsername: 'Organizer_1',
    updatedAt: NOW,
  }];
  resetRuntimeDb(tables);
  resetRuntimeSdk({ photoError: new Error('photo failed') });

  await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: `/start ${token}`,
  }, { update: { update_id: 731 } });
  await handleCallbackQuery({
    id: 'cb-consent-plan-fail',
    from: { id: 456, language_code: 'en' },
    data: 'consent:yes',
    message: { message_id: 10, chat: { id: 456, type: 'private' }, text: 'consent' },
  }, { update: { update_id: 732 } });
  queueRawRunResult({ rowsAffected: 1 });
  const flatConfirm = await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: 'Ada',
  }, { update: { update_id: 733 } });

  assert.equal(runtimeSdkState().photoMessages.length, 0);
  assert.equal(
    flatConfirm.text,
    [
      '<b>Is this your flat?</b>',
      'Example flat',
      '',
      'If this is wrong, contact the organizer:',
      '@Organizer_1',
    ].join('\n'),
  );
  assert.equal(
    flatConfirm.reply_markup.inline_keyboard[1][0].text,
    '⬅️ Back',
  );
  assert.equal(
    flatConfirm.reply_markup.inline_keyboard[1][0].callback_data,
    'onboarding:name:back',
  );
});

test('onboarding previews the plan confirmation without sending a photo or text', async () => {
  const token = 'M6WdzMxoXpE-g5SAfgNeTQ';
  const tables = await onboardingTables(token, 'https://resident.example/policy/opaque-path');
  tables.apartments[0].planBlob = new Uint8Array([1, 2, 3]);
  tables.operator_settings = [{
    id: 1,
    organizerContact: 'Organizer, organizer@example.test',
    organizerTelegramUsername: 'Organizer_1',
    updatedAt: NOW,
  }];
  resetRuntimeDb(tables);
  resetRuntimeSdk();

  await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: `/start ${token}`,
  }, { update: { update_id: 741 } });
  await handleCallbackQuery({
    id: 'cb-consent-plan-preview',
    from: { id: 456, language_code: 'en' },
    data: 'consent:yes',
    message: { message_id: 10, chat: { id: 456, type: 'private' }, text: 'consent' },
  }, { update: { update_id: 742 } });
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });
  const preview = await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: 'Ada',
  }, {});

  assert.equal(runtimeSdkState().photoMessages.length, 0);
  assert.equal(runtimeSdkState().sentMessages.length, 0);
  assert.match(preview.caption, /^<b>Is this your flat\?<\/b>\nExample flat/);
  assert.match(preview.caption, /contact the organizer:\n@Organizer_1$/);
  assert.equal(preview.reply_markup.inline_keyboard[1][0].text, '⬅️ Back');
  assert.equal(preview.reply_markup.inline_keyboard[1][0].callback_data, 'onboarding:name:back');
});

test('flat confirmation back returns to the name prompt and saves a changed name', async () => {
  const token = 'M6WdzMxoXpE-g5SAfgNeTQ';
  const tables = await onboardingTables(token, 'https://resident.example/policy/opaque-path');
  resetRuntimeDb(tables);
  resetRuntimeSdk();

  await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: `/start ${token}`,
  }, { update: { update_id: 751 } });
  await handleCallbackQuery({
    id: 'cb-consent-name-back',
    from: { id: 456, language_code: 'en' },
    data: 'consent:yes',
    message: { message_id: 10, chat: { id: 456, type: 'private' }, text: 'consent' },
  }, { update: { update_id: 752 } });
  queueRawRunResult({ rowsAffected: 1 });
  await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: 'Ada',
  }, { update: { update_id: 753 } });

  resetRuntimeSdk();
  await handleCallbackQuery({
    id: 'cb-name-back',
    from: { id: 456, language_code: 'en' },
    data: 'onboarding:name:back',
    message: { message_id: 11, chat: { id: 456, type: 'private' }, text: 'flat' },
  }, { update: { update_id: 754 } });

  assert.match(runtimeSdkState().editedMessages[0].text, /What's your name\?/);
  assert.equal(
    runtimeTable('state_entries').find((entry) => entry.key === 'awaiting:456').value.state,
    'onboarding_name',
  );

  resetRuntimeSdk();
  const renamed = await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: 'Ada Updated',
  }, { update: { update_id: 755 } });

  assert.match(renamed.text, /^<b>Is this your flat\?<\/b>/);
  assert.equal(
    runtimeTable('delivery_aliases').find((alias) => alias.memberId !== null).displayLabel,
    'Ada Updated',
  );
  assert.equal(
    runtimeTable('state_entries').some((entry) => entry.key === 'awaiting:456'),
    false,
  );
});

test('changing the name from flat confirmation rejects apartment duplicates and keeps the prompt active', async () => {
  resetRuntimeDb({
    buildings: [{ id: 1, provisioningKey: 'b', status: 'active' }],
    apartments: [{
      id: 1,
      buildingId: 1,
      provisioningKey: 'a',
      floor: '1',
      addressLabel: 'Example flat',
      status: 'active',
    }],
    households: [{ id: 1, buildingId: 1, apartmentId: 1, status: 'active' }],
    members: [{
      id: 1,
      telegramUserId: 456,
      privateChatId: 456,
      householdId: 1,
      buildingId: 1,
      status: 'active',
      language: 'en',
      notificationsPausedAt: null,
    }],
    delivery_aliases: [
      {
        id: 1,
        householdId: 1,
        apartmentId: 1,
        memberId: 1,
        displayLabel: 'Ada',
        normalizedSearchLabel: 'ada',
      },
      {
        id: 2,
        householdId: 1,
        apartmentId: 1,
        memberId: null,
        displayLabel: 'Used',
        normalizedSearchLabel: 'used',
      },
    ],
    state_entries: [],
  });
  resetRuntimeSdk();

  await handleCallbackQuery({
    id: 'cb-name-back-duplicate',
    from: { id: 456, language_code: 'en' },
    data: 'onboarding:name:back',
    message: { message_id: 11, chat: { id: 456, type: 'private' }, text: 'flat' },
  }, { update: { update_id: 757 } });
  resetRuntimeSdk();
  const reply = await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: 'Used',
  }, { update: { update_id: 758 } });

  assert.equal(reply.text, 'That name is already used in this apartment. Please choose another.');
  assert.equal(
    runtimeTable('delivery_aliases').find((alias) => alias.memberId === 1).displayLabel,
    'Ada',
  );
  assert.equal(
    runtimeTable('state_entries').find((entry) => entry.key === 'awaiting:456').value.state,
    'onboarding_name',
  );
});

test('flat confirmation back replaces a plan photo with the name prompt', async () => {
  resetRuntimeDb({
    buildings: [{ id: 1, provisioningKey: 'b', status: 'active' }],
    apartments: [{
      id: 1,
      buildingId: 1,
      provisioningKey: 'a',
      floor: '1',
      addressLabel: 'Example flat',
      status: 'active',
    }],
    households: [{ id: 1, buildingId: 1, apartmentId: 1, status: 'active' }],
    members: [{
      id: 1,
      telegramUserId: 456,
      privateChatId: 456,
      householdId: 1,
      buildingId: 1,
      status: 'active',
      language: 'en',
      notificationsPausedAt: null,
    }],
    delivery_aliases: [{
      id: 1,
      householdId: 1,
      apartmentId: 1,
      memberId: 1,
      displayLabel: 'Ada',
      normalizedSearchLabel: 'ada',
    }],
    state_entries: [],
  });
  resetRuntimeSdk();

  await handleCallbackQuery({
    id: 'cb-name-back-photo',
    from: { id: 456, language_code: 'en' },
    data: 'onboarding:name:back',
    message: {
      message_id: 11,
      chat: { id: 456, type: 'private' },
      photo: [{ file_id: 'example-plan-id', width: 800, height: 600 }],
      caption: 'flat plan',
    },
  }, { update: { update_id: 756 } });

  assert.deepEqual(runtimeSdkState().deletedMessages, [{ chat_id: 456, message_id: 11 }]);
  assert.equal(runtimeSdkState().editedMessages.length, 0);
  assert.equal(runtimeSdkState().sentMessages.length, 1);
  assert.match(runtimeSdkState().sentMessages[0].text, /What's your name\?/);
  assert.equal(
    runtimeTable('state_entries').find((entry) => entry.key === 'awaiting:456').value.state,
    'onboarding_name',
  );
});

test('does not save pre-consent state when the private policy URL is not configured', async () => {
  const token = 'M6WdzMxoXpE-g5SAfgNeTQ';
  resetRuntimeDb(await onboardingTables(token, null));
  resetRuntimeSdk();

  const reply = await handleMessage({
    chat: { id: 456, type: 'private' },
    from: { id: 456, language_code: 'en' },
    text: `/start ${token}`,
  }, {});

  assert.match(reply.text, /temporarily unavailable/i);
  assert.equal(runtimeTable('state_entries').length, 0);
});

test('legal:open shows the configured privacy policy URL to members', async () => {
  const privacyPolicyUrl = 'https://resident.example/policy/opaque-path';
  resetRuntimeDb({
    members: [recipient],
    privacy_policy_settings: [{ id: 1, privacyPolicyUrl, updatedAt: NOW }],
  });
  resetRuntimeSdk();

  await handleCallbackQuery({
    id: 'cb-legal',
    from: { id: 20, language_code: 'de' },
    data: 'legal:open',
    message: { message_id: 12, chat: { id: 20, type: 'private' }, text: 'menu' },
  }, { update: { update_id: 551 } });

  const edited = runtimeSdkState().editedMessages[0];
  assert.equal(edited.text, '<b>Datenschutz und Rechtliches</b>');
  assert.equal(edited.reply_markup.inline_keyboard[0][0].url, privacyPolicyUrl);
  assert.equal(edited.reply_markup.inline_keyboard[0][0].text, '🔒 Datenschutzhinweise');
});

test('marking a package picked up notifies active unpaused holders once', async () => {
  resetRuntimeDb({
    members: [holder, pausedHolder, recipient],
    packages: [packageRow],
  });
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery(pickupCallback(), { update: { update_id: 501 } });

  const sent = runtimeSdkState().sentMessages;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, holder.privateChatId);
  assert.equal(sent[0].text, '✅ Ada hat das Paket als abgeholt markiert.');
  assert.equal(sent[0].reply_markup, undefined);

  resetRuntimeDb({
    members: [holder, pausedHolder, recipient],
    packages: [{ ...packageRow, status: 'picked_up' }],
  });
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 0 });

  await handleCallbackQuery(pickupCallback(), { update: { update_id: 502 } });
  assert.equal(runtimeSdkState().sentMessages.length, 0);
});

test('deletes a picked-up status notice on the holder next interaction', async () => {
  resetRuntimeDb({
    members: [holder, pausedHolder, recipient],
    packages: [packageRow],
    state_entries: [],
  });
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery(pickupCallback(), { update: { update_id: 601 } });

  const notice = runtimeTable('state_entries').find((entry) => entry.key === 'notice:10');
  assert.ok(notice);
  assert.deepEqual(notice.value, { messages: [{ chatId: 10, messageId: 1 }] });

  const reply = await handleMessage(privateMessage('/menu', 10), { update: { update_id: 602 } });
  assert.match(reply.text, /Hallo/);
  assert.deepEqual(
    runtimeSdkState().deletedMessages.filter(
      (message) => message.chat_id === 10 && message.message_id === 1,
    ),
    [{ chat_id: 10, message_id: 1 }],
  );
  assert.equal(
    runtimeTable('state_entries').some((entry) => entry.key === 'notice:10'),
    false,
  );
});

test('a failed notice deletion does not block the next screen', async () => {
  resetRuntimeDb({
    members: [holder],
    state_entries: [{
      id: 1,
      key: 'notice:10',
      value: { messages: [{ chatId: 10, messageId: 1 }] },
      expiresAt: new Date(Date.now() + 3600 * 1000),
    }],
  });
  resetRuntimeSdk({ deleteError: new Error('delete failed') });

  const logs = [];
  const originalInfo = console.info;
  console.info = (line) => logs.push(line);
  let reply;
  try {
    reply = await handleMessage(privateMessage('/menu', 10), { update: { update_id: 603 } });
  } finally {
    console.info = originalInfo;
  }

  assert.match(reply.text, /Hallo/);
  assert.equal(
    runtimeTable('state_entries').some((entry) => entry.key === 'notice:10'),
    false,
  );
  assert.ok(logs.some((line) => line.includes('notice_delete')));
});

test('deletes status notices on the recipient next callback', async () => {
  resetRuntimeDb({
    members: [recipient],
    state_entries: [{
      id: 1,
      key: 'notice:20',
      value: { messages: [{ chatId: 20, messageId: 9 }, { chatId: 20, messageId: 10 }] },
      expiresAt: new Date(Date.now() + 3600 * 1000),
    }],
  });
  resetRuntimeSdk();

  await handleCallbackQuery({
    id: 'cb-menu',
    from: { id: 20, language_code: 'de' },
    data: 'menu:main',
    message: { message_id: 77, chat: { id: 20, type: 'private' }, text: 'screen' },
  }, { update: { update_id: 604 } });

  assert.deepEqual(
    runtimeSdkState().deletedMessages,
    [{ chat_id: 20, message_id: 9 }, { chat_id: 20, message_id: 10 }],
  );
  assert.equal(
    runtimeTable('state_entries').some((entry) => entry.key === 'notice:20'),
    false,
  );
});

test('synthetic previews leave pending notices untouched', async () => {
  resetRuntimeDb({
    members: [holder],
    state_entries: [{
      id: 1,
      key: 'notice:10',
      value: { messages: [{ chatId: 10, messageId: 9 }] },
      expiresAt: new Date(Date.now() + 3600 * 1000),
    }],
  });
  resetRuntimeSdk();

  const reply = await handleMessage(privateMessage('/menu', 10), {});

  assert.match(reply.text, /Hallo/);
  assert.deepEqual(runtimeSdkState().deletedMessages, []);
  assert.ok(runtimeTable('state_entries').some((entry) => entry.key === 'notice:10'));
});

test('package notification includes the holding household pickup times and note', async () => {
  const holderMember = {
    ...holder,
    language: 'en',
    id: 1,
    telegramUserId: 10,
    privateChatId: 10,
    householdId: 20,
  };
  const recipientMember = {
    ...recipient,
    language: 'en',
    id: 2,
    telegramUserId: 20,
    privateChatId: 20,
    householdId: 30,
  };
  resetRuntimeDb({
    members: [holderMember, recipientMember],
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 5, apartmentId: 2, status: 'active' },
    ],
    apartments: [
      { id: 1, buildingId: 5, floor: '1', addressLabel: 'Flat 1', status: 'active' },
      { id: 2, buildingId: 5, floor: '2', addressLabel: 'Flat 2', status: 'active' },
    ],
    delivery_aliases: [
      {
        id: 4,
        householdId: 20,
        apartmentId: 1,
        memberId: 1,
        displayLabel: 'Owner',
        normalizedSearchLabel: 'owner',
      },
      {
        id: 5,
        householdId: 30,
        apartmentId: 2,
        memberId: 2,
        displayLabel: 'Ada',
        normalizedSearchLabel: 'ada',
      },
    ],
    pickup_preferences: [
      {
        id: 1,
        householdId: 20,
        timesText: 'Evenings',
        noteText: 'Ring twice',
        updatedAt: NOW,
      },
      {
        id: 2,
        householdId: 30,
        timesText: 'Mornings',
        noteText: 'Recipient note',
        updatedAt: NOW,
      },
    ],
    packages: [],
    state_entries: [{
      id: 1,
      key: 'search:10',
      value: { results: [{ id: 5, displayLabel: 'Ada', showFlat: false }] },
      expiresAt: new Date(Date.now() + 3600 * 1000),
    }],
  });
  resetRuntimeSdk();

  await handleCallbackQuery({
    id: 'cb-pkg-for',
    from: { id: 10, language_code: 'en' },
    data: 'pkg:for:5',
    message: { message_id: 55, chat: { id: 10, type: 'private' }, text: 'results' },
  }, { update: { update_id: 601 } });

  const sent = runtimeSdkState().sentMessages;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, 20);
  assert.equal(
    sent[0].text,
    '<b>📦 A package for Ada is waiting at Owner (flat Flat 1).</b>\n\n<b>Best pickup times:</b>\nEvenings\n\n<b>Note from Owner:</b>\nRing twice',
  );
  assert.equal(JSON.stringify(sent[0].reply_markup).includes('pkg:plan'), false);
  const sentText = runtimeSdkState().editedMessages.at(-1).text;
  assert.equal(sentText, 'Ada was notified that a package is waiting.');
  assert.equal(
    runtimeTable('state_entries').some((entry) => entry.key.startsWith('notice:')),
    false,
  );
  assert.deepEqual(runtimeTable('package_notifications').map((row) => ({
    packageId: row.packageId,
    chatId: row.chatId,
    messageId: row.messageId,
  })), [{ packageId: 1, chatId: 20, messageId: 1 }]);
});

test('package notifications use HTML parse mode and escape user values', async () => {
  const fixture = notificationFixture({ planFileId: null, planBlob: null });
  fixture.delivery_aliases[0].displayLabel = '<b>Owner & Co</b>';
  fixture.delivery_aliases[1].displayLabel = '<i>Ada</i>';
  fixture.apartments[0].addressLabel = 'Flat <1>';
  fixture.pickup_preferences = [{
    id: 1,
    householdId: 20,
    timesText: '<b>Evenings</b>',
    noteText: 'Ring <twice> & again',
    updatedAt: NOW,
  }];
  fixture.state_entries[0].value = {
    results: [{ id: 5, displayLabel: '<i>Ada</i>', showFlat: false }],
  };
  resetRuntimeDb(fixture);
  resetRuntimeSdk();

  await sendPackageNotification(605);

  const sent = runtimeSdkState().sentMessages;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].parse_mode, 'HTML');
  assert.equal(
    sent[0].text,
    '<b>📦 A package for &lt;i&gt;Ada&lt;/i&gt; is waiting at &lt;b&gt;Owner &amp; Co&lt;/b&gt; (flat Flat &lt;1&gt;).</b>\n\n<b>Best pickup times:</b>\n&lt;b&gt;Evenings&lt;/b&gt;\n\n<b>Note from &lt;b&gt;Owner &amp; Co&lt;/b&gt;:</b>\nRing &lt;twice&gt; &amp; again',
  );
  assert.equal(sent[0].text.includes('<b>Owner'), false);
  const edit = runtimeSdkState().editedMessages.at(-1);
  assert.equal(edit.parse_mode, 'HTML');
  assert.equal(edit.text, '&lt;i&gt;Ada&lt;/i&gt; was notified that a package is waiting.');
});

function notificationFixture({
  planFileId = 'holder-plan-id',
  planBlob = new Uint8Array([1, 2, 3]),
  memberId = 2,
  extraMembers = [],
} = {}) {
  return {
    members: [
      { ...holder, language: 'en' },
      { ...recipient, language: 'en' },
      ...extraMembers,
    ],
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 5, apartmentId: 2, status: 'active' },
    ],
    apartments: [
      {
        id: 1,
        buildingId: 5,
        floor: '1',
        addressLabel: 'Flat 1',
        status: 'active',
        planBlob,
        planFileId,
      },
      {
        id: 2,
        buildingId: 5,
        floor: '2',
        addressLabel: 'Flat 2',
        status: 'active',
        planBlob: null,
        planFileId: 'recipient-plan-id',
      },
    ],
    delivery_aliases: [
      {
        id: 4,
        householdId: 20,
        apartmentId: 1,
        memberId: 1,
        displayLabel: 'Owner',
        normalizedSearchLabel: 'owner',
      },
      {
        id: 5,
        householdId: 30,
        apartmentId: 2,
        memberId,
        displayLabel: 'Ada',
        normalizedSearchLabel: 'ada',
      },
    ],
    pickup_preferences: [],
    packages: [],
    state_entries: [{
      id: 1,
      key: 'search:10',
      value: { results: [{ id: 5, displayLabel: 'Ada', showFlat: false }] },
      expiresAt: new Date(Date.now() + 3600 * 1000),
    }],
  };
}

async function sendPackageNotification(updateId) {
  return handleCallbackQuery({
    id: `cb-pkg-for-${updateId}`,
    from: { id: 10, language_code: 'en' },
    data: 'pkg:for:5',
    message: { message_id: 55, chat: { id: 10, type: 'private' }, text: 'results' },
  }, { update: { update_id: updateId } });
}

test('package notification sends the holding apartment plan inline to the selected member', async () => {
  const extraRecipient = {
    ...recipient,
    id: 3,
    telegramUserId: 30,
    privateChatId: 30,
    householdId: 30,
    language: 'en',
  };
  resetRuntimeDb(notificationFixture({ extraMembers: [extraRecipient] }));
  resetRuntimeSdk();

  await sendPackageNotification(611);

  assert.equal(runtimeSdkState().sentMessages.length, 0);
  const photos = runtimeSdkState().photoMessages;
  assert.equal(photos.length, 1);
  assert.equal(photos[0].chat_id, 20);
  assert.equal(photos[0].photo, 'holder-plan-id');
  assert.equal(
    photos[0].caption,
    '<b>📦 A package for Ada is waiting at Owner (flat Flat 1).</b>',
  );
  assert.deepEqual(photos[0].reply_markup.inline_keyboard, [[
    { text: '✅ Picked up', callback_data: 'pkg:picked:1' },
    { text: '📬 Packages for me', callback_data: 'pkg:mine' },
  ]]);
  const sentScreen = runtimeSdkState().editedMessages.at(-1);
  assert.equal(sentScreen.text, 'Ada was notified that a package is waiting.');
  assert.equal(JSON.stringify(sentScreen.reply_markup).includes('pkg:plan'), false);
  assert.deepEqual(runtimeTable('package_notifications').map((row) => ({
    packageId: row.packageId,
    chatId: row.chatId,
    messageId: row.messageId,
  })), [{ packageId: 1, chatId: 20, messageId: 1 }]);

  resetRuntimeSdk();
  const delivered = await handleCallbackQuery({
    id: 'cb-plan-recipient',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:plan:1',
    message: { message_id: 77, chat: { id: 20, type: 'private' }, text: 'notification' },
  }, { update: { update_id: 612 } });
  assert.deepEqual(delivered, { kind: 'sent' });
  assert.deepEqual(runtimeSdkState().deletedMessages, [{
    chat_id: 20,
    message_id: 77,
  }]);
  assert.deepEqual(runtimeSdkState().photoMessages, [{
    chat_id: 20,
    photo: 'holder-plan-id',
    caption: 'Flat 1',
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back', callback_data: 'pkg:planback' }]],
    },
  }]);

  resetRuntimeSdk();
  const back = await handleCallbackQuery({
    id: 'cb-plan-back',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:planback',
    message: {
      message_id: 79,
      chat: { id: 20, type: 'private' },
      photo: [{ file_id: 'holder-plan-id', width: 800, height: 600 }],
      caption: 'Flat 1',
    },
  }, { update: { update_id: 614 } });
  assert.match(back.text, /^<b>📬 Packages waiting for you:<\/b>/);
  assert.deepEqual(runtimeSdkState().deletedMessages, [{
    chat_id: 20,
    message_id: 79,
  }]);
  assert.equal(runtimeSdkState().sentMessages.length, 1);
  assert.match(runtimeSdkState().sentMessages[0].text, /^<b>📬 Packages waiting for you:<\/b>/);
  assert.deepEqual(runtimeSdkState().sentMessages[0].reply_markup, back.reply_markup);

  resetRuntimeSdk();
  const denied = await handleCallbackQuery({
    id: 'cb-plan-holder',
    from: { id: 10, language_code: 'en' },
    data: 'pkg:plan:1',
    message: { message_id: 78, chat: { id: 10, type: 'private' }, text: 'sent' },
  }, { update: { update_id: 613 } });
  assert.deepEqual(denied, { kind: 'forbidden' });
  assert.equal(runtimeSdkState().photoMessages.length, 0);
});

test('non-Telegram recipient alias notifies every active unpaused member and caches the plan file id', async () => {
  const secondRecipient = {
    ...recipient,
    id: 3,
    telegramUserId: 40,
    privateChatId: 40,
    householdId: 30,
    language: 'en',
  };
  const pausedRecipient = {
    ...secondRecipient,
    id: 4,
    telegramUserId: 50,
    privateChatId: 50,
    notificationsPausedAt: NOW,
  };
  resetRuntimeDb(notificationFixture({
    planFileId: null,
    planBlob: new Uint8Array([1, 2, 3]),
    memberId: null,
    extraMembers: [secondRecipient, pausedRecipient],
  }));
  resetRuntimeSdk({
    photoResult: {
      photo: [{ file_id: 'cached-holder-plan', file_unique_id: 'u1', width: 800, height: 600 }],
    },
  });

  await sendPackageNotification(621);

  const photos = runtimeSdkState().photoMessages;
  assert.deepEqual(photos.map((photo) => photo.chat_id), [20, 40]);
  assert.notEqual(photos[0].photo, 'cached-holder-plan');
  assert.equal(photos[1].photo, 'cached-holder-plan');
  assert.ok(photos.every((photo) => photo.caption.startsWith('<b>📦 A package for Ada')));
  assert.equal(runtimeTable('apartments')[0].planFileId, 'cached-holder-plan');
  assert.deepEqual(runtimeTable('package_notifications').map((row) => ({
    chatId: row.chatId,
    messageId: row.messageId,
  })), [{ chatId: 20, messageId: 1 }, { chatId: 40, messageId: 2 }]);
});

test('package notifications localize the holding flat per recipient and in the sent screen', async () => {
  const germanRecipient = {
    ...recipient,
    id: 3,
    telegramUserId: 40,
    privateChatId: 40,
    language: 'de',
  };
  const fixture = notificationFixture({
    planFileId: null,
    planBlob: null,
    memberId: null,
    extraMembers: [germanRecipient],
  });
  fixture.members[0].language = 'de';
  fixture.apartments[0].addressLabels = {
    en: 'English flat 1',
    de: 'Deutsche Wohnung 1',
  };
  fixture.apartments[1].addressLabels = {
    de: 'Deutsche Wohnung 2',
  };
  fixture.state_entries[0].value = {
    results: [{ id: 5, displayLabel: 'Ada', showFlat: true }],
  };
  resetRuntimeDb(fixture);
  resetRuntimeSdk();

  await sendPackageNotification(661);

  const textsByChat = new Map(
    runtimeSdkState().sentMessages.map((message) => [message.chat_id, message.text]),
  );
  assert.equal(
    textsByChat.get(20),
    '<b>📦 A package for Ada is waiting at Owner (flat English flat 1).</b>',
  );
  assert.equal(
    textsByChat.get(40),
    '<b>📦 Ein Paket für Ada wartet bei Owner (Wohnung Deutsche Wohnung 1).</b>',
  );
  assert.equal(
    runtimeSdkState().editedMessages.at(-1).text,
    'Ada (Wohnung Deutsche Wohnung 2) wurde benachrichtigt, dass ein Paket wartet.',
  );
});

test('search results show localized holding flats when names collide', async () => {
  const fixture = {
    members: [{ ...holder, language: 'de' }],
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 5, apartmentId: 2, status: 'active' },
      { id: 40, buildingId: 5, apartmentId: 3, status: 'active' },
    ],
    apartments: [
      { id: 1, buildingId: 5, addressLabel: 'Canonical 1', status: 'active' },
      {
        id: 2,
        buildingId: 5,
        addressLabel: 'Canonical 2',
        addressLabels: { de: 'Deutsche Wohnung 2' },
        status: 'active',
      },
      {
        id: 3,
        buildingId: 5,
        addressLabel: 'Canonical 3',
        addressLabels: { de: 'Deutsche Wohnung 3' },
        status: 'active',
      },
    ],
    delivery_aliases: [
      { id: 1, householdId: 20, apartmentId: 1, memberId: 1, displayLabel: 'Owner', normalizedSearchLabel: 'owner' },
      { id: 2, householdId: 30, apartmentId: 2, memberId: null, displayLabel: 'Ada', normalizedSearchLabel: 'ada' },
      { id: 3, householdId: 40, apartmentId: 3, memberId: null, displayLabel: 'Ada', normalizedSearchLabel: 'ada' },
    ],
    state_entries: [{
      id: 1,
      key: 'awaiting:10',
      value: { state: 'search', promptChatId: 10, promptMessageId: 9, language: 'de' },
      expiresAt: new Date(Date.now() + 3600 * 1000),
    }],
  };
  resetRuntimeDb(fixture);
  resetRuntimeSdk();

  const reply = await handleMessage({
    chat: { id: 10, type: 'private' },
    from: { id: 10, language_code: 'de' },
    text: 'Ada',
  }, { update: { update_id: 671 } });

  assert.deepEqual(reply.reply_markup.inline_keyboard.slice(0, 2), [
    [{ text: 'Ada · Wohnung Deutsche Wohnung 2', callback_data: 'pkg:for:2' }],
    [{ text: 'Ada · Wohnung Deutsche Wohnung 3', callback_data: 'pkg:for:3' }],
  ]);
});

test('plan photo caption uses the recipient language for the holding flat', async () => {
  const fixture = notificationFixture();
  fixture.members = [{ ...recipient, language: 'de' }];
  fixture.apartments[0].addressLabels = {
    en: 'English flat 1',
    de: 'Deutsche Wohnung 1',
  };
  fixture.packages = [packageRow];
  resetRuntimeDb(fixture);
  resetRuntimeSdk();

  const delivered = await handleCallbackQuery({
    id: 'cb-plan-de',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:plan:7',
    message: { message_id: 77, chat: { id: 20, type: 'private' }, text: 'notification' },
  }, { update: { update_id: 695 } });

  assert.deepEqual(delivered, { kind: 'sent' });
  assert.equal(runtimeSdkState().photoMessages[0].caption, 'Deutsche Wohnung 1');
});

test('package notification falls back to text with a plan button when photo delivery fails', async () => {
  resetRuntimeDb(notificationFixture());
  resetRuntimeSdk({ photoError: new Error('photo failed') });

  await sendPackageNotification(631);

  assert.equal(runtimeSdkState().photoMessages.length, 0);
  const sent = runtimeSdkState().sentMessages;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, 20);
  assert.match(sent[0].text, /^<b>📦 A package for Ada is waiting/);
  assert.deepEqual(sent[0].reply_markup.inline_keyboard[0], [{
    text: '🏠 View floor plan',
    callback_data: 'pkg:plan:1',
  }]);
});

function pickupFixture({ packages = [packageRow] } = {}) {
  return {
    ...notificationFixture(),
    packages,
  };
}

test('picking up from a notification deletes it and shows a detailed toast', async () => {
  resetRuntimeDb(pickupFixture());
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery({
    id: 'cb-pickup-text',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:picked:7',
    message: { message_id: 77, chat: { id: 20, type: 'private' }, text: 'notification' },
  }, { update: { update_id: 631 } });

  assert.deepEqual(runtimeSdkState().deletedMessages, [{ chat_id: 20, message_id: 77 }]);
  assert.equal(runtimeSdkState().editedMessages.length, 0);
  assert.deepEqual(runtimeSdkState().answeredCallbacks, [{
    callback_query_id: 'cb-pickup-text',
    text: '✅ Picked up package for Ada from Owner (flat Flat 1).',
  }]);
});

test('picking up from a photo notification deletes the photo message', async () => {
  resetRuntimeDb(pickupFixture());
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery({
    id: 'cb-pickup-photo',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:picked:7',
    message: {
      message_id: 77,
      chat: { id: 20, type: 'private' },
      photo: [{ file_id: 'plan-photo', width: 800, height: 600 }],
      caption: '📦 notification',
    },
  }, { update: { update_id: 641 } });

  assert.equal(runtimeSdkState().editedCaptions.length, 0);
  assert.deepEqual(runtimeSdkState().deletedMessages, [{ chat_id: 20, message_id: 77 }]);
  assert.equal(
    runtimeSdkState().answeredCallbacks.at(-1).text,
    '✅ Picked up package for Ada from Owner (flat Flat 1).',
  );
});

test('a stale pickup still deletes the notification and shows details without notifying holders', async () => {
  resetRuntimeDb(pickupFixture({ packages: [{ ...packageRow, status: 'picked_up' }] }));
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 0 });

  await handleCallbackQuery({
    id: 'cb-pickup-stale',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:picked:7',
    message: { message_id: 77, chat: { id: 20, type: 'private' }, text: 'notification' },
  }, { update: { update_id: 642 } });

  assert.equal(runtimeSdkState().sentMessages.length, 0);
  assert.deepEqual(runtimeSdkState().deletedMessages, [{ chat_id: 20, message_id: 77 }]);
  assert.equal(
    runtimeSdkState().answeredCallbacks.at(-1).text,
    '✅ Picked up package for Ada from Owner (flat Flat 1).',
  );
});

test('picking up falls back to a detailed menu screen when deleting the notification fails', async () => {
  resetRuntimeDb(pickupFixture());
  resetRuntimeSdk({ deleteError: new Error('delete failed') });
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery({
    id: 'cb-pickup-delete-failed',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:picked:7',
    message: { message_id: 77, chat: { id: 20, type: 'private' }, text: 'notification' },
  }, { update: { update_id: 643 } });

  assert.equal(runtimeSdkState().deletedMessages.length, 0);
  assert.equal(runtimeSdkState().editedMessages.length, 1);
  assert.equal(
    runtimeSdkState().editedMessages[0].text,
    '✅ Picked up package for Ada from Owner (flat Flat 1).',
  );
  assert.deepEqual(runtimeSdkState().editedMessages[0].reply_markup, {
    inline_keyboard: [[{ text: '🏠 Menu', callback_data: 'menu:main' }]],
  });
  assert.equal(
    runtimeSdkState().answeredCallbacks.at(-1).text,
    '✅ Picked up package for Ada from Owner (flat Flat 1).',
  );
});

test('the pickup toast stays within the Telegram callback text limit', async () => {
  const fixture = pickupFixture({
    packages: [{ ...packageRow, recipientLabel: 'R'.repeat(50) }],
  });
  fixture.apartments[0].addressLabel = 'A'.repeat(160);
  resetRuntimeDb(fixture);
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery({
    id: 'cb-pickup-long-toast',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:picked:7',
    message: { message_id: 77, chat: { id: 20, type: 'private' }, text: 'notification' },
  }, { update: { update_id: 645 } });

  assert.equal(runtimeSdkState().answeredCallbacks.at(-1).text.length, 200);
});

test('picking up from Packages for me refreshes the screen and shows a detailed toast', async () => {
  resetRuntimeDb(pickupFixture());
  resetRuntimeSdk();
  queueRawRunResult({ rowsAffected: 1 });

  await handleCallbackQuery({
    id: 'cb-pickup-mine',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:picked:7',
    message: {
      message_id: 78,
      chat: { id: 20, type: 'private' },
      text: 'Packages waiting for you:',
    },
  }, { update: { update_id: 644 } });

  assert.equal(runtimeSdkState().deletedMessages.length, 0);
  assert.equal(runtimeSdkState().editedMessages.length, 1);
  assert.equal(
    runtimeSdkState().answeredCallbacks.at(-1).text,
    '✅ Picked up package for Ada from Owner (flat Flat 1).',
  );
});

test('packages-for-me shows a floor plan button only for waiting packages whose holding flat has a plan', async () => {
  const fixture = pickupFixture();
  resetRuntimeDb({
    ...fixture,
    members: [
      ...fixture.members,
      {
        ...holder,
        id: 5,
        telegramUserId: 40,
        privateChatId: 40,
        householdId: 40,
        language: 'en',
      },
    ],
    households: [
      ...fixture.households,
      { id: 40, buildingId: 5, apartmentId: 3, status: 'active' },
    ],
    apartments: [
      ...fixture.apartments,
      {
        id: 3,
        buildingId: 5,
        floor: '3',
        addressLabel: 'Flat 3',
        status: 'active',
        planBlob: null,
        planFileId: null,
      },
    ],
    delivery_aliases: [
      ...fixture.delivery_aliases,
      {
        id: 6,
        householdId: 40,
        apartmentId: 3,
        memberId: 5,
        displayLabel: 'Ben',
        normalizedSearchLabel: 'ben',
      },
    ],
    packages: [
      packageRow,
      {
        ...packageRow,
        id: 8,
        holdingHouseholdId: 40,
      },
    ],
  });
  resetRuntimeSdk();

  await handleCallbackQuery({
    id: 'cb-mine-plan',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:mine',
    message: { message_id: 79, chat: { id: 20, type: 'private' }, text: 'menu' },
  }, { update: { update_id: 643 } });

  const screen = runtimeSdkState().editedMessages.at(-1);
  assert.equal(
    screen.text,
    '<b>📬 Packages waiting for you:</b>\n\n📦 <b>Held by Owner</b> (flat Flat 1)\n🕒 Received Mon 12:00\n\n📦 <b>Held by Ben</b> (flat Flat 3)\n🕒 Received Mon 12:00',
  );
  assert.deepEqual(screen.reply_markup.inline_keyboard, [
    [{ text: '🏠 Floor plan · Owner', callback_data: 'pkg:plan:7' }],
    [{ text: '✅ Picked up from Owner', callback_data: 'pkg:picked:7' }],
    [{ text: '✅ Picked up from Ben', callback_data: 'pkg:picked:8' }],
    [{ text: '⬅️ Back', callback_data: 'pkg:home' }],
  ]);

  resetRuntimeSdk();
  const delivered = await handleCallbackQuery({
    id: 'cb-mine-plan-open',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:plan:7',
    message: { message_id: 79, chat: { id: 20, type: 'private' }, text: screen.text },
  }, { update: { update_id: 644 } });

  assert.deepEqual(delivered, { kind: 'sent' });
  assert.deepEqual(runtimeSdkState().deletedMessages, [{
    chat_id: 20,
    message_id: 79,
  }]);
  assert.deepEqual(runtimeSdkState().photoMessages, [{
    chat_id: 20,
    photo: 'holder-plan-id',
    caption: 'Flat 1',
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back', callback_data: 'pkg:planback' }]],
    },
  }]);
});

test('packages-for-me localizes the holding flat and fallback holder name', async () => {
  resetRuntimeDb({
    members: [{ ...recipient, language: 'de' }],
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 5, apartmentId: 2, status: 'active' },
    ],
    apartments: [
      {
        id: 1,
        buildingId: 5,
        addressLabel: 'ground floor, entrance left door',
        addressLabels: { de: 'Erdgeschoss, Eingang linke Tür' },
        status: 'active',
      },
      { id: 2, buildingId: 5, addressLabel: 'Flat 2', status: 'active' },
    ],
    delivery_aliases: [],
    packages: [packageRow],
  });
  resetRuntimeSdk();

  await handleCallbackQuery({
    id: 'cb-mine-de',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:mine',
    message: { message_id: 79, chat: { id: 20, type: 'private' }, text: 'menu' },
  }, { update: { update_id: 681 } });

  const screen = runtimeSdkState().editedMessages.at(-1);
  assert.equal(
    screen.text,
    '<b>📬 Wartende Pakete für dich:</b>\n\n📦 <b>Bei Erdgeschoss, Eingang linke Tür</b> (Wohnung Erdgeschoss, Eingang linke Tür)\n🕒 Erhalten Mo. 12:00',
  );
});

test('packages-for-me from a photo notification opens a fresh text screen', async () => {
  resetRuntimeDb({
    members: [{ ...recipient, language: 'en' }],
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 5, apartmentId: 2, status: 'active' },
    ],
    apartments: [
      { id: 1, buildingId: 5, addressLabel: 'Flat 1', status: 'active' },
      { id: 2, buildingId: 5, addressLabel: 'Flat 2', status: 'active' },
    ],
    delivery_aliases: [],
    packages: [packageRow],
  });
  resetRuntimeSdk();

  await handleCallbackQuery({
    id: 'cb-mine-photo',
    from: { id: 20, language_code: 'en' },
    data: 'pkg:mine',
    message: {
      message_id: 77,
      chat: { id: 20, type: 'private' },
      photo: [{ file_id: 'plan-photo', width: 800, height: 600 }],
      caption: '📦 notification',
    },
  }, { update: { update_id: 651 } });

  assert.equal(runtimeSdkState().editedMessages.length, 0);
  assert.equal(runtimeSdkState().editedCaptions.length, 0);
  const sent = runtimeSdkState().sentMessages;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, 20);
  assert.match(sent[0].text, /^<b>📬 Packages waiting for you:<\/b>/);
});

test('organizer photo message returns the selected plan file id without writing plan state', async () => {
  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      organizerTelegramUserId: 900,
      updatedAt: NOW,
    }],
    apartments: [{ id: 1, planBlob: null, planFileId: null }],
    state_entries: [],
  });
  resetRuntimeSdk();

  const logs = [];
  const originalInfo = console.info;
  console.info = (line) => logs.push(line);
  let reply;
  try {
    reply = await handleMessage(organizerPhotoMessage(), { update: { update_id: 801 } });
  } finally {
    console.info = originalInfo;
  }

  assert.deepEqual(reply, { chat_id: 900, text: 'selected-id' });
  assert.equal(runtimeSdkState().sentMessages.length, 1);
  assert.equal(runtimeSdkState().sentMessages[0].text, 'selected-id');
  assert.equal(runtimeTable('apartments')[0].planBlob, null);
  assert.equal(runtimeTable('apartments')[0].planFileId, null);
  assert.equal(
    runtimeDbCalls('update').some((call) => call.table === 'apartments'),
    false,
  );
  assert.equal(logs.join('\n').includes('selected-id'), false);
  assert.ok(logs.some((line) => line.includes('organizer_plan_file_id')));
});

test('non-organizer, unset-organizer, group, document, and malformed photo messages are ignored', async () => {
  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      organizerTelegramUserId: 900,
      updatedAt: NOW,
    }],
    state_entries: [],
  });
  resetRuntimeSdk();

  assert.equal(await handleMessage(organizerPhotoMessage(901)), null);
  assert.equal(
    await handleMessage(organizerPhotoMessage(900, {
      chat: { id: 900, type: 'group' },
    })),
    null,
  );
  assert.equal(
    await handleMessage({
      chat: { id: 900, type: 'private' },
      from: { id: 900, language_code: 'en' },
      document: { file_id: 'document-id', file_name: 'plan.jpg' },
    }),
    null,
  );
  assert.equal(await handleMessage(organizerPhotoMessage(900, { photo: [] })), null);
  assert.equal(
    await handleMessage(organizerPhotoMessage(900, {
      chat: { id: 901, type: 'private' },
    })),
    null,
  );
  assert.equal(
    await handleMessage(organizerPhotoMessage(900, {
      photo: [
        { file_id: 'valid-id', width: 800, height: 600 },
        { file_id: 'malformed-id', width: 0, height: 10 },
      ],
    })),
    null,
  );
  assert.equal(runtimeSdkState().sentMessages.length, 0);

  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      updatedAt: NOW,
    }],
    state_entries: [],
  });
  resetRuntimeSdk();
  assert.equal(await handleMessage(organizerPhotoMessage(900)), null);
  assert.equal(runtimeSdkState().sentMessages.length, 0);
});

test('duplicate organizer photo updates are deduplicated', async () => {
  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      organizerTelegramUserId: 900,
      updatedAt: NOW,
    }],
    state_entries: [],
  });
  resetRuntimeSdk();

  const first = await handleMessage(organizerPhotoMessage(), { update: { update_id: 802 } });
  const second = await handleMessage(organizerPhotoMessage(), { update: { update_id: 802 } });

  assert.deepEqual(first, { chat_id: 900, text: 'selected-id' });
  assert.equal(second, null);
  assert.equal(runtimeSdkState().sentMessages.length, 1);
});

test('adding or renaming to an alias already used in the apartment keeps the prompt active', async () => {
  const member = {
    ...holder,
    id: 1,
    telegramUserId: 10,
    privateChatId: 10,
    householdId: 20,
    buildingId: 5,
    language: 'en',
  };
  const base = {
    members: [member],
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 5, apartmentId: 1, status: 'active' },
    ],
    delivery_aliases: [
      {
        id: 1,
        householdId: 30,
        apartmentId: 1,
        memberId: null,
        displayLabel: 'Müller',
        normalizedSearchLabel: 'muller',
      },
      {
        id: 2,
        householdId: 20,
        apartmentId: 1,
        memberId: null,
        displayLabel: 'Bo',
        normalizedSearchLabel: 'bo',
      },
    ],
    state_entries: [{
      id: 1,
      key: 'awaiting:10',
      value: { state: 'hh_add', promptChatId: 10, promptMessageId: 50 },
      expiresAt: new Date(Date.now() + 3600 * 1000),
    }],
  };
  resetRuntimeDb(base);
  resetRuntimeSdk();

  const addReply = await handleMessage(privateMessage('MULLER', 10), {});
  assert.equal(addReply.text, 'That name is already used in this apartment. Please choose another.');
  assert.equal(
    runtimeTable('state_entries').find((entry) => entry.key === 'awaiting:10').value.state,
    'hh_add',
  );
  assert.equal(runtimeTable('delivery_aliases').length, 2);

  resetRuntimeDb({
    ...base,
    state_entries: [{
      id: 1,
      key: 'awaiting:10',
      value: { state: 'hh_edit:2', aliasId: 2, promptChatId: 10, promptMessageId: 50 },
      expiresAt: new Date(Date.now() + 3600 * 1000),
    }],
  });
  resetRuntimeSdk();
  const editReply = await handleMessage(privateMessage('Muller', 10), {});
  assert.equal(editReply.text, 'That name is already used in this apartment. Please choose another.');
  assert.equal(
    runtimeTable('state_entries').find((entry) => entry.key === 'awaiting:10').value.state,
    'hh_edit:2',
  );
  assert.equal(
    runtimeTable('delivery_aliases').find((alias) => alias.id === 2).displayLabel,
    'Bo',
  );
});

test('onboarding duplicate name in the apartment keeps the invitation pending for a retry', async () => {
  const token = 'M6WdzMxoXpE-g5SAfgNeTQ';
  const privacyPolicyUrl = 'https://resident.example/policy/opaque-path';
  const tables = await onboardingTables(token, privacyPolicyUrl);
  tables.households.push({
    id: 2,
    buildingId: 1,
    apartmentId: 1,
    status: 'active',
  });
  tables.delivery_aliases = [{
    id: 1,
    householdId: 2,
    apartmentId: 1,
    memberId: null,
    displayLabel: 'Müller',
    normalizedSearchLabel: 'muller',
  }];
  resetRuntimeDb(tables);
  resetRuntimeSdk();
  const pendingUser = 456;

  const consent = await handleMessage({
    chat: { id: pendingUser, type: 'private' },
    from: { id: pendingUser, language_code: 'en' },
    text: `/start ${token}`,
  }, {});
  assert.match(consent.text, /Welcome!/);
  await handleCallbackQuery({
    id: 'cb-consent',
    from: { id: pendingUser, language_code: 'en' },
    data: 'consent:yes',
    message: { message_id: 10, chat: { id: pendingUser, type: 'private' }, text: 'consent' },
  }, { update: { update_id: 701 } });

  queueRawRunResult({ rowsAffected: 1 });
  const duplicate = await handleMessage({
    chat: { id: pendingUser, type: 'private' },
    from: { id: pendingUser, language_code: 'en' },
    text: 'MULLER',
  }, { update: { update_id: 702 } });
  assert.equal(duplicate.text, 'That name is already used in this apartment. Please choose another.');
  assert.equal(runtimeTable('members').length, 0);
  assert.equal(runtimeTable('delivery_aliases').length, 1);
  assert.equal(
    runtimeTable('state_entries').find((entry) => entry.key === `awaiting:${pendingUser}`).value.state,
    'name',
  );
  assert.ok(runtimeTable('state_entries').some((entry) => entry.key === `onboarding:${pendingUser}`));
  assert.equal(runtimeTable('invitations')[0].consumedAt ?? null, null);

  queueRawRunResult({ rowsAffected: 1 });
  const flatConfirm = await handleMessage({
    chat: { id: pendingUser, type: 'private' },
    from: { id: pendingUser, language_code: 'en' },
    text: 'New Name',
  }, { update: { update_id: 703 } });
  assert.match(flatConfirm.text, /Is this your flat\?/);
  assert.equal(runtimeTable('members').length, 1);
  assert.equal(runtimeTable('delivery_aliases').length, 2);
});

test('household invite button issues a 48-hour delegated invitation link and a forwardable invite', async () => {
  const member = { ...holder, language: 'en' };
  resetRuntimeDb({
    members: [member],
    households: [{
      id: 20,
      buildingId: 5,
      apartmentId: 1,
      status: 'active',
    }],
    invitations: [],
    state_entries: [],
  });
  resetRuntimeSdk();

  await handleCallbackQuery({
    id: 'cb-invite',
    from: { id: 10, language_code: 'en' },
    data: 'hh:invite',
    message: { message_id: 40, chat: { id: 10, type: 'private' }, text: 'add' },
  }, { update: { update_id: 704 } });

  const { editedMessages, sentMessages } = runtimeSdkState();
  assert.equal(editedMessages.length, 1);
  assert.equal(sentMessages.length, 1);
  assert.equal(
    editedMessages[0].text,
    'Forward the next message to the person you want to add to your household.',
  );
  assert.deepEqual(editedMessages[0].reply_markup, {
    inline_keyboard: [[{ text: '⬅️ Back', callback_data: 'hh:open' }]],
  });
  assert.match(
    sentMessages[0].text,
    /^Hi! I'm using PaketPing\. When a neighbour takes in a package for you, the bot lets you know — and when you take one in for them, it lets them know too\. Join here:\n\n/,
  );
  assert.match(sentMessages[0].text, /https:\/\/t\.me\/paketping_test_bot\?start=[A-Za-z0-9_-]{22}/);
  assert.match(sentMessages[0].text, /\n\nWorks once · expires in 48 hours$/);
  assert.equal(sentMessages[0].reply_markup, undefined);
  assert.equal(runtimeTable('invitations')[0].purpose, 'delegated');
});

function historyFixture() {
  const picked = {
    ...packageRow,
    status: 'picked_up',
    pickedUpAt: new Date('2026-06-01T10:00:00.000Z'),
  };
  return {
    members: [{ ...recipient, language: 'en' }],
    households: [
      { id: 20, buildingId: 5, apartmentId: 1, status: 'active' },
      { id: 30, buildingId: 5, apartmentId: 2, status: 'active' },
    ],
    apartments: [
      { id: 1, buildingId: 5, addressLabel: 'Flat 1', status: 'active' },
      { id: 2, buildingId: 5, addressLabel: 'Flat 2', status: 'active' },
    ],
    delivery_aliases: [
      {
        id: 4,
        householdId: 20,
        apartmentId: 1,
        memberId: null,
        displayLabel: 'Owner',
        normalizedSearchLabel: 'owner',
      },
    ],
    packages: [
      { ...picked, id: 8, holdingHouseholdId: 30, recipientHouseholdId: 20, recipientLabel: 'Bo' },
      picked,
      { ...packageRow, id: 9 },
      { ...picked, id: 10, status: 'cancelled', pickedUpAt: null, cancelledAt: NOW },
    ],
  };
}

test('history chooser opens and received history lists only picked-up packages with holder names', async () => {
  resetRuntimeDb(historyFixture());
  resetRuntimeSdk();

  const chooser = await handleCallbackQuery({
    id: 'cb-hist-open',
    from: { id: 20, language_code: 'en' },
    data: 'hist:open',
    message: { message_id: 80, chat: { id: 20, type: 'private' }, text: 'menu' },
  }, { update: { update_id: 801 } });
  assert.equal(chooser.text, 'What would you like to see?');
  assert.deepEqual(chooser.reply_markup.inline_keyboard[0], [
    { text: '📥 Received', callback_data: 'hist:received:1' },
    { text: '📦 Held for others', callback_data: 'hist:held:1' },
  ]);

  const received = await handleCallbackQuery({
    id: 'cb-hist-received',
    from: { id: 20, language_code: 'en' },
    data: 'hist:received:1',
    message: { message_id: 81, chat: { id: 20, type: 'private' }, text: 'history' },
  }, { update: { update_id: 802 } });
  assert.equal(
    received.text,
    '<b>Packages you received:</b>\n\n• Held by Owner (flat Flat 1) · picked up 01.06.2026 12:00',
  );
});

test('received history localizes the holding flat and fallback holder name', async () => {
  const fixture = historyFixture();
  fixture.members = [{ ...recipient, language: 'de' }];
  fixture.apartments[0].addressLabel = 'ground floor, entrance left door';
  fixture.apartments[0].addressLabels = { de: 'Erdgeschoss, Eingang linke Tür' };
  fixture.delivery_aliases = [];
  resetRuntimeDb(fixture);
  resetRuntimeSdk();

  const received = await handleCallbackQuery({
    id: 'cb-hist-de',
    from: { id: 20, language_code: 'en' },
    data: 'hist:received:1',
    message: { message_id: 81, chat: { id: 20, type: 'private' }, text: 'history' },
  }, { update: { update_id: 691 } });

  assert.equal(
    received.text,
    '<b>Deine erhaltenen Pakete:</b>\n\n• Aufbewahrt von Erdgeschoss, Eingang linke Tür (Wohnung Erdgeschoss, Eingang linke Tür) · abgeholt 01.06.2026 12:00',
  );
});

test('held history uses the snapshotted recipient label and paginates', async () => {
  const fixture = historyFixture();
  fixture.members = [{ ...holder, language: 'en' }];
  fixture.packages = Array.from({ length: 11 }, (_, index) => ({
    ...packageRow,
    id: index + 1,
    status: 'picked_up',
    recipientLabel: `Guest ${index + 1}`,
    pickedUpAt: new Date(Date.UTC(2026, 5, 1, 10 - index)),
  }));
  fixture.delivery_aliases = [];
  resetRuntimeDb(fixture);
  resetRuntimeSdk();

  const first = await handleCallbackQuery({
    id: 'cb-hist-held',
    from: { id: 10, language_code: 'en' },
    data: 'hist:held:1',
    message: { message_id: 82, chat: { id: 10, type: 'private' }, text: 'history' },
  }, { update: { update_id: 803 } });
  assert.match(first.text, /^<b>Packages you held for others:<\/b>\n\n• For Guest 1 · picked up 01\.06\.2026 12:00/);
  assert.deepEqual(first.reply_markup.inline_keyboard[0], [
    { text: 'Next ➡️', callback_data: 'hist:held:2' },
  ]);

  const second = await handleCallbackQuery({
    id: 'cb-hist-held-2',
    from: { id: 10, language_code: 'en' },
    data: 'hist:held:2',
    message: { message_id: 83, chat: { id: 10, type: 'private' }, text: 'history' },
  }, { update: { update_id: 804 } });
  assert.match(second.text, /For Guest 11 · picked up/);
  assert.deepEqual(second.reply_markup.inline_keyboard, [
    [{ text: '⬅️ Previous', callback_data: 'hist:held:1' }],
    [{ text: '⬅️ Back', callback_data: 'hist:open' }],
  ]);
});

test('history callbacks reject inactive members', async () => {
  const fixture = historyFixture();
  fixture.members = [{ ...recipient, status: 'revoked', language: 'en' }];
  resetRuntimeDb(fixture);
  resetRuntimeSdk();

  const reply = await handleCallbackQuery({
    id: 'cb-hist-revoked',
    from: { id: 20, language_code: 'en' },
    data: 'hist:received:1',
    message: { message_id: 84, chat: { id: 20, type: 'private' }, text: 'history' },
  }, { update: { update_id: 805 } });
  assert.equal(
    reply.text,
    'This invitation link is invalid or no longer available.',
  );
});
