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
