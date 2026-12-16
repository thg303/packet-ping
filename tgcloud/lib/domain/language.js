import { isSupportedLanguage, resolveLanguage } from './i18n.js';

const LANGUAGE_COMMAND = /^\/language(?:[ \t]+(.*))?$/;

export function parseLanguageCommand(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) return null;

  const match = LANGUAGE_COMMAND.exec(message.text.trim());
  if (!match) return null;

  const base = {
    chatId: message.chat.id,
    telegramUserId: message.from.id,
    fallbackLanguage: resolveLanguage(message.from?.language_code),
  };
  const requested = match[1]?.trim();
  if (!requested || /\s/.test(requested)) return { kind: 'options', ...base };

  const normalized = requested.toLowerCase().replaceAll('_', '-').split('-')[0];
  if (!isSupportedLanguage(normalized)) return { kind: 'options', ...base };
  return { kind: 'set', language: normalized, ...base };
}
