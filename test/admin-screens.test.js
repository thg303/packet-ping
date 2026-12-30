import test from 'node:test';
import assert from 'node:assert/strict';

import {
  adminAliasCreatePrompt,
  adminAliasMenuScreen,
  adminApartmentsScreen,
  adminBuildingsScreen,
  adminErrorText,
  adminHomeScreen,
  adminInvitationOutcomeText,
  adminProvisionDiscardConfirmScreen,
  adminProvisionOutcomeText,
  adminSettingsInput,
  adminSettingsScreen,
  adminTextPrompt,
  parseAddressLabelsText,
  parseAliasName,
  parseBuildingKey,
  parseFloor,
  parseHouseholdId,
} from '../tgcloud/lib/domain/admin.js';
import { OperatorError } from '../tgcloud/lib/domain/operator-error.js';

test('builds the English admin home menu with all task buttons', () => {
  const screen = adminHomeScreen();
  const labels = screen.reply_markup.inline_keyboard.flat().map((button) => button.text);
  assert.deepEqual(labels, [
    'Settings',
    'Buildings and flats',
    'Invitations',
    'Floor plans',
    'Revoke',
    'Aliases',
    'Close',
  ]);
  assert.equal(
    screen.reply_markup.inline_keyboard[0][0].callback_data,
    'adm:settings',
  );
});

test('renders settings values and the alias menu without HTML', () => {
  const settings = adminSettingsScreen({
    privacyPolicyUrl: 'https://example.test/privacy',
    organizerContact: 'Organizer',
    organizerTelegramUsername: 'Organizer_1',
    organizerTelegramUserId: 900,
    supportGroupChatId: -100123,
  });
  assert.match(settings.text, /Privacy URL: https:\/\/example\.test\/privacy/);
  assert.match(settings.text, /Organizer username: @Organizer_1/);
  assert.match(settings.text, /Organizer user ID: 900/);
  assert.match(settings.text, /Support group chat ID: -100123/);

  const menu = adminAliasMenuScreen();
  const callbacks = menu.reply_markup.inline_keyboard.flat().map((button) => button.callback_data);
  assert.ok(callbacks.includes('adm:aliaslist'));
  assert.ok(callbacks.includes('adm:aliascreate'));
  assert.ok(callbacks.includes('adm:aliasrename'));
  assert.ok(callbacks.includes('adm:aliasdelete'));
});

test('parses settings fields with existing operator input rules', () => {
  assert.deepEqual(adminSettingsInput(1, ' Organizer, contact '), {
    organizerContact: 'Organizer, contact',
  });
  assert.deepEqual(adminSettingsInput(2, 'https://example.test/privacy'), {
    privacyPolicyUrl: 'https://example.test/privacy',
  });
  assert.deepEqual(adminSettingsInput(4, '123456'), {
    organizerTelegramUserId: 123456,
  });
  assert.deepEqual(adminSettingsInput(5, ' -100123 '), {
    supportGroupChatId: -100123,
  });
  assert.deepEqual(adminSettingsInput(5, '0'), { supportGroupChatId: null });
  assert.throws(
    () => adminSettingsInput(4, '12.5'),
    (error) => error.code === 'INVALID_INPUT' && error.field === 'organizerTelegramUserId',
  );
  assert.throws(
    () => adminSettingsInput(5, '100'),
    (error) => error.code === 'INVALID_INPUT' && error.field === 'supportGroupChatId',
  );
});

test('parses provisioning and alias wizard inputs', () => {
  assert.equal(parseBuildingKey(' pilot-building '), 'pilot-building');
  assert.equal(parseFloor(' 1 '), '1');
  assert.equal(parseAddressLabelsText('skip'), undefined);
  assert.deepEqual(parseAddressLabelsText('de=Wohnung 1; en=Flat 1'), {
    de: 'Wohnung 1',
    en: 'Flat 1',
  });
  assert.throws(() => parseAddressLabelsText('de=ok; fr=Non'), (error) => error.code === 'INVALID_INPUT');
  assert.equal(parseHouseholdId(' 10 '), 10);
  assert.throws(() => parseHouseholdId('0'), (error) => error.code === 'INVALID_INPUT');
  assert.equal(parseAliasName('  Ada  '), 'Ada');
});

test('formats outcomes and maps operator errors to plain English', () => {
  assert.match(adminProvisionOutcomeText({
    created: { buildings: 1, apartments: 2 },
    existing: { buildings: 0, apartments: 1 },
    updated: { apartments: 1 },
  }), /created 1 building\(s\), 2 flat\(s\); existing 0 building\(s\), 1 flat\(s\); updated 1 flat\(s\)/);
  assert.match(adminInvitationOutcomeText(['issued', 'already_issued']), /issued, already_issued/);
  assert.equal(
    adminErrorText(new OperatorError('PRIVACY_URL_MISSING', 'missing')),
    'Privacy URL is not configured. Set it in Settings.',
  );
  assert.equal(
    adminErrorText(new OperatorError('UNKNOWN', 'missing')),
    'The operation failed. Try again.',
  );
});

test('discard confirmation names the draft and offers discard and keep buttons', () => {
  const screen = adminProvisionDiscardConfirmScreen({
    buildingKey: 'pilot-building',
    apartments: [{ key: 'apt-01' }, { key: 'apt-02' }],
  });
  assert.match(screen.text, /Discard provisioning draft for pilot-building with 2 apartment\(s\)\?/);
  const buttons = screen.reply_markup.inline_keyboard.flat();
  assert.deepEqual(buttons.map((button) => button.callback_data), ['adm:provdiscard', 'adm:provkeep']);
  assert.deepEqual(buttons.map((button) => button.text), ['Discard draft', 'Keep draft']);
});

test('text prompts include Back and Cancel buttons', () => {
  const screen = adminTextPrompt('Send the building key.');
  const callbacks = screen.reply_markup.inline_keyboard.flat().map((button) => button.callback_data);
  assert.deepEqual(callbacks, ['adm:back', 'adm:cancel']);
});

test('maps household limit and invitation race errors to plain English', () => {
  assert.equal(
    adminErrorText(new OperatorError('HOUSEHOLD_LIMIT_REACHED', 'limit')),
    'Household limit reached for this apartment or building.',
  );
  assert.equal(
    adminErrorText(new OperatorError('INVITATION_RACE', 'race')),
    'Invitation state changed concurrently. Try again.',
  );
});

test('caps building and apartment pickers at 30 rows with an explicit count', () => {
  const buildings = Array.from({ length: 31 }, (_, index) => ({
    id: index + 1,
    buildingKey: `building-${index + 1}`,
    apartments: [],
  }));
  const buildingScreen = adminBuildingsScreen('Choose a building.', buildings);
  assert.match(buildingScreen.text, /Showing 30 of 31 buildings\./);
  const buildingCallbacks = buildingScreen.reply_markup.inline_keyboard
    .flat()
    .map((button) => button.callback_data)
    .filter((data) => data.startsWith('adm:bld:'));
  assert.equal(buildingCallbacks.length, 30);

  const apartments = Array.from({ length: 31 }, (_, index) => ({
    id: index + 1,
    apartmentKey: `apt-${index + 1}`,
    addressLabel: `Flat ${index + 1}`,
    households: [],
  }));
  const apartmentScreen = adminApartmentsScreen('Choose an apartment.', { apartments });
  assert.match(apartmentScreen.text, /Showing 30 of 31 apartments\./);
  const apartmentCallbacks = apartmentScreen.reply_markup.inline_keyboard
    .flat()
    .map((button) => button.callback_data)
    .filter((data) => data.startsWith('adm:apt:'));
  assert.equal(apartmentCallbacks.length, 30);
});

test('alias create prompt lists apartment household rows with ids and statuses', () => {
  const screen = adminAliasCreatePrompt('pilot-building', 'apt-01', [
    { id: 10, status: 'active' },
    { id: 11, status: 'pending' },
  ]);
  assert.match(screen.text, /Send the target household ID for pilot-building\/apt-01\./);
  assert.match(screen.text, /Household 10 \(active\)/);
  assert.match(screen.text, /Household 11 \(pending\)/);
  const callbacks = screen.reply_markup.inline_keyboard.flat().map((button) => button.callback_data);
  assert.deepEqual(callbacks, ['adm:back', 'adm:cancel']);
});
