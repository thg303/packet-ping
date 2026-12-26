import test from 'node:test';
import assert from 'node:assert/strict';

import { OperatorError } from '../tgcloud/lib/domain/operator-error.js';
import { classifyRevocation, validateRevokeInput } from '../tgcloud/lib/domain/revoke.js';

const valid = {
  buildingKey: 'pilot-building',
  apartmentKey: 'apt-01',
  alias: '  Müller  ',
  telegramUserId: 123456789,
};

test('validates organizer revocation input with safe field paths', () => {
  assert.deepEqual(validateRevokeInput(valid), {
    buildingKey: 'pilot-building',
    apartmentKey: 'apt-01',
    alias: 'Müller',
    normalizedAlias: 'muller',
    telegramUserId: 123456789,
  });
  const withoutId = validateRevokeInput({
    buildingKey: 'pilot-building',
    apartmentKey: 'apt-01',
    alias: 'Müller',
  });
  assert.equal(withoutId.telegramUserId, null);

  const cases = [
    [null, 'input'],
    [{ ...valid, extra: true }, 'extra'],
    [{ ...valid, buildingKey: 'bad key' }, 'buildingKey'],
    [{ ...valid, apartmentKey: '' }, 'apartmentKey'],
    [{ ...valid, alias: '   ' }, 'alias'],
    [{ ...valid, alias: 'a'.repeat(51) }, 'alias'],
    [{ ...valid, telegramUserId: 0 }, 'telegramUserId'],
    [{ ...valid, telegramUserId: '123' }, 'telegramUserId'],
    [{ ...valid, telegramUserId: 1.5 }, 'telegramUserId'],
  ];
  for (const [input, field] of cases) {
    assert.throws(
      () => validateRevokeInput(input),
      (error) => error instanceof OperatorError
        && error.code === 'INVALID_INPUT'
        && error.field === field,
      field,
    );
  }
});

test('classifies active, already revoked, and unknown members idempotently', () => {
  assert.deepEqual(classifyRevocation({ status: 'active' }), { kind: 'revoke' });
  assert.deepEqual(classifyRevocation({ status: 'revoked' }), { kind: 'already_revoked' });
  assert.deepEqual(classifyRevocation({ status: 'departed' }), { kind: 'not_found' });
  assert.deepEqual(classifyRevocation(null), { kind: 'not_found' });
});
