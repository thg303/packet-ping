import test from 'node:test';
import assert from 'node:assert/strict';

import {
  accountDeleteConfirmScreen,
  accountDeletedScreen,
  accountScreen,
  consentScreen,
  fallbackScreen,
  flatConfirmScreen,
  historyMenuScreen,
  historyScreen,
  householdAddScreen,
  householdEditScreen,
  householdRemoveScreen,
  householdRenameScreen,
  householdScreen,
  invitationInvalidScreen,
  inviteScreen,
  isMineScreenText,
  mainMenuScreen,
  mineScreen,
  nameScreen,
  packageMarkedScreen,
  packageNotificationScreen,
  pickupNoteEditScreen,
  pickupScreen,
  pickupTimesEditScreen,
  receivedScreen,
  searchResultsScreen,
  sentScreen,
} from '../tgcloud/lib/domain/screens.js';

test('builds the consent screen with the hosted privacy policy URL and agree callback', () => {
  assert.deepEqual(consentScreen('en', 'https://example.test/privacy'), {
    text: 'Welcome! This bot tells your neighbours when a package for them has arrived.\n\nIt stores your name, your flat, and your Telegram ID. Neighbours can find you by name. Read the privacy policy before you continue.',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔒 Privacy policy', url: 'https://example.test/privacy' }],
        [{ text: '✅ I agree', callback_data: 'consent:yes' }],
      ],
    },
  });
});

test('builds the name screen copy', () => {
  assert.deepEqual(nameScreen('en'), {
    text: "What's your name?\nNeighbours find you by it, so a first name is enough. You can change it later.",
  });
});

test('builds the flat confirmation screen from the apartment flat', () => {
  assert.deepEqual(flatConfirmScreen('en', 'Example flat 3'), {
    text: 'Is this your flat?\nExample flat 3\n\nIf this is wrong, contact the organizer.',
    reply_markup: {
      inline_keyboard: [
        [{ text: "✅ Yes, that's my flat", callback_data: 'onboarding:flat:confirm' }],
      ],
    },
  });
});

test('builds the main menu with the UI_SPEC actions and callback data', () => {
  assert.deepEqual(mainMenuScreen('en', 'Ada'), {
    text: 'Hi Ada! What would you like to do?',
    reply_markup: {
      inline_keyboard: [
        [
          { text: '📦 I received a package', callback_data: 'pkg:new' },
          { text: '📬 Packages for me', callback_data: 'pkg:mine' },
        ],
        [
          { text: '🏠 My household', callback_data: 'hh:open' },
          { text: '🕒 Pickup times', callback_data: 'times:open' },
        ],
        [
          { text: '📜 History', callback_data: 'hist:open' },
          { text: '⚙️ Account', callback_data: 'acct:open' },
        ],
        [
          { text: '🔒 Privacy and legal', callback_data: 'legal:open' },
        ],
      ],
    },
  });
  assert.equal(mainMenuScreen('en', null).text, 'Hi! What would you like to do?');
});

test('builds the household screen with Telegram member markers and actions', () => {
  const aliases = [
    { id: 1, displayLabel: 'Ada', memberId: 7 },
    { id: 3, displayLabel: 'Bo', memberId: 8 },
    { id: 2, displayLabel: 'Guest', memberId: null },
  ];
  assert.deepEqual(householdScreen('en', aliases, 7), {
    text: 'Your household:\n\nAda (you)\nBo 📱\nGuest\n\nNeighbours can find everyone listed here by name. Every active member receives notifications in their own chat.',
    reply_markup: {
      inline_keyboard: [
        [
          { text: '➕ Add person', callback_data: 'hh:add' },
          { text: '✏️ Edit name', callback_data: 'hh:edit' },
        ],
        [{ text: '➖ Remove person', callback_data: 'hh:remove' }],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
});

test('builds the household add and edit prompts', () => {
  assert.deepEqual(householdAddScreen('en'), {
    text: 'Who lives with you?\nEnter the name of a non-Telegram occupant, or invite a Telegram member with a link.',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔗 Invite with a link', callback_data: 'hh:invite' }],
        [{ text: '⬅️ Cancel', callback_data: 'hh:open' }],
      ],
    },
  });
  assert.deepEqual(householdEditScreen('en', 'Ada'), {
    text: 'Enter the new name for Ada.',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Cancel', callback_data: 'hh:open' }]],
    },
  });
});

test('builds the household rename picker with per-alias callbacks and Telegram markers', () => {
  assert.deepEqual(householdRenameScreen('en', [
    { id: 3, displayLabel: 'Ada', memberId: 7 },
    { id: 5, displayLabel: 'Bo', memberId: 8 },
    { id: 4, displayLabel: 'Guest', memberId: null },
  ], 7), {
    text: 'Whose name do you want to change?',
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Ada (you)', callback_data: 'hh:edit:3' }],
        [{ text: 'Bo 📱', callback_data: 'hh:edit:5' }],
        [{ text: 'Guest', callback_data: 'hh:edit:4' }],
        [{ text: '⬅️ Back', callback_data: 'hh:open' }],
      ],
    },
  });
});

test('builds the household remove picker for removable aliases only', () => {
  assert.deepEqual(householdRemoveScreen('en', [{ id: 4, displayLabel: 'Guest', memberId: null }]), {
    text: "Who should be removed?\nTelegram members' own names can't be removed; those members leave from Account.",
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Guest', callback_data: 'hh:rm:4' }],
        [{ text: '⬅️ Back', callback_data: 'hh:open' }],
      ],
    },
  });
  assert.deepEqual(householdRemoveScreen('en', []), {
    text: "No other names can be removed. Telegram members' names are removed by leaving from Account.",
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back', callback_data: 'hh:open' }]],
    },
  });
});

test('builds the pickup screen with values, empty copy, and conditional remove note', () => {
  assert.deepEqual(pickupScreen('en', { times: 'Mon-Fri 18:00', note: 'Ring twice' }), {
    text: 'Your pickup info:\n\nBest times:\nMon-Fri 18:00\n\nNote:\nRing twice\n\nNeighbours holding a package for you see this.',
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🕒 Edit times', callback_data: 'times:edit' },
          { text: '💬 Edit note', callback_data: 'times:note' },
        ],
        [{ text: '🗑 Remove note', callback_data: 'times:note:rm' }],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
  assert.deepEqual(pickupScreen('en', { times: null, note: null }), {
    text: 'Your pickup info:\n\nBest times:\nNot set yet.\n\nNote:\nNo note yet.\n\nNeighbours holding a package for you see this.',
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🕒 Edit times', callback_data: 'times:edit' },
          { text: '💬 Edit note', callback_data: 'times:note' },
        ],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
});

test('builds pickup edit prompts with current value or fallback', () => {
  assert.deepEqual(pickupTimesEditScreen('en', 'Mon-Fri 18:00'), {
    text: 'When can you pick up packages?\nCurrent: Mon-Fri 18:00',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Cancel', callback_data: 'times:open' }]],
    },
  });
  assert.deepEqual(pickupTimesEditScreen('en', null), {
    text: 'When can you pick up packages?',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Cancel', callback_data: 'times:open' }]],
    },
  });
  assert.deepEqual(pickupNoteEditScreen('en', 'Ring twice'), {
    text: "Write a note for whoever holds your package.\nCurrent: Ring twice\n\nNeighbours holding your package can see it. Don't include anything sensitive, like when you're away.",
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Cancel', callback_data: 'times:open' }]],
    },
  });
  assert.deepEqual(pickupNoteEditScreen('en', null), {
    text: "Write a note for whoever holds your package.\nExample: Please ring twice.\n\nNeighbours holding your package can see it. Don't include anything sensitive, like when you're away.",
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Cancel', callback_data: 'times:open' }]],
    },
  });
});

test('builds received and search result screens', () => {
  assert.deepEqual(receivedScreen('en'), {
    text: 'Who is the package for?\nType part of their name.',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back', callback_data: 'menu:main' }]],
    },
  });
  assert.deepEqual(searchResultsScreen('en', 'Muller', [
    { id: 1, displayLabel: 'Müller', showFlat: true, flat: 'Flat 1' },
    { id: 4, displayLabel: 'Ada', showFlat: false, flat: 'Flat 4' },
  ]), {
    text: 'Pick the person:',
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Müller · flat Flat 1', callback_data: 'pkg:for:1' }],
        [{ text: 'Ada', callback_data: 'pkg:for:4' }],
        [{ text: '🔍 Search again', callback_data: 'pkg:new' }],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
  assert.deepEqual(searchResultsScreen('en', 'zzz', []), {
    text: 'No match for "zzz". Check the spelling and try again.',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔍 Search again', callback_data: 'pkg:new' }],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
});

test('renders apartment labels in the viewer language with canonical fallback', () => {
  const label = {
    addressLabel: 'ground floor, entrance left door',
    addressLabels: {
      de: 'Erdgeschoss, Eingang linke Tür',
    },
  };
  assert.equal(
    flatConfirmScreen('de', label).text,
    'Ist das deine Wohnung?\nErdgeschoss, Eingang linke Tür\n\nWenn das nicht stimmt, kontaktiere den Organisator.',
  );
  assert.equal(
    searchResultsScreen('de', 'Ada', [
      { id: 1, displayLabel: 'Ada', showFlat: true, flat: label },
    ]).reply_markup.inline_keyboard[0][0].text,
    'Ada · Wohnung Erdgeschoss, Eingang linke Tür',
  );
  assert.equal(
    sentScreen('de', { name: 'Ada', flat: label }).text,
    'Ada (Wohnung Erdgeschoss, Eingang linke Tür) wurde benachrichtigt, dass ein Paket wartet.',
  );
  assert.equal(
    packageNotificationScreen('de', {
      personName: 'Ada',
      holderName: null,
      holderFlat: label,
      packageId: 42,
    }).text,
    '📦 Ein Paket für Ada wartet bei Erdgeschoss, Eingang linke Tür (Wohnung Erdgeschoss, Eingang linke Tür).',
  );
  const mine = mineScreen('de', [{
    id: 42,
    holderName: null,
    holderFlat: label,
    receivedTime: 'Mo 18:05',
    hasPlan: false,
  }]);
  assert.equal(
    mine.text,
    '📬 Wartende Pakete für dich:\n\n📦 Bei Erdgeschoss, Eingang linke Tür (Wohnung Erdgeschoss, Eingang linke Tür)\n🕒 Erhalten Mo 18:05',
  );
  assert.deepEqual(mine.reply_markup.inline_keyboard[0], [
    { text: '✅ Abgeholt von Erdgeschoss, Eingang linke Tür', callback_data: 'pkg:picked:42' },
  ]);
  assert.equal(
    historyScreen('de', 'received', [{
      holderName: null,
      holderFlat: label,
      pickedUpTime: '01.06.2026 12:00',
    }]).text,
    'Deine erhaltenen Pakete:\n\nAufbewahrt von Erdgeschoss, Eingang linke Tür (Wohnung Erdgeschoss, Eingang linke Tür) · abgeholt 01.06.2026 12:00',
  );
  assert.equal(
    packageMarkedScreen('de', {
      personName: 'Ada',
      holderName: 'Owner',
      holderFlat: label,
    }).text,
    '✅ Paket für Ada bei Owner (Wohnung Erdgeschoss, Eingang linke Tür) abgeholt.',
  );
  assert.equal(
    flatConfirmScreen('tr', label).text,
    'Daireniz bu mu?\nground floor, entrance left door\n\nBu yanlışsa organizatörle iletişime geçin.',
  );
});

test('builds the sent screen with optional duplicate flat', () => {
  assert.deepEqual(sentScreen('en', { name: 'Müller', flat: 'Flat 1' }), {
    text: 'Müller (flat Flat 1) was notified that a package is waiting.',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back to menu', callback_data: 'menu:main' }]],
    },
  });
  assert.deepEqual(sentScreen('en', { name: 'Ada', flat: null }), {
    text: 'Ada was notified that a package is waiting.',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back to menu', callback_data: 'menu:main' }]],
    },
  });
});

test('builds the package notification message and buttons', () => {
  assert.deepEqual(packageNotificationScreen('en', {
    personName: 'Müller',
    holderName: 'Ada',
    holderFlat: 'Flat 2',
    packageId: 42,
  }), {
    text: '📦 A package for Müller is waiting at Ada (flat Flat 2).',
    reply_markup: {
      inline_keyboard: [[
        { text: '✅ Picked up', callback_data: 'pkg:picked:42' },
        { text: '📬 Packages for me', callback_data: 'pkg:mine' },
      ]],
    },
  });
});

test('adds a floor plan button to the package notification when the holding apartment has a plan', () => {
  assert.deepEqual(packageNotificationScreen('en', {
    personName: 'Müller',
    holderName: 'Ada',
    holderFlat: 'Flat 2',
    packageId: 42,
    planPackageId: 42,
  }), {
    text: '📦 A package for Müller is waiting at Ada (flat Flat 2).',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🏠 View floor plan', callback_data: 'pkg:plan:42' }],
        [
          { text: '✅ Picked up', callback_data: 'pkg:picked:42' },
          { text: '📬 Packages for me', callback_data: 'pkg:mine' },
        ],
      ],
    },
  });
});

test('adds holder pickup times and note to the package notification when set', () => {
  assert.deepEqual(packageNotificationScreen('en', {
    personName: 'Müller',
    holderName: 'Ada',
    holderFlat: 'Flat 2',
    holderTimes: 'Evenings',
    holderNote: 'Ring twice',
    packageId: 42,
  }), {
    text: '📦 A package for Müller is waiting at Ada (flat Flat 2).\n\nBest pickup times:\nEvenings\n\nNote from Ada:\nRing twice',
    reply_markup: {
      inline_keyboard: [[
        { text: '✅ Picked up', callback_data: 'pkg:picked:42' },
        { text: '📬 Packages for me', callback_data: 'pkg:mine' },
      ]],
    },
  });
});

test('builds the mine screen with package cards and plan buttons only when plans exist', () => {
  const populated = mineScreen('en', [
    {
      id: 42,
      holderName: 'Ada',
      holderFlat: 'Flat 1',
      receivedTime: 'Mon 18:05',
      hasPlan: true,
    },
    {
      id: 43,
      holderName: 'Ben',
      holderFlat: 'Flat 2',
      receivedTime: 'Tue 09:00',
      hasPlan: false,
    },
  ]);
  assert.deepEqual(populated, {
    text: '📬 Packages waiting for you:\n\n📦 Held by Ada (flat Flat 1)\n🕒 Received Mon 18:05\n\n📦 Held by Ben (flat Flat 2)\n🕒 Received Tue 09:00',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🏠 Floor plan · Ada', callback_data: 'pkg:plan:42' }],
        [{ text: '✅ Picked up from Ada', callback_data: 'pkg:picked:42' }],
        [{ text: '✅ Picked up from Ben', callback_data: 'pkg:picked:43' }],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
  assert.equal(isMineScreenText(populated.text), true);
  assert.equal(isMineScreenText('Packages waiting for you:\n\nHeld by Ada'), true);
  assert.deepEqual(mineScreen('en', []), {
    text: 'No packages are waiting for you.',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back', callback_data: 'menu:main' }]],
    },
  });
  assert.equal(isMineScreenText('No packages are waiting for you.'), true);
  assert.equal(isMineScreenText('📦 A package for Ada is waiting.'), false);
});

test('isolates mixed-direction Arabic labels, numbers, and buttons while preserving callbacks', () => {
  const results = searchResultsScreen('ar', 'Ada', [
    { id: 1, displayLabel: 'Müller', showFlat: true, flat: '3B' },
    { id: 4, displayLabel: 'ليلى', showFlat: false, flat: '4' },
  ]);
  assert.equal(results.text, 'اختر الشخص:');
  assert.deepEqual(results.reply_markup.inline_keyboard[0], [
    { text: '\u2068Müller\u2069 · شقة \u20683B\u2069', callback_data: 'pkg:for:1' },
  ]);
  assert.deepEqual(results.reply_markup.inline_keyboard[1], [
    { text: '\u2068ليلى\u2069', callback_data: 'pkg:for:4' },
  ]);

  const mine = mineScreen('ar', [{
    id: 42,
    holderName: 'Ada',
    holderFlat: '3B',
    receivedTime: 'الاثنين 18:05',
  }]);
  assert.ok(mine.text.includes('\u2068Ada\u2069'));
  assert.ok(mine.text.includes('\u20683B\u2069'));
  assert.ok(mine.text.includes('\u2068الاثنين 18:05\u2069'));
  assert.deepEqual(mine.reply_markup.inline_keyboard[0], [
    { text: '✅ تم الاستلام من \u2068Ada\u2069', callback_data: 'pkg:picked:42' },
  ]);

  const notification = packageNotificationScreen('ar', {
    personName: 'Müller',
    holderName: 'Ada',
    holderFlat: '3B',
    holderTimes: '18:00',
    holderNote: 'RING',
    packageId: 42,
  });
  assert.ok(notification.text.includes('\u2068Müller\u2069'));
  assert.ok(notification.text.includes('\u2068Ada\u2069'));
  assert.ok(notification.text.includes('\u20683B\u2069'));
  assert.ok(notification.text.includes('\u206818:00\u2069'));
  assert.ok(notification.text.includes('\u2068RING\u2069'));
  assert.deepEqual(notification.reply_markup.inline_keyboard[0], [
    { text: '✅ تم الاستلام', callback_data: 'pkg:picked:42' },
    { text: '📬 طرودي', callback_data: 'pkg:mine' },
  ]);

  const rename = householdRenameScreen('ar', [
    { id: 3, displayLabel: 'Ada', memberId: 7 },
    { id: 4, displayLabel: 'ضيف', memberId: null },
  ], 7);
  assert.deepEqual(rename.reply_markup.inline_keyboard[0], [
    { text: '\u2068Ada\u2069 (أنت)', callback_data: 'hh:edit:3' },
  ]);
  assert.deepEqual(rename.reply_markup.inline_keyboard[1], [
    { text: '\u2068ضيف\u2069', callback_data: 'hh:edit:4' },
  ]);

  const remove = householdRemoveScreen('ar', [{ id: 4, displayLabel: 'ضيف', memberId: null }]);
  assert.deepEqual(remove.reply_markup.inline_keyboard[0], [
    { text: '\u2068ضيف\u2069', callback_data: 'hh:rm:4' },
  ]);
});

test('isolates mixed-direction Arabic sent screen text and keeps callbacks', () => {
  const sent = sentScreen('ar', { name: 'Ada', flat: '3B' });
  assert.ok(sent.text.includes('\u2068Ada\u2069'));
  assert.ok(sent.text.includes('\u20683B\u2069'));
  assert.deepEqual(sent.reply_markup.inline_keyboard, [[
    { text: '⬅️ رجوع إلى القائمة', callback_data: 'menu:main' },
  ]]);
});

test('builds the picked-up confirmation with details and a menu fallback', () => {
  assert.deepEqual(packageMarkedScreen('en'), {
    text: '✅ Marked as picked up.',
    reply_markup: {
      inline_keyboard: [[{ text: '🏠 Menu', callback_data: 'menu:main' }]],
    },
  });
  assert.deepEqual(packageMarkedScreen('en', {
    personName: 'Ada',
    holderName: 'Owner',
    holderFlat: 'Flat 1',
  }), {
    text: '✅ Picked up package for Ada from Owner (flat Flat 1).',
    reply_markup: {
      inline_keyboard: [[{ text: '🏠 Menu', callback_data: 'menu:main' }]],
    },
  });
});

test('builds the account screen with pause and resume states', () => {
  assert.deepEqual(accountScreen('en', { paused: false }), {
    text: 'Account',
    reply_markup: {
      inline_keyboard: [
        [
          { text: '⏸ Pause notifications', callback_data: 'acct:pause' },
          { text: '🗑 Delete my data', callback_data: 'acct:delete' },
        ],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
  assert.deepEqual(accountScreen('en', { paused: true }), {
    text: 'Account\n\nNotifications are paused.',
    reply_markup: {
      inline_keyboard: [
        [
          { text: '▶️ Resume notifications', callback_data: 'acct:resume' },
          { text: '🗑 Delete my data', callback_data: 'acct:delete' },
        ],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
});

test('builds the delete confirmation and deleted confirmation screens', () => {
  assert.deepEqual(accountDeleteConfirmScreen('en'), {
    text: "Delete your account and leave your household?\nThis removes your name alias and your access, and unlinks your Telegram ID from your consent record. If you are the last member, your household is deactivated, its aliases are removed, and waiting packages are cancelled. It can't be undone.",
    reply_markup: {
      inline_keyboard: [
        [{ text: '🗑 Yes, delete everything', callback_data: 'acct:delete:confirm' }],
        [{ text: '⬅️ Cancel', callback_data: 'acct:open' }],
      ],
    },
  });
  assert.deepEqual(accountDeletedScreen('en'), {
    text: 'Your data was deleted. Send /start to join again.',
  });
});

test('builds the delegated invitation reply with a deep link and back button', () => {
  assert.deepEqual(inviteScreen('en', 'https://t.me/example_bot?start=abc'), {
    text: 'Invite someone to your household\n\nSend them this link. It works once and expires in 48 hours.\n\nhttps://t.me/example_bot?start=abc',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back', callback_data: 'hh:open' }]],
    },
  });
});


test('preserves screen callbacks, URLs, and short button labels across all six languages', () => {
  const languages = ['de', 'en', 'ru', 'uk', 'tr', 'ar'];
  const buildScreens = (language) => {
    const aliases = [
      { id: 1, displayLabel: 'Ada', memberId: 7 },
      { id: 2, displayLabel: 'Guest', memberId: null },
    ];
    const matches = [
      { id: 1, displayLabel: 'Müller', showFlat: true, flat: '3B' },
      { id: 4, displayLabel: 'Ada', showFlat: false, flat: '4' },
    ];
    return [
      consentScreen(language, 'https://example.test/privacy'),
      flatConfirmScreen(language, 'Flat 3'),
      mainMenuScreen(language, 'Ada'),
      inviteScreen(language, 'https://t.me/example_bot?start=abc'),
      fallbackScreen(language),
      householdScreen(language, aliases, 7),
      householdAddScreen(language),
      householdRenameScreen(language, aliases, 7),
      householdEditScreen(language, 'Ada'),
      householdRemoveScreen(language, [{ id: 4, displayLabel: 'Guest', memberId: null }]),
      pickupScreen(language, { times: 'Mon-Fri 18:00', note: 'Ring twice' }),
      pickupTimesEditScreen(language, 'Mon-Fri 18:00'),
      pickupNoteEditScreen(language, 'Ring twice'),
      receivedScreen(language),
      searchResultsScreen(language, 'Ada', matches),
      sentScreen(language, {
        name: 'Ada',
        flat: 'Flat 1',
      }),
      packageNotificationScreen(language, {
        personName: 'Müller',
        holderName: 'Ada',
        holderFlat: '3B',
        packageId: 42,
        planPackageId: 42,
      }),
      mineScreen(language, [{
        id: 42,
        holderName: 'Ada',
        holderFlat: '3B',
        receivedTime: 'Mon 18:05',
        hasPlan: true,
      }]),
      historyMenuScreen(language),
      historyScreen(language, 'received', [{
        holderName: 'Ada',
        holderFlat: '3B',
        pickedUpTime: '01.06.2026 12:00',
      }], { page: 1, hasMore: true }),
      historyScreen(language, 'held', [{
        recipientLabel: 'Müller',
        pickedUpTime: '01.06.2026 12:00',
      }], { page: 2, hasMore: false }),
      packageMarkedScreen(language, {
        personName: 'Müller',
        holderName: 'Ada',
        holderFlat: '3B',
      }),
      accountScreen(language, { paused: false }),
      accountScreen(language, { paused: true }),
      accountDeleteConfirmScreen(language),
      accountDeletedScreen(language),
    ];
  };
  const callbacks = (screen) => {
    if (!screen.reply_markup) return [];
    return screen.reply_markup.inline_keyboard.flat().map((item) => (
      item.callback_data ?? item.url
    ));
  };
  const baseline = buildScreens('en').map(callbacks);
  for (const language of languages) {
    const screens = buildScreens(language);
    assert.equal(screens.length, baseline.length);
    screens.forEach((screen, index) => {
      assert.ok(screen.text.length > 0, `${language} screen ${index}`);
      assert.deepEqual(callbacks(screen), baseline[index], `${language} screen ${index} controls`);
      if (!screen.reply_markup) return;
      for (const row of screen.reply_markup.inline_keyboard) {
        for (const item of row) {
          assert.equal(item.text.includes('\n'), false, `${language} ${item.text}`);
          assert.ok([...item.text].length <= 40, `${language} ${item.text}`);
          if (item.callback_data !== undefined) {
            assert.ok(Buffer.byteLength(item.callback_data, 'utf8') <= 64);
          }
        }
      }
    });
  }
});

test('builds fallback and neutral invalid-invitation screens', () => {
  assert.deepEqual(fallbackScreen('en'), {
    text: "I didn't get that. Use the menu.",
    reply_markup: {
      inline_keyboard: [[{ text: '🏠 Menu', callback_data: 'menu:main' }]],
    },
  });
  assert.deepEqual(invitationInvalidScreen('en'), {
    text: 'This invitation link is invalid or no longer available.',
  });
});

test('builds the history chooser', () => {
  assert.deepEqual(historyMenuScreen('en'), {
    text: 'What would you like to see?',
    reply_markup: {
      inline_keyboard: [
        [
          { text: '📥 Received', callback_data: 'hist:received:1' },
          { text: '📦 Held for others', callback_data: 'hist:held:1' },
        ],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
});

test('builds received history with pagination controls', () => {
  assert.deepEqual(historyScreen('en', 'received', [
    { holderName: 'Owner', holderFlat: 'Flat 1', pickedUpTime: '01.06.2026 12:00' },
  ], { page: 2, hasMore: true }), {
    text: 'Packages you received:\n\nHeld by Owner (flat Flat 1) · picked up 01.06.2026 12:00',
    reply_markup: {
      inline_keyboard: [
        [{ text: '⬅️ Previous', callback_data: 'hist:received:1' }],
        [{ text: 'Next ➡️', callback_data: 'hist:received:3' }],
        [{ text: '⬅️ Back', callback_data: 'hist:open' }],
      ],
    },
  });
});

test('builds held history and empty states', () => {
  assert.deepEqual(historyScreen('en', 'held', [
    { recipientLabel: 'Ada', pickedUpTime: '01.06.2026 12:00' },
  ], { page: 1, hasMore: false }), {
    text: 'Packages you held for others:\n\nFor Ada · picked up 01.06.2026 12:00',
    reply_markup: {
      inline_keyboard: [
        [{ text: '⬅️ Back', callback_data: 'hist:open' }],
      ],
    },
  });
  assert.equal(
    historyScreen('en', 'received', [], { page: 1, hasMore: false }).text,
    'No picked-up packages you received yet.',
  );
  assert.equal(
    historyScreen('en', 'held', [], { page: 1, hasMore: false }).text,
    'No picked-up packages you held for others yet.',
  );
});
