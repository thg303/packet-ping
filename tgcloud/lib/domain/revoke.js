import { normalizeAliasLabel } from './normalize.js';
import { invalidInput } from './operator-error.js';
import { key, object, text } from './operator-input.js';

export function validateRevokeInput(input) {
  object(input, ['buildingKey', 'apartmentKey', 'alias', 'telegramUserId'], 'input');
  const buildingKey = key(input.buildingKey, 'buildingKey');
  const apartmentKey = key(input.apartmentKey, 'apartmentKey');
  const alias = text(input.alias, 50, 'alias');
  const telegramUserId = input.telegramUserId === undefined ? null : input.telegramUserId;
  if (telegramUserId !== null
    && (!Number.isSafeInteger(telegramUserId) || telegramUserId < 1)) {
    throw invalidInput('telegramUserId');
  }
  return {
    buildingKey,
    apartmentKey,
    alias,
    normalizedAlias: normalizeAliasLabel(alias),
    telegramUserId,
  };
}

export function classifyRevocation(member) {
  if (!member) return { kind: 'not_found' };
  if (member.status === 'revoked') return { kind: 'already_revoked' };
  if (member.status !== 'active') return { kind: 'not_found' };
  return { kind: 'revoke' };
}
