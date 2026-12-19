import test from 'node:test';
import assert from 'node:assert/strict';

import { parseStartMessage } from '../tgcloud/lib/domain/start.js';

function message({ text = '/start', type = 'private', languageCode = 'de' } = {}) {
  return {
    chat: { id: 123, type },
    from: { id: 456, language_code: languageCode },
    text,
  };
}

test('parses a token-free private start as an entry point', () => {
  assert.deepEqual(parseStartMessage(message()), {
    kind: 'start',
    chatId: 123,
    telegramUserId: 456,
    language: 'de',
    token: null,
  });
  assert.deepEqual(parseStartMessage(message({ text: '  /start  ', languageCode: 'en-US' })), {
    kind: 'start',
    chatId: 123,
    telegramUserId: 456,
    language: 'en',
    token: null,
  });
});

test('parses a private token-bearing start and preserves raw payloads for neutral rejection', () => {
  assert.deepEqual(parseStartMessage(message({ text: '/start BwcHBwcHBwcHBwcHBwcHBw', languageCode: 'en-US' })), {
    kind: 'start',
    chatId: 123,
    telegramUserId: 456,
    language: 'en',
    token: 'BwcHBwcHBwcHBwcHBwcHBw',
  });
  assert.deepEqual(parseStartMessage(message({ text: '  /start not-a-valid-token  ' })), {
    kind: 'start',
    chatId: 123,
    telegramUserId: 456,
    language: 'de',
    token: 'not-a-valid-token',
  });
});

test('ignores non-start commands, groups, and malformed shapes', () => {
  for (const value of [
    message({ text: '/start@example_bot' }),
    message({ text: '/menu' }),
    message({ text: '/help' }),
    message({ text: 'hello' }),
    message({ text: '' }),
    message({ text: null }),
    message({ type: 'group' }),
    message({ type: 'supergroup' }),
    message({ text: '/start BwcHBwcHBwcHBwcHBwcHBw', type: 'group' }),
    undefined,
    null,
    {},
    { chat: { id: 123, type: 'private' }, text: '/start' },
    { chat: { id: 123, type: 'private' }, from: { id: '456' }, text: '/start' },
    { chat: { id: '123', type: 'private' }, from: { id: 456 }, text: '/start' },
    { chat: { id: 1, type: 'private' }, from: { id: 2 }, text: 42 },
  ]) {
    assert.equal(parseStartMessage(value), null);
  }
});
