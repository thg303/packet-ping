import { invalidInput } from './operator-error.js';

const USERNAME_PATTERN = /^[A-Za-z0-9_]{5,32}$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export function isOrganizerTelegramUsername(value) {
  return typeof value === 'string' && USERNAME_PATTERN.test(value);
}

export function normalizeOrganizerTelegramUsername(value) {
  if (typeof value !== 'string') throw invalidInput('organizerTelegramUsername');
  const trimmed = value.trim();
  const username = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  if (CONTROL_CHARACTERS.test(trimmed) || !USERNAME_PATTERN.test(username)) {
    throw invalidInput('organizerTelegramUsername');
  }
  return username;
}
