import test from 'node:test';
import assert from 'node:assert/strict';

import { parseLanguageCommand } from '../tgcloud/lib/domain/language.js';

function message({ text = '/language', type = 'private', languageCode = 'de' } = {}) {
  return {
    chat: { id: 123, type },
    from: { id: 456, language_code: languageCode },
    text,
  };
}

test('parses a bare /language command as a request for language options', () => {
  assert.deepEqual(parseLanguageCommand(message()), {
    kind: 'options',
    chatId: 123,
    telegramUserId: 456,
    fallbackLanguage: 'de',
  });
});

test('parses a supported explicit language code with regional and separator variants', () => {
  assert.deepEqual(parseLanguageCommand(message({ text: '/language en-US', languageCode: 'ru' })), {
    kind: 'set',
    language: 'en',
    chatId: 123,
    telegramUserId: 456,
    fallbackLanguage: 'ru',
  });
  assert.deepEqual(parseLanguageCommand(message({ text: '  /language UK_UA  ', languageCode: 'tr' })), {
    kind: 'set',
    language: 'uk',
    chatId: 123,
    telegramUserId: 456,
    fallbackLanguage: 'tr',
  });
});

test('treats unsupported language requests as options in the fallback language', () => {
  assert.deepEqual(parseLanguageCommand(message({ text: '/language pt-BR', languageCode: 'en' })), {
    kind: 'options',
    chatId: 123,
    telegramUserId: 456,
    fallbackLanguage: 'en',
  });
  assert.deepEqual(parseLanguageCommand(message({ text: '/language de extra', languageCode: 'en' })), {
    kind: 'options',
    chatId: 123,
    telegramUserId: 456,
    fallbackLanguage: 'en',
  });
});

test('ignores groups, other commands, and malformed message shapes', () => {
  for (const value of [
    message({ type: 'group' }),
    message({ text: '/start' }),
    message({ text: '/language@example_bot' }),
    undefined,
    null,
    { chat: { id: 123, type: 'private' }, from: { id: 456 }, text: 42 },
    { chat: { id: '123', type: 'private' }, from: { id: 456 }, text: '/language' },
    { chat: { id: 123, type: 'private' }, text: '/language' },
  ]) {
    assert.equal(parseLanguageCommand(value), null);
  }
});
