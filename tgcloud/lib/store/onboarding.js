import { deleteState, getState, setState } from './state.js';

const PENDING_TTL_SECONDS = 1800;
const AWAITING_TTL_SECONDS = 24 * 60 * 60;

function pendingKey(telegramUserId) {
  return `onboarding:${telegramUserId}`;
}

function awaitingKey(telegramUserId) {
  return `awaiting:${telegramUserId}`;
}

export async function savePendingInvitation(telegramUserId, context) {
  await setState(pendingKey(telegramUserId), context, PENDING_TTL_SECONDS);
}

export async function getPendingInvitation(telegramUserId) {
  return getState(pendingKey(telegramUserId));
}

export async function clearPendingInvitation(telegramUserId) {
  await deleteState(pendingKey(telegramUserId));
}

export async function getAwaiting(telegramUserId) {
  return getState(awaitingKey(telegramUserId));
}

export async function setAwaiting(telegramUserId, state) {
  await setState(awaitingKey(telegramUserId), state, AWAITING_TTL_SECONDS);
}

export async function clearAwaiting(telegramUserId) {
  await deleteState(awaitingKey(telegramUserId));
}
