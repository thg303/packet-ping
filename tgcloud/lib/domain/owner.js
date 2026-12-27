import { invalidInput } from './operator-error.js';
import { object } from './operator-input.js';
import { normalizeOrganizerTelegramUsername } from './organizer-username.js';

export function isOwnerTelegramUserId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export function validateOwnerInput(input) {
  object(input, ['ownerTelegramUserId', 'organizerTelegramUsername'], 'input');
  const hasOwner = input.ownerTelegramUserId !== undefined;
  const hasUsername = input.organizerTelegramUsername !== undefined;
  if (!hasOwner && !hasUsername) throw invalidInput('input');

  const result = {};
  if (hasOwner) {
    const ownerTelegramUserId = input.ownerTelegramUserId;
    if (!isOwnerTelegramUserId(ownerTelegramUserId)) {
      throw invalidInput('ownerTelegramUserId');
    }
    result.ownerTelegramUserId = ownerTelegramUserId;
  }
  if (hasUsername) {
    result.organizerTelegramUsername = normalizeOrganizerTelegramUsername(
      input.organizerTelegramUsername,
    );
  }
  return result;
}
