import { resolveLanguage, translate } from './i18n.js';

export function getStartReply(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id)) return null;
  if (message.text.trim() !== '/start') return null;

  const language = resolveLanguage(message.from?.language_code);
  return {
    chatId: message.chat.id,
    language,
    text: translate(language, 'welcome'),
  };
}

export function parseStartMessage(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id)) return null;

  const trimmed = message.text.trim();
  if (trimmed === '/start') return { kind: 'welcome', chatId: message.chat.id };
  if (!/^\/start[ \t\r\n]/.test(trimmed)) return null;
  if (!Number.isSafeInteger(message.from?.id)) return null;

  return {
    kind: 'redeem',
    chatId: message.chat.id,
    telegramUserId: message.from.id,
    language: resolveLanguage(message.from?.language_code),
    token: trimmed.slice('/start'.length).trim(),
  };
}
