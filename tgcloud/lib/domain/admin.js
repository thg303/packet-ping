export function isAdminSender({
  chatType,
  chatId,
  senderId,
  ownerTelegramUserId,
}) {
  return chatType === 'private'
    && Number.isSafeInteger(ownerTelegramUserId)
    && ownerTelegramUserId > 0
    && Number.isSafeInteger(chatId)
    && Number.isSafeInteger(senderId)
    && chatId === ownerTelegramUserId
    && senderId === ownerTelegramUserId;
}

export function parseAdminCommand(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) return null;
  if (message.text.trim() !== '/admin') return null;
  return {
    chatId: message.chat.id,
    telegramUserId: message.from.id,
  };
}
