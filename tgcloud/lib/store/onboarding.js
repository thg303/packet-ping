import { kv } from 'sdk';

const PENDING_TTL_SECONDS = 1800;

function pendingKey(telegramUserId) {
  return `onboarding:${telegramUserId}`;
}

function awaitingKey(telegramUserId) {
  return `awaiting:${telegramUserId}`;
}

export async function savePendingInvitation(telegramUserId, context) {
  await kv.set(pendingKey(telegramUserId), context, { ttl: PENDING_TTL_SECONDS });
}

export async function getPendingInvitation(telegramUserId) {
  return kv.get(pendingKey(telegramUserId));
}

export async function clearPendingInvitation(telegramUserId) {
  await kv.delete(pendingKey(telegramUserId));
}

export async function getAwaiting(telegramUserId) {
  return kv.get(awaitingKey(telegramUserId));
}

export async function setAwaiting(telegramUserId, state) {
  await kv.set(awaitingKey(telegramUserId), state);
}

export async function clearAwaiting(telegramUserId) {
  await kv.delete(awaitingKey(telegramUserId));
}
