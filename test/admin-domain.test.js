import test from 'node:test';
import assert from 'node:assert/strict';

import { isAdminSender, parseAdminCommand } from '../tgcloud/lib/domain/admin.js';

test('authorizes only the configured numeric organizer in the matching private chat', () => {
  assert.equal(isAdminSender({
    chatType: 'private',
    chatId: 900,
    senderId: 900,
    organizerTelegramUserId: 900,
  }), true);

  for (const input of [
    { chatType: 'group', chatId: 900, senderId: 900, organizerTelegramUserId: 900 },
    { chatType: 'private', chatId: 900, senderId: 901, organizerTelegramUserId: 900 },
    { chatType: 'private', chatId: 901, senderId: 901, organizerTelegramUserId: 900 },
    { chatType: 'private', chatId: 900, senderId: 900, organizerTelegramUserId: null },
    { chatType: 'private', chatId: 900, senderId: 900, organizerTelegramUserId: 0 },
    { chatType: 'private', chatId: '900', senderId: 900, organizerTelegramUserId: 900 },
  ]) {
    assert.equal(isAdminSender(input), false, JSON.stringify(input));
  }
});

test('parses the private /admin command and rejects other shapes', () => {
  const message = {
    chat: { id: 900, type: 'private' },
    from: { id: 900, language_code: 'en' },
    text: '  /admin  ',
  };
  assert.deepEqual(parseAdminCommand(message), { chatId: 900, telegramUserId: 900 });
  assert.equal(parseAdminCommand({ ...message, text: '/admin help' }), null);
  assert.equal(parseAdminCommand({ ...message, chat: { id: 900, type: 'group' } }), null);
  assert.equal(parseAdminCommand({ ...message, from: {} }), null);
});
