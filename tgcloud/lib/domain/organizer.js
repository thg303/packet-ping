import { invalidInput } from './operator-error.js';
import { object } from './operator-input.js';
import { normalizeOrganizerTelegramUsername } from './organizer-username.js';

export function isOrganizerTelegramUserId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export function validateOrganizerInput(input) {
  object(input, ['organizerTelegramUserId', 'organizerTelegramUsername'], 'input');
  const hasUserId = input.organizerTelegramUserId !== undefined;
  const hasUsername = input.organizerTelegramUsername !== undefined;
  if (!hasUserId && !hasUsername) throw invalidInput('input');

  const result = {};
  if (hasUserId) {
    const organizerTelegramUserId = input.organizerTelegramUserId;
    if (!isOrganizerTelegramUserId(organizerTelegramUserId)) {
      throw invalidInput('organizerTelegramUserId');
    }
    result.organizerTelegramUserId = organizerTelegramUserId;
  }
  if (hasUsername) {
    result.organizerTelegramUsername = normalizeOrganizerTelegramUsername(
      input.organizerTelegramUsername,
    );
  }
  return result;
}
