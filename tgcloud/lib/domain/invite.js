import { resolveLanguage } from './i18n.js';

export function parseInviteCommand(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) return null;
  if (message.text.trim() !== '/invite') return null;
  return {
    kind: 'invite',
    chatId: message.chat.id,
    telegramUserId: message.from.id,
    language: resolveLanguage(message.from?.language_code),
  };
}
