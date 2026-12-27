import { normalizeAliasLabel } from './normalize.js';
import { invalidInput } from './operator-error.js';
import { key, object, text } from './operator-input.js';

const ACTIONS = {
  list: ['action'],
  create: ['action', 'buildingKey', 'apartmentKey', 'householdId', 'alias'],
  update: ['action', 'buildingKey', 'apartmentKey', 'alias', 'newAlias'],
  delete: ['action', 'buildingKey', 'apartmentKey', 'alias'],
};

function positiveInteger(value, path) {
  if (!Number.isSafeInteger(value) || value < 1) throw invalidInput(path);
  return value;
}

export function validateOperatorAliasInput(input) {
  object(input, ['action', 'buildingKey', 'apartmentKey', 'householdId', 'alias', 'newAlias'], 'input');
  const action = input.action;
  if (typeof action !== 'string' || !Object.hasOwn(ACTIONS, action)) throw invalidInput('action');
  object(input, ACTIONS[action], 'input');

  const result = { action };
  if (action === 'list') return result;

  result.buildingKey = key(input.buildingKey, 'buildingKey');
  result.apartmentKey = key(input.apartmentKey, 'apartmentKey');

  if (action === 'create') {
    result.householdId = positiveInteger(input.householdId, 'householdId');
    result.alias = text(input.alias, 50, 'alias');
    result.normalizedAlias = normalizeAliasLabel(result.alias);
  }

  if (action === 'update') {
    result.alias = text(input.alias, 50, 'alias');
    result.normalizedAlias = normalizeAliasLabel(result.alias);
    result.newAlias = text(input.newAlias, 50, 'newAlias');
    result.normalizedNewAlias = normalizeAliasLabel(result.newAlias);
  }

  if (action === 'delete') {
    result.alias = text(input.alias, 50, 'alias');
    result.normalizedAlias = normalizeAliasLabel(result.alias);
  }

  return result;
}
