import { resolveLanguage } from './i18n.js';

export function parseStartMessage(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) return null;

  const trimmed = message.text.trim();
  if (trimmed === '/start') {
    return {
      kind: 'start',
      chatId: message.chat.id,
      telegramUserId: message.from.id,
      language: resolveLanguage(message.from?.language_code),
      token: null,
    };
  }
  if (!/^\/start[ \t\r\n]/.test(trimmed)) return null;

  return {
    kind: 'start',
    chatId: message.chat.id,
    telegramUserId: message.from.id,
    language: resolveLanguage(message.from?.language_code),
    token: trimmed.slice('/start'.length).trim(),
  };
}
