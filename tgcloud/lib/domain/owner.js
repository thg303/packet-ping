import { invalidInput } from './operator-error.js';
import { object } from './operator-input.js';

export function isOwnerTelegramUserId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export function validateOwnerInput(input) {
  object(input, ['ownerTelegramUserId'], 'input');
  const ownerTelegramUserId = input.ownerTelegramUserId;
  if (!isOwnerTelegramUserId(ownerTelegramUserId)) {
    throw invalidInput('ownerTelegramUserId');
  }
  return { ownerTelegramUserId };
}
