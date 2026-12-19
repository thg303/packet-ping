import test from 'node:test';
import assert from 'node:assert/strict';

import {
  canRemoveAlias,
  cleanAliasLabel,
  formatAliasList,
  parseAliasCommand,
} from '../tgcloud/lib/domain/aliases.js';
import { normalizeAliasLabel } from '../tgcloud/lib/domain/normalize.js';

function message({ text = '/aliases', type = 'private', languageCode = 'de' } = {}) {
  return {
    chat: { id: 123, type },
    from: { id: 456, language_code: languageCode },
    text,
  };
}

test('parses list commands for an active member in a private chat', () => {
  const expected = { kind: 'list', chatId: 123, telegramUserId: 456 };
  assert.deepEqual(parseAliasCommand(message()), expected);
  assert.deepEqual(parseAliasCommand(message({ text: '  /alias  ' })), expected);
  assert.deepEqual(parseAliasCommand(message({ text: '/aliases' })), expected);
});

test('parses alias add with trimmed and collapsed label text', () => {
  assert.deepEqual(
    parseAliasCommand(message({ text: '/alias add  Familie\tMüller ' })),
    { kind: 'add', chatId: 123, telegramUserId: 456, label: 'Familie Müller' },
  );
});

test('parses alias edit and remove with optional hash ids', () => {
  const base = { chatId: 123, telegramUserId: 456 };
  assert.deepEqual(
    parseAliasCommand(message({ text: '/alias edit 3 Familie Müller' })),
    { kind: 'edit', id: 3, label: 'Familie Müller', ...base },
  );
  assert.deepEqual(
    parseAliasCommand(message({ text: '/alias edit #4 Acme GmbH' })),
    { kind: 'edit', id: 4, label: 'Acme GmbH', ...base },
  );
  assert.deepEqual(
    parseAliasCommand(message({ text: '/alias remove #7' })),
    { kind: 'remove', id: 7, ...base },
  );
});

test('removes publish and unpublish commands because aliases are auto-published', () => {
  const base = { chatId: 123, telegramUserId: 456 };
  assert.deepEqual(parseAliasCommand(message({ text: '/alias publish 2' })), { kind: 'usage', ...base });
  assert.deepEqual(parseAliasCommand(message({ text: '/alias unpublish #9' })), { kind: 'usage', ...base });
});

test('rejects malformed alias actions with usage or invalid descriptors', () => {
  const base = { chatId: 123, telegramUserId: 456 };
  assert.deepEqual(parseAliasCommand(message({ text: '/alias' })), { kind: 'list', ...base });
  assert.deepEqual(parseAliasCommand(message({ text: '/alias toggle 2' })), { kind: 'usage', ...base });
  assert.deepEqual(parseAliasCommand(message({ text: '/alias add' })), { kind: 'invalid', ...base });
  assert.deepEqual(parseAliasCommand(message({ text: '/alias add    ' })), { kind: 'invalid', ...base });
  assert.deepEqual(
    parseAliasCommand(message({ text: `/alias add ${'x'.repeat(51)}` })),
    { kind: 'invalid', ...base },
  );
  for (const text of [
    '/alias edit 0 Name',
    '/alias edit abc Name',
    '/alias edit 3',
    '/alias edit 3    ',
    '/alias remove 3 extra',
    '/alias remove -1',
    '/alias remove #0',
    '/alias remove 999999999999999999999',
  ]) {
    assert.deepEqual(parseAliasCommand(message({ text })), { kind: 'invalid', ...base }, text);
  }
});

test('ignores groups, bot-suffixed aliases, unrelated commands, and malformed shapes', () => {
  for (const value of [
    message({ type: 'group' }),
    message({ type: 'supergroup' }),
    message({ text: '/alias@example_bot add Test' }),
    message({ text: '/aliases extra' }),
    message({ text: '/language' }),
    undefined,
    null,
    { chat: { id: 123, type: 'private' }, from: { id: 456 }, text: 42 },
    { chat: { id: '123', type: 'private' }, from: { id: 456 }, text: '/aliases' },
    { chat: { id: 123, type: 'private' }, text: '/aliases' },
  ]) {
    assert.equal(parseAliasCommand(value), null);
  }
});

test('cleans alias labels within the UI_SPEC name bound', () => {
  assert.equal(cleanAliasLabel('  Familie\t\nMüller  '), 'Familie Müller');
  assert.equal(cleanAliasLabel('x'.repeat(50)), 'x'.repeat(50));
  assert.equal(cleanAliasLabel('x'.repeat(51)), null);
  assert.equal(cleanAliasLabel('   '), null);
  assert.equal(cleanAliasLabel(42), null);
});

test('normalizes alias search labels for case, spaces, and German diacritics', () => {
  assert.equal(normalizeAliasLabel('  Familie   Müller '), 'familie muller');
  assert.equal(normalizeAliasLabel('ÄÖÜ'), 'aou');
  assert.equal(normalizeAliasLabel('Muller'), normalizeAliasLabel('Müller'));
  assert.equal(normalizeAliasLabel('Straße'), normalizeAliasLabel('STRASSE'));
  assert.equal(normalizeAliasLabel('José\tGarcía\n'), 'jose garcia');
  assert.equal(normalizeAliasLabel('   '), '');
  assert.equal(normalizeAliasLabel(null), '');
});

test('protects aliases backed by Telegram members from removal', () => {
  assert.equal(canRemoveAlias({ id: 1, memberId: null }), true);
  assert.equal(canRemoveAlias({ id: 2 }), true);
  assert.equal(canRemoveAlias({ id: 3, memberId: 4 }), false);
  assert.equal(canRemoveAlias(null), false);
});

test('formats household alias lists without publication state', () => {
  assert.equal(formatAliasList('de', []), 'Noch keine Zustellnamen.');
  assert.equal(
    formatAliasList('de', [
      { id: 1, displayLabel: 'Familie Müller' },
      { id: 2, displayLabel: 'ACME' },
    ]),
    'Zustellnamen:\n#1: Familie Müller\n#2: ACME',
  );
  assert.equal(
    formatAliasList('en', [{ id: 3, displayLabel: 'ACME' }]),
    'Delivery aliases:\n#3: ACME',
  );
});
