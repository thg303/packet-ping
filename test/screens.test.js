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
  heldPackagesScreen,
  helpScreen,
  cancelPackageConfirmScreen,
  holderPackageCancelledScreen,
  recipientUpdatedScreen,
  householdAddScreen,
  householdEditScreen,
  householdRemoveScreen,
  householdRenameScreen,
  householdScreen,
  invitationInvalidScreen,
  inviteForwardScreen,
  inviteScreen,
  isMineScreenText,
  legalScreen,
  mainMenuScreen,
  mineScreen,
  packagesHubScreen,
  nameScreen,
  packageMarkedScreen,
  packageMarkedToastText,
  packageNotificationScreen,
  pickupNoteEditScreen,
  pickupScreen,
  pickupTimesEditScreen,
  receivedScreen,
  searchResultsScreen,
  sentScreen,
  supportThreadScreen,
} from '../tgcloud/lib/domain/screens.js';

test('builds the consent screen with the hosted privacy policy URL and agree callback', () => {
  assert.deepEqual(consentScreen('en', 'https://example.test/privacy'), {
    text: '<b>Welcome! This bot tells your neighbours when a package for them has arrived.</b>\n\nIt stores your name, your flat, and your Telegram ID. Neighbours can find you by name. Read the privacy policy before you continue.',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔒 Privacy policy', url: 'https://example.test/privacy' }],
        [{ text: '✅ I agree', callback_data: 'consent:yes' }],
      ],
    },
  });
});

test('builds the legal screen with the hosted privacy policy URL and back to menu', () => {
  assert.deepEqual(legalScreen('en', 'https://example.test/privacy'), {
    text: '<b>Privacy and legal</b>',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔒 Privacy policy', url: 'https://example.test/privacy' }],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
  assert.deepEqual(legalScreen('en', null), {
    text: '<b>Privacy and legal</b>',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back', callback_data: 'menu:main' }]],
    },
  });
});

test('builds the name screen copy', () => {
  assert.deepEqual(nameScreen('en'), {
    text: "<b>What's your name?</b>\nNeighbours find you by it, so a first name is enough. You can change it later.",
  });
});

test('builds the flat confirmation screen from the apartment flat', () => {
  assert.deepEqual(flatConfirmScreen('en', 'Example flat 3'), {
    text: '<b>Is this your flat?</b>\nExample flat 3\n\nIf this is wrong, contact the organizer.',
    reply_markup: {
      inline_keyboard: [
        [{ text: "✅ Yes, that's my flat", callback_data: 'onboarding:flat:confirm' }],
        [{ text: '⬅️ Back', callback_data: 'onboarding:name:back' }],
      ],
    },
  });
});

test('builds the flat confirmation with plan note, organizer handle, and back button', () => {
  assert.deepEqual(flatConfirmScreen('en', 'Example flat 3', {
    hasPlan: true,
    organizerContact: 'Organizer, organizer@example.test',
    organizerTelegramUsername: 'Organizer_1',
  }), {
    text: [
      '<b>Is this your flat?</b>',
      'Example flat 3',
      '',
      'Your neighbours will see this floor plan to find your flat when they pick up a package from you.',
      '',
      'If this is wrong, contact the organizer:',
      '@Organizer_1',
    ].join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: "✅ Yes, that's my flat", callback_data: 'onboarding:flat:confirm' }],
        [{ text: '⬅️ Back', callback_data: 'onboarding:name:back' }],
      ],
    },
  });
  const contactOnly = flatConfirmScreen('en', 'Example flat 3', {
    hasPlan: true,
    organizerContact: 'Organizer, organizer@example.test',
  });
  assert.match(contactOnly.text, /contact the organizer:\nOrganizer, organizer@example\.test$/);
  assert.deepEqual(contactOnly.reply_markup.inline_keyboard, [
    [{ text: "✅ Yes, that's my flat", callback_data: 'onboarding:flat:confirm' }],
    [{ text: '⬅️ Back', callback_data: 'onboarding:name:back' }],
  ]);
});

test('builds the main menu with the UI_SPEC actions and callback data', () => {
  assert.deepEqual(mainMenuScreen('en', 'Ada'), {
    text: 'Hi Ada! What would you like to do?',
    reply_markup: {
      inline_keyboard: [
        [
          { text: '📦 I received a package', callback_data: 'pkg:new' },
          { text: '📬 My packages', callback_data: 'pkg:home' },
        ],
        [
          { text: '🏠 My household', callback_data: 'hh:open' },
          { text: '🕒 Pickup times', callback_data: 'times:open' },
        ],
        [
          { text: '⚙️ Account', callback_data: 'acct:open' },
          { text: '🔒 Privacy and legal', callback_data: 'legal:open' },
        ],
        [
          { text: '🆘 Help', callback_data: 'support:open' },
        ],
      ],
    },
  });
  assert.equal(mainMenuScreen('en', null).text, 'Hi! What would you like to do?');
  assert.equal(
    mainMenuScreen('en', 'Ada', '3B').text,
    'Hi <b>Ada</b>!\n<i>3B</i>\n\nWhat would you like to do?',
  );
  assert.equal(
    mainMenuScreen('en', null, '3B').text,
    'Hi!\n<i>3B</i>\n\nWhat would you like to do?',
  );
  assert.equal(
    mainMenuScreen('en', 'Ada', '').text,
    'Hi Ada! What would you like to do?',
  );
});

test('builds the help screen with a paged request list', () => {
  assert.deepEqual(helpScreen('en', {
    configured: true,
    requests: [{ id: 12, status: 'open', when: '30.12.2026 12:00' }],
    page: 2,
    hasMore: true,
  }), {
    text: 'Need help? Send your question in this private chat. Only the organizer sees your request.\n\n<b>Your support requests:</b>',
    reply_markup: {
      inline_keyboard: [
        [{ text: '30.12.2026 12:00 · open', callback_data: 'support:view:12_1' }],
        [
          { text: '⬅️ Previous', callback_data: 'support:list:1' },
          { text: 'Next ➡️', callback_data: 'support:list:3' },
        ],
        [{ text: '💬 Ask for help', callback_data: 'support:new' }],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
});

test('builds an open support transcript with actions and paging', () => {
  assert.deepEqual(supportThreadScreen(
    'en',
    { id: 12, status: 'open' },
    [
      { authorRole: 'resident', kind: 'text', text: 'A <question> & more', when: '30.12.2026 12:00' },
      { authorRole: 'organizer', kind: 'photo', text: 'See this', when: '30.12.2026 12:05' },
    ],
    { page: 2, hasOlder: true, configured: true },
  ), {
    text: '<b>Support request</b> · open\n\n<b>You</b> · 30.12.2026 12:00\nA &lt;question&gt; &amp; more\n\n<b>Support</b> · 30.12.2026 12:05\n📷 Photo\nSee this',
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Newer ➡️', callback_data: 'support:view:12_1' },
          { text: '⬅️ Older', callback_data: 'support:view:12_3' },
        ],
        [
          { text: '↩️ Reply', callback_data: 'support:reply:12' },
          { text: '✅ Close request', callback_data: 'support:close:12' },
        ],
        [{ text: '⬅️ Back', callback_data: 'support:open' }],
      ],
    },
  });
});

test('builds a read-only closed support transcript and empty notice', () => {
  const closed = supportThreadScreen('en', { id: 5, status: 'closed' }, [], { configured: true });
  assert.match(closed.text, /<b>Support request<\/b> · closed/);
  assert.match(closed.text, /No messages are saved for this request\./);
  assert.deepEqual(closed.reply_markup.inline_keyboard, [
    [{ text: '⬅️ Back', callback_data: 'support:open' }],
  ]);

  const unconfigured = supportThreadScreen('en', { id: 5, status: 'open' }, [], { configured: false });
  assert.deepEqual(unconfigured.reply_markup.inline_keyboard, [
    [{ text: '✅ Close request', callback_data: 'support:close:5' }],
    [{ text: '⬅️ Back', callback_data: 'support:open' }],
  ]);
});

test('builds the my packages hub with waiting and history destinations', () => {
  assert.deepEqual(packagesHubScreen('en'), {
    text: '<b>My packages</b>',
    reply_markup: {
      inline_keyboard: [
        [
          { text: '📬 Packages for me', callback_data: 'pkg:mine' },
          { text: '📤 Held by me', callback_data: 'pkg:held:1' },
        ],
        [{ text: '📜 History', callback_data: 'hist:open' }],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
});

test('builds the held packages screen with edit and cancel actions', () => {
  assert.deepEqual(heldPackagesScreen('en', [{
    id: 7,
    recipientLabel: 'Ada',
    receivedTime: 'Mon 12:00',
  }], { page: 1, hasMore: true }), {
    text: '<b>Packages you\'re holding:</b>\n\n• For Ada · received Mon 12:00',
    reply_markup: {
      inline_keyboard: [
        [
          { text: '✏️ Change recipient', callback_data: 'pkg:edit:7' },
          { text: '🗑 Cancel package', callback_data: 'pkg:cancel:7' },
        ],
        [{ text: 'Next ➡️', callback_data: 'pkg:held:2' }],
        [{ text: '⬅️ Back', callback_data: 'pkg:home' }],
      ],
    },
  });
  assert.deepEqual(heldPackagesScreen('en', [], { page: 2, hasMore: false }), {
    text: 'No waiting packages.',
    reply_markup: {
      inline_keyboard: [
        [{ text: '⬅️ Previous', callback_data: 'pkg:held:1' }],
        [{ text: '⬅️ Back', callback_data: 'pkg:home' }],
      ],
    },
  });
});

test('builds cancel confirmation and holder package result screens', () => {
  assert.deepEqual(cancelPackageConfirmScreen('en', 'Ada', 7), {
    text: '<b>Cancel the waiting package for Ada?</b>',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🗑 Yes, cancel package', callback_data: 'pkg:cancelok:7' }],
        [{ text: '⬅️ Back', callback_data: 'pkg:held:1' }],
      ],
    },
  });
  for (const screen of [holderPackageCancelledScreen('en'), recipientUpdatedScreen('en')]) {
    assert.deepEqual(screen.reply_markup.inline_keyboard, [
      [{ text: '⬅️ Back', callback_data: 'pkg:held:1' }],
      [{ text: '🏠 Menu', callback_data: 'menu:main' }],
    ]);
  }
  assert.equal(holderPackageCancelledScreen('en').text, 'Package cancelled.');
  assert.equal(recipientUpdatedScreen('en').text, 'Recipient updated.');
});

test('builds edit-mode search results with reassign callbacks', () => {
  const screen = searchResultsScreen('en', 'Ada', [
    { id: 4, displayLabel: 'Ada', showFlat: false, flat: 'Flat 4' },
  ], { editPackageId: 7 });
  assert.deepEqual(screen.reply_markup.inline_keyboard, [
    [{ text: 'Ada', callback_data: 'pkg:reassign:4' }],
    [{ text: '🔍 Search again', callback_data: 'pkg:edit:7' }],
    [{ text: '⬅️ Back', callback_data: 'pkg:held:1' }],
  ]);
});

test('builds the household screen with Telegram member markers and actions', () => {
  const aliases = [
    { id: 1, displayLabel: 'Ada', memberId: 7 },
    { id: 3, displayLabel: 'Bo', memberId: 8 },
    { id: 2, displayLabel: 'Guest', memberId: null },
  ];
  assert.deepEqual(householdScreen('en', aliases, 7), {
    text: '<b>Your household:</b>\n\n• Ada (you)\n• Bo 📱\n• Guest\n\n<i>Neighbours can find everyone listed here by name. Every active member receives notifications in their own chat.</i>',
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
    text: '<b>Who lives with you?</b>\nEnter the name of a non-Telegram occupant, or invite a Telegram member with a link.',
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
    text: "<b>Who should be removed?</b>\nTelegram members' own names can't be removed; those members leave from Account.",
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
    text: '<b>Your pickup info:</b>\n\n<b>Best times:</b>\nMon-Fri 18:00\n\n<b>Note:</b>\nRing twice\n\n<i>Neighbours holding a package for you see this.</i>',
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
    text: '<b>Your pickup info:</b>\n\n<b>Best times:</b>\nNot set yet.\n\n<b>Note:</b>\nNo note yet.\n\n<i>Neighbours holding a package for you see this.</i>',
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
    text: '<b>When can you pick up packages?</b>\nCurrent: Mon-Fri 18:00',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Cancel', callback_data: 'times:open' }]],
    },
  });
  assert.deepEqual(pickupTimesEditScreen('en', null), {
    text: '<b>When can you pick up packages?</b>',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Cancel', callback_data: 'times:open' }]],
    },
  });
  assert.deepEqual(pickupNoteEditScreen('en', 'Ring twice'), {
    text: "<b>Write a note for whoever holds your package.</b>\nCurrent: Ring twice\n\n<i>Neighbours holding your package can see it. Don't include anything sensitive, like when you're away.</i>",
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Cancel', callback_data: 'times:open' }]],
    },
  });
  assert.deepEqual(pickupNoteEditScreen('en', null), {
    text: "<b>Write a note for whoever holds your package.</b>\nExample: Please ring twice.\n\n<i>Neighbours holding your package can see it. Don't include anything sensitive, like when you're away.</i>",
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Cancel', callback_data: 'times:open' }]],
    },
  });
});

test('builds received and search result screens', () => {
  assert.deepEqual(receivedScreen('en'), {
    text: '<b>Who is the package for?</b>\nType part of their name.',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back', callback_data: 'menu:main' }]],
    },
  });
  assert.deepEqual(searchResultsScreen('en', 'Muller', [
    { id: 1, displayLabel: 'Müller', showFlat: true, flat: 'Flat 1' },
    { id: 4, displayLabel: 'Ada', showFlat: false, flat: 'Flat 4' },
  ]), {
    text: '<b>Pick the person:</b>',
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
    '<b>Ist das deine Wohnung?</b>\nErdgeschoss, Eingang linke Tür\n\nWenn das nicht stimmt, kontaktiere den Organisator.',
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
    '<b>📦 Ein Paket für Ada wartet bei Erdgeschoss, Eingang linke Tür (Wohnung Erdgeschoss, Eingang linke Tür).</b>',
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
    '<b>📬 Wartende Pakete für dich:</b>\n\n📦 <b>Bei Erdgeschoss, Eingang linke Tür</b> (Wohnung Erdgeschoss, Eingang linke Tür)\n🕒 Erhalten Mo 18:05',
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
    '<b>Deine erhaltenen Pakete:</b>\n\n• Aufbewahrt von Erdgeschoss, Eingang linke Tür (Wohnung Erdgeschoss, Eingang linke Tür) · abgeholt 01.06.2026 12:00',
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
    '<b>Daireniz bu mu?</b>\nground floor, entrance left door\n\nBu yanlışsa organizatörle iletişime geçin.',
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
    text: '<b>📦 A package for Müller is waiting at Ada (flat Flat 2).</b>',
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
    text: '<b>📦 A package for Müller is waiting at Ada (flat Flat 2).</b>',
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
    text: '<b>📦 A package for Müller is waiting at Ada (flat Flat 2).</b>\n\n<b>Best pickup times:</b>\nEvenings\n\n<b>Note from Ada:</b>\nRing twice',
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
    text: '<b>📬 Packages waiting for you:</b>\n\n📦 <b>Held by Ada</b> (flat Flat 1)\n🕒 Received Mon 18:05\n\n📦 <b>Held by Ben</b> (flat Flat 2)\n🕒 Received Tue 09:00',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🏠 Floor plan · Ada', callback_data: 'pkg:plan:42' }],
        [{ text: '✅ Picked up from Ada', callback_data: 'pkg:picked:42' }],
        [{ text: '✅ Picked up from Ben', callback_data: 'pkg:picked:43' }],
        [{ text: '⬅️ Back', callback_data: 'pkg:home' }],
      ],
    },
  });
  assert.equal(isMineScreenText(populated.text), true);
  assert.equal(isMineScreenText('Packages waiting for you:\n\nHeld by Ada'), true);
  assert.deepEqual(mineScreen('en', []), {
    text: 'No packages are waiting for you.',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back', callback_data: 'pkg:home' }]],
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
  assert.equal(results.text, '<b>اختر الشخص:</b>');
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

test('escapes user values in HTML text while keeping buttons plain', () => {
  const aliases = [
    { id: 1, displayLabel: '<b>Ada & Bo</b>', memberId: 7 },
    { id: 2, displayLabel: '<i>Guest</i>', memberId: null },
  ];
  const household = householdScreen('en', aliases, 7);
  assert.equal(
    household.text,
    '<b>Your household:</b>\n\n• &lt;b&gt;Ada &amp; Bo&lt;/b&gt; (you)\n• &lt;i&gt;Guest&lt;/i&gt;\n\n<i>Neighbours can find everyone listed here by name. Every active member receives notifications in their own chat.</i>',
  );
  assert.deepEqual(householdRenameScreen('en', aliases, 7).reply_markup.inline_keyboard[0], [
    { text: '<b>Ada & Bo</b> (you)', callback_data: 'hh:edit:1' },
  ]);

  assert.equal(
    packageNotificationScreen('en', {
      personName: 'Ada & <Bo>',
      holderName: '<b>Owner</b>',
      holderFlat: 'Flat <1>',
      holderTimes: '<b>Evenings</b>',
      holderNote: 'Ring <twice>',
      packageId: 42,
    }).text,
    '<b>📦 A package for Ada &amp; &lt;Bo&gt; is waiting at &lt;b&gt;Owner&lt;/b&gt; (flat Flat &lt;1&gt;).</b>\n\n<b>Best pickup times:</b>\n&lt;b&gt;Evenings&lt;/b&gt;\n\n<b>Note from &lt;b&gt;Owner&lt;/b&gt;:</b>\nRing &lt;twice&gt;',
  );

  assert.equal(
    searchResultsScreen('en', '<b>zzz</b>', []).text,
    'No match for "&lt;b&gt;zzz&lt;/b&gt;". Check the spelling and try again.',
  );
  assert.equal(
    historyScreen('en', 'held', [{
      recipientLabel: '<b>Ada & Bo</b>',
      pickedUpTime: '01.06.2026 12:00',
    }]).text,
    '<b>Packages you held for others:</b>\n\n• For &lt;b&gt;Ada &amp; Bo&lt;/b&gt; · picked up 01.06.2026 12:00',
  );
  assert.equal(
    packageMarkedScreen('en', {
      personName: '<b>Ada</b>',
      holderName: '<i>Owner</i>',
      holderFlat: 'Flat & 1',
    }).text,
    '✅ Picked up package for &lt;b&gt;Ada&lt;/b&gt; from &lt;i&gt;Owner&lt;/i&gt; (flat Flat &amp; 1).',
  );
  assert.equal(
    packageMarkedToastText('en', {
      personName: '<b>Ada</b>',
      holderName: '<i>Owner</i>',
      holderFlat: 'Flat & 1',
    }),
    '✅ Picked up package for <b>Ada</b> from <i>Owner</i> (flat Flat & 1).',
  );
});

test('builds the account screen with pause and resume states', () => {
  assert.deepEqual(accountScreen('en', { paused: false }), {
    text: '<b>Account</b>',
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
    text: '<b>Account</b>\n\n<i>Notifications are paused.</i>',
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
    text: "<b>Delete your account and leave your household?</b>\nThis removes your name alias and your access, and unlinks your Telegram ID from your consent record. If you are the last member, your household is deactivated, its aliases are removed, and waiting packages are cancelled. It can't be undone.",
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

test('builds the invite instruction screen with a back button', () => {
  assert.deepEqual(inviteScreen('en'), {
    text: 'Forward the next message to the person you want to add to your household.',
    reply_markup: {
      inline_keyboard: [[{ text: '⬅️ Back', callback_data: 'hh:open' }]],
    },
  });
});

test('builds the forwardable invitation message with a deep link and no buttons', () => {
  assert.deepEqual(inviteForwardScreen('en', 'https://t.me/example_bot?start=abc'), {
    text: "Hi! I'm using PaketPing. When a neighbour takes in a package for you, the bot lets you know — and when you take one in for them, it lets them know too. Join here:\n\nhttps://t.me/example_bot?start=abc\n\nWorks once · expires in 48 hours",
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
      packagesHubScreen(language),
      inviteScreen(language),
      inviteForwardScreen(language, 'https://t.me/example_bot?start=abc'),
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
      heldPackagesScreen(language, [{
        id: 7,
        recipientLabel: 'Müller',
        receivedTime: 'Mon 12:00',
      }], { page: 1, hasMore: true }),
      cancelPackageConfirmScreen(language, 'Müller', 7),
      holderPackageCancelledScreen(language),
      recipientUpdatedScreen(language),
      searchResultsScreen(language, 'Ada', matches, { editPackageId: 7 }),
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
        [{ text: '⬅️ Back', callback_data: 'pkg:home' }],
      ],
    },
  });
});

test('builds received history with pagination controls', () => {
  assert.deepEqual(historyScreen('en', 'received', [
    { holderName: 'Owner', holderFlat: 'Flat 1', pickedUpTime: '01.06.2026 12:00' },
  ], { page: 2, hasMore: true }), {
    text: '<b>Packages you received:</b>\n\n• Held by Owner (flat Flat 1) · picked up 01.06.2026 12:00',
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
    text: '<b>Packages you held for others:</b>\n\n• For Ada · picked up 01.06.2026 12:00',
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
