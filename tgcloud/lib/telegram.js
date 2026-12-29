import { api, InputFile } from 'sdk';

import { selectPhotoSize } from './domain/plans.js';

export async function sendPlanPhoto({
  chatId,
  blob,
  fileId,
  caption = undefined,
  parseMode = undefined,
  replyMarkup = undefined,
}) {
  const extra = {};
  if (caption !== undefined) extra.caption = caption;
  if (parseMode !== undefined) extra.parse_mode = parseMode;
  if (replyMarkup !== undefined) extra.reply_markup = replyMarkup;

  if (typeof fileId === 'string' && fileId.length > 0) {
    try {
      const sent = await api.sendPhoto({ chat_id: chatId, photo: fileId, ...extra });
      return {
        ok: true,
        via: 'file_id',
        cacheFileId: null,
        messageId: Number.isSafeInteger(sent?.message_id) ? sent.message_id : null,
      };
    } catch {}
  }

  if (!(blob instanceof Uint8Array) || blob.length === 0) {
    return { ok: false, via: null, cacheFileId: null };
  }

  const sent = await api.sendPhoto({
    chat_id: chatId,
    photo: new InputFile(blob, 'plan.jpg', { type: 'image/jpeg' }),
    ...extra,
  });
  const selected = selectPhotoSize(Array.isArray(sent) ? sent : sent?.photo);
  return {
    ok: true,
    via: 'blob',
    cacheFileId: selected?.fileId ?? null,
    messageId: Number.isSafeInteger(sent?.message_id) ? sent.message_id : null,
  };
}
