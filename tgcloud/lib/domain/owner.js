import { invalidInput } from './operator-error.js';
import { object } from './operator-input.js';

export function validateOwnerInput(input) {
  object(input, ['ownerTelegramUserId'], 'input');
  const ownerTelegramUserId = input.ownerTelegramUserId;
  if (!Number.isSafeInteger(ownerTelegramUserId) || ownerTelegramUserId < 1) {
    throw invalidInput('ownerTelegramUserId');
  }
  return { ownerTelegramUserId };
}
