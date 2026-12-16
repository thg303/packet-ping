import test from 'node:test';
import assert from 'node:assert/strict';

import { parsePickupCommand } from '../tgcloud/lib/domain/pickup.js';

function message({ text = '/pickup', type = 'private', languageCode = 'de' } = {}) {
  return {
    chat: { id: 123, type },
    from: { id: 456, language_code: languageCode },
    text,
  };
}

test('parses bare pickup command as a show request', () => {
  const expected = { kind: 'show', chatId: 123, telegramUserId: 456 };
  assert.deepEqual(parsePickupCommand(message()), expected);
  assert.deepEqual(parsePickupCommand(message({ text: '  /pickup   ' })), expected);
});

test('parses free-text pickup availability verbatim apart from outer whitespace', () => {
  assert.deepEqual(
    parsePickupCommand(message({ text: '  /pickup   Mo-Fr 18:00-20:00\nSa 10:00  ' })),
    {
      kind: 'set',
      chatId: 123,
      telegramUserId: 456,
      text: 'Mo-Fr 18:00-20:00\nSa 10:00',
    },
  );
  assert.deepEqual(
    parsePickupCommand(message({ text: '/pickup  Mo  10-12' })),
    { kind: 'set', chatId: 123, telegramUserId: 456, text: 'Mo  10-12' },
  );
});

test('parses an explicit clear command but keeps similar free text', () => {
  const base = { chatId: 123, telegramUserId: 456 };
  assert.deepEqual(parsePickupCommand(message({ text: '/pickup clear' })), { kind: 'clear', ...base });
  assert.deepEqual(parsePickupCommand(message({ text: '/pickup CLEAR' })), { kind: 'clear', ...base });
  assert.deepEqual(
    parsePickupCommand(message({ text: '/pickup clear please' })),
    { kind: 'set', text: 'clear please', ...base },
  );
});

test('enforces the pickup availability length bound', () => {
  assert.deepEqual(
    parsePickupCommand(message({ text: `/pickup ${'x'.repeat(500)}` })),
    { kind: 'set', chatId: 123, telegramUserId: 456, text: 'x'.repeat(500) },
  );
  assert.deepEqual(
    parsePickupCommand(message({ text: `/pickup ${'x'.repeat(501)}` })),
    { kind: 'invalid', chatId: 123, telegramUserId: 456 },
  );
});

test('ignores groups, bot-suffixed commands, unrelated commands, and malformed shapes', () => {
  for (const value of [
    message({ type: 'group' }),
    message({ type: 'supergroup' }),
    message({ text: '/pickup@example_bot' }),
    message({ text: '/language' }),
    undefined,
    null,
    { chat: { id: 123, type: 'private' }, from: { id: 456 }, text: 42 },
    { chat: { id: '123', type: 'private' }, from: { id: 456 }, text: '/pickup' },
    { chat: { id: 123, type: 'private' }, text: '/pickup' },
  ]) {
    assert.equal(parsePickupCommand(value), null);
  }
});
