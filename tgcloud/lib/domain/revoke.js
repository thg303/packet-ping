import { invalidInput } from './operator-error.js';
import { key, object } from './operator-input.js';

export function validateRevokeInput(input) {
  object(input, ['buildingKey', 'mailboxKey', 'telegramUserId'], 'input');
  const buildingKey = key(input.buildingKey, 'buildingKey');
  const mailboxKey = key(input.mailboxKey, 'mailboxKey');
  if (!Number.isSafeInteger(input.telegramUserId) || input.telegramUserId < 1) {
    throw invalidInput('telegramUserId');
  }
  return { buildingKey, mailboxKey, telegramUserId: input.telegramUserId };
}

export function classifyRevocation(member) {
  if (!member) return { kind: 'not_found' };
  if (member.status === 'revoked') return { kind: 'already_revoked' };
  if (member.status !== 'active') return { kind: 'not_found' };
  return { kind: 'revoke' };
}
