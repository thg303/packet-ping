import test from 'node:test';
import assert from 'node:assert/strict';

import { getStartReply } from '../tgcloud/lib/domain/start.js';

function message({ text = '/start', type = 'private', languageCode = 'de' } = {}) {
  return {
    chat: { id: 123, type },
    from: { id: 456, language_code: languageCode },
    text,
  };
}

test('returns one German welcome descriptor for an exact private start', () => {
  assert.deepEqual(getStartReply(message()), {
    chatId: 123,
    language: 'de',
    text: 'Willkommen bei PaketPing!',
  });
});

test('uses the detected language and tolerates surrounding whitespace', () => {
  assert.deepEqual(getStartReply(message({ text: '  /start  ', languageCode: 'en-US' })), {
    chatId: 123,
    language: 'en',
    text: 'Welcome to PaketPing!',
  });
});

test('ignores starts with payloads and all other text', () => {
  for (const text of ['/start secret-token', '/start@example_bot', '/help', 'hello', '', null]) {
    assert.equal(getStartReply(message({ text })), null);
  }
});

test('ignores groups and supergroups', () => {
  assert.equal(getStartReply(message({ type: 'group' })), null);
  assert.equal(getStartReply(message({ type: 'supergroup' })), null);
});

test('ignores malformed message shapes without throwing', () => {
  const values = [
    undefined,
    null,
    {},
    { chat: { id: 1, type: 'private' }, text: 42 },
    { chat: { type: 'private' }, text: '/start' },
    { chat: { id: 'not-a-number', type: 'private' }, text: '/start' },
  ];
  for (const value of values) {
    assert.equal(getStartReply(value), null);
  }
});
