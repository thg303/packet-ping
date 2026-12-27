import { deleteState, getState, setState } from './state.js';

const NOTICE_TTL_SECONDS = 48 * 60 * 60;

function noticesKey(telegramUserId) {
  return `notice:${telegramUserId}`;
}

export async function addPendingNotice(telegramUserId, notice) {
  if (!Number.isSafeInteger(telegramUserId)) return;
  const existing = await getState(noticesKey(telegramUserId));
  const messages = Array.isArray(existing?.messages) ? existing.messages : [];
  messages.push(notice);
  await setState(noticesKey(telegramUserId), { messages }, NOTICE_TTL_SECONDS);
}

export async function takePendingNotices(telegramUserId) {
  if (!Number.isSafeInteger(telegramUserId)) return [];
  const key = noticesKey(telegramUserId);
  const existing = await getState(key);
  if (!existing) return [];
  await deleteState(key);
  return Array.isArray(existing.messages) ? existing.messages : [];
}
