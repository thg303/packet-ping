import { api, InputFile } from 'sdk';

import { selectPhotoSize } from './domain/plans.js';

export async function sendPlanPhoto({ chatId, blob, fileId }) {
  if (typeof fileId === 'string' && fileId.length > 0) {
    try {
      await api.sendPhoto({ chat_id: chatId, photo: fileId });
      return { ok: true, via: 'file_id', cacheFileId: null };
    } catch {}
  }

  if (!(blob instanceof Uint8Array) || blob.length === 0) {
    return { ok: false, via: null, cacheFileId: null };
  }

  const sent = await api.sendPhoto({
    chat_id: chatId,
    photo: new InputFile(blob, 'plan.jpg', { type: 'image/jpeg' }),
  });
  const selected = selectPhotoSize(Array.isArray(sent) ? sent : sent?.photo);
  return {
    ok: true,
    via: 'blob',
    cacheFileId: selected?.fileId ?? null,
  };
}
