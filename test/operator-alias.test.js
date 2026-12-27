import test from 'node:test';
import assert from 'node:assert/strict';

import { OperatorError } from '../tgcloud/lib/domain/operator-error.js';
import { validateOperatorAliasInput } from '../tgcloud/lib/domain/operator-alias.js';

const base = {
  buildingKey: 'pilot-building',
  apartmentKey: 'apt-01',
};

test('validates list/create/update/delete alias operator input', () => {
  assert.deepEqual(validateOperatorAliasInput({ action: 'list' }), { action: 'list' });

  assert.deepEqual(validateOperatorAliasInput({
    ...base,
    action: 'create',
    householdId: 10,
    alias: '  Müller  ',
  }), {
    action: 'create',
    ...base,
    householdId: 10,
    alias: 'Müller',
    normalizedAlias: 'muller',
  });

  assert.deepEqual(validateOperatorAliasInput({
    ...base,
    action: 'update',
    alias: 'Ada',
    newAlias: 'Straße',
  }), {
    action: 'update',
    ...base,
    alias: 'Ada',
    normalizedAlias: 'ada',
    newAlias: 'Straße',
    normalizedNewAlias: 'strasse',
  });

  assert.deepEqual(validateOperatorAliasInput({
    ...base,
    action: 'delete',
    alias: '  Oma  ',
  }), {
    action: 'delete',
    ...base,
    alias: 'Oma',
    normalizedAlias: 'oma',
  });
});

test('rejects invalid operator alias actions, fields, and values safely', () => {
  const cases = [
    [null, 'input'],
    [[], 'input'],
    [{ ...base, action: 'list', extra: true }, 'extra'],
    [base, 'action'],
    [{ ...base, action: 'rename' }, 'action'],
    [{ action: 'list', alias: 'Ada' }, 'alias'],
    [{ action: 'list', buildingKey: 'pilot-building' }, 'buildingKey'],
    [{ action: 'list', apartmentKey: 'apt-01' }, 'apartmentKey'],
    [{ ...base, action: 'create', householdId: 0, alias: 'Ada' }, 'householdId'],
    [{ ...base, action: 'create', householdId: '10', alias: 'Ada' }, 'householdId'],
    [{ ...base, action: 'create', householdId: 1.5, alias: 'Ada' }, 'householdId'],
    [{ ...base, action: 'create', householdId: 10 }, 'alias'],
    [{ ...base, action: 'create', householdId: 10, alias: '   ' }, 'alias'],
    [{ ...base, action: 'create', householdId: 10, alias: 'a'.repeat(51) }, 'alias'],
    [{ ...base, action: 'create', householdId: 10, alias: 'Ada', newAlias: 'Oma' }, 'newAlias'],
    [{ ...base, action: 'update', alias: 'Ada' }, 'newAlias'],
    [{ ...base, action: 'update', newAlias: 'Oma' }, 'alias'],
    [{ ...base, action: 'update', alias: 'Ada', newAlias: 'Oma', householdId: 10 }, 'householdId'],
    [{ ...base, action: 'delete' }, 'alias'],
    [{ ...base, action: 'delete', alias: 'Ada', newAlias: 'Oma' }, 'newAlias'],
  ];

  for (const [input, field] of cases) {
    assert.throws(
      () => validateOperatorAliasInput(input),
      (error) => error instanceof OperatorError
        && error.code === 'INVALID_INPUT'
        && error.field === field,
      `${JSON.stringify(input)} -> ${field}`,
    );
  }
});
