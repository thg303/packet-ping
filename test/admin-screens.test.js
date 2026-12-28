import test from 'node:test';
import assert from 'node:assert/strict';

import {
  adminAliasMenuScreen,
  adminErrorText,
  adminHomeScreen,
  adminInvitationOutcomeText,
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
    ownerTelegramUserId: 900,
  });
  assert.match(settings.text, /Privacy URL: https:\/\/example\.test\/privacy/);
  assert.match(settings.text, /Organizer username: @Organizer_1/);
  assert.match(settings.text, /Owner user ID: 900/);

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
    ownerTelegramUserId: 123456,
  });
  assert.throws(
    () => adminSettingsInput(4, '12.5'),
    (error) => error.code === 'INVALID_INPUT' && error.field === 'ownerTelegramUserId',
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

test('text prompts include Back and Cancel buttons', () => {
  const screen = adminTextPrompt('Send the building key.');
  const callbacks = screen.reply_markup.inline_keyboard.flat().map((button) => button.callback_data);
  assert.deepEqual(callbacks, ['adm:back', 'adm:cancel']);
});
