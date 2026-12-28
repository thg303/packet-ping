import { deleteState, getState, setState } from './state.js';

export const ADMIN_STATE_TTL_SECONDS = 15 * 60;

function adminKey(telegramUserId) {
  return `admin:${telegramUserId}`;
}

export async function getAdminState(telegramUserId, now = new Date()) {
  return getState(adminKey(telegramUserId), now);
}

export async function setAdminState(telegramUserId, state, now = new Date()) {
  await setState(
    adminKey(telegramUserId),
    state,
    ADMIN_STATE_TTL_SECONDS,
    now,
  );
}

export async function clearAdminState(telegramUserId) {
  await deleteState(adminKey(telegramUserId));
}
