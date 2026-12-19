import test from 'node:test';
import assert from 'node:assert/strict';

import { parseCancelCommand, parseMenuCommand } from '../tgcloud/lib/domain/navigation.js';

function message({ text = '/menu', type = 'private', languageCode = 'en-US' } = {}) {
  return {
    chat: { id: 123, type },
    from: { id: 456, language_code: languageCode },
    text,
  };
}

test('parses private menu and cancel commands with the detected language', () => {
  assert.deepEqual(parseMenuCommand(message({ text: '  /menu  ' })), {
    kind: 'menu',
    chatId: 123,
    telegramUserId: 456,
    language: 'en',
  });
  assert.deepEqual(parseCancelCommand(message({ text: '/cancel' })), {
    kind: 'cancel',
    chatId: 123,
    telegramUserId: 456,
    language: 'en',
  });
});

test('ignores groups, bot-suffixed commands, other text, and malformed shapes', () => {
  for (const value of [
    message({ type: 'group' }),
    message({ type: 'supergroup' }),
    message({ text: '/menu@example_bot' }),
    message({ text: '/cancel extra' }),
    message({ text: '/start' }),
    undefined,
    null,
    {},
    { chat: { id: 123, type: 'private' }, from: { id: 456 }, text: 42 },
    { chat: { id: '123', type: 'private' }, from: { id: 456 }, text: '/menu' },
    { chat: { id: 123, type: 'private' }, text: '/menu' },
  ]) {
    assert.equal(parseMenuCommand(value), null);
    assert.equal(parseCancelCommand(value), null);
  }
});
