import test from 'node:test';
import assert from 'node:assert/strict';

import { parseInviteCommand } from '../tgcloud/lib/domain/invite.js';

function message({ text = '/invite', type = 'private' } = {}) {
  return {
    chat: { id: 123, type },
    from: { id: 456, language_code: 'en' },
    text,
  };
}

test('parses a private /invite command from an active member', () => {
  assert.deepEqual(parseInviteCommand(message()), {
    kind: 'invite',
    chatId: 123,
    telegramUserId: 456,
    language: 'en',
  });
  assert.deepEqual(parseInviteCommand(message({ text: '  /invite  ' })), {
    kind: 'invite',
    chatId: 123,
    telegramUserId: 456,
    language: 'en',
  });
  assert.deepEqual(
    parseInviteCommand({
      chat: { id: 123, type: 'private' },
      from: { id: 456, language_code: 'zz-ZZ' },
      text: '/invite',
    }),
    {
      kind: 'invite',
      chatId: 123,
      telegramUserId: 456,
      language: 'de',
    },
  );
});

test('ignores groups, extra arguments, bot-suffixed commands, and malformed shapes', () => {
  for (const value of [
    message({ type: 'group' }),
    message({ type: 'supergroup' }),
    message({ text: '/invite extra' }),
    message({ text: '/invite@example_bot' }),
    message({ text: '/start' }),
    undefined,
    null,
    { chat: { id: 123, type: 'private' }, from: { id: 456 }, text: 42 },
    { chat: { id: '123', type: 'private' }, from: { id: 456 }, text: '/invite' },
    { chat: { id: 123, type: 'private' }, text: '/invite' },
  ]) {
    assert.equal(parseInviteCommand(value), null);
  }
});
