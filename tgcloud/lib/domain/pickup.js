const PICKUP_COMMAND = /^\/pickup(?:[ \t\r\n]+([\s\S]*))?$/;
const MAX_PICKUP_TEXT_LENGTH = 500;

export function parsePickupCommand(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) return null;

  const match = PICKUP_COMMAND.exec(message.text.trim());
  if (!match) return null;

  const base = { chatId: message.chat.id, telegramUserId: message.from.id };
  const text = match[1]?.trim() ?? '';
  if (!text) return { kind: 'show', ...base };
  if (text.toLowerCase() === 'clear') return { kind: 'clear', ...base };
  if (text.length > MAX_PICKUP_TEXT_LENGTH) return { kind: 'invalid', ...base };
  return { kind: 'set', text, ...base };
}
