import { resolveLanguage } from './i18n.js';

function parseNavigationCommand(message, command, kind) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) return null;
  if (message.text.trim() !== command) return null;
  return {
    kind,
    chatId: message.chat.id,
    telegramUserId: message.from.id,
    language: resolveLanguage(message.from?.language_code),
  };
}

export function parseMenuCommand(message) {
  return parseNavigationCommand(message, '/menu', 'menu');
}

export function parseCancelCommand(message) {
  return parseNavigationCommand(message, '/cancel', 'cancel');
}
