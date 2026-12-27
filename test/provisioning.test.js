import test from 'node:test';
import assert from 'node:assert/strict';

import { asOperatorError, OperatorError } from '../tgcloud/lib/domain/operator-error.js';
import {
  apartmentConflict,
  validateProvisioningInput,
} from '../tgcloud/lib/domain/provisioning.js';

const valid = {
  buildingKey: 'pilot-building',
  apartments: [{
    key: 'apt-01',
    floor: ' 1 ',
    addressLabel: ' Example entrance ',
  }],
};

test('normalizes valid provisioning input', () => {
  const result = validateProvisioningInput(valid);
  assert.equal(result.buildingKey, 'pilot-building');
  assert.equal(result.apartments[0].floor, '1');
  assert.equal(result.apartments[0].addressLabel, 'Example entrance');
});

test('normalizes optional per-language address labels', () => {
  const result = validateProvisioningInput({
    buildingKey: 'pilot-building',
    apartments: [{
      key: 'apt-01',
      floor: '1',
      addressLabel: 'Example entrance',
      addressLabels: {
        de: ' Beispiel Eingang ',
        ar: ' مدخل المثال ',
      },
    }],
  });
  assert.deepEqual(result.apartments[0].addressLabels, {
    de: 'Beispiel Eingang',
    ar: 'مدخل المثال',
  });
});

test('rejects malformed per-language address labels with safe field paths', () => {
  const apartment = { key: 'apt-01', floor: '1', addressLabel: 'Example' };
  const cases = [
    [{ ...apartment, addressLabels: { xx: 'Unknown' } }, 'apartments[0].addressLabels.xx'],
    [{ ...apartment, addressLabels: { de: '' } }, 'apartments[0].addressLabels.de'],
    [{ ...apartment, addressLabels: { de: 'x'.repeat(161) } }, 'apartments[0].addressLabels.de'],
    [{ ...apartment, addressLabels: { de: '\n' } }, 'apartments[0].addressLabels.de'],
    [{ ...apartment, addressLabels: null }, 'apartments[0].addressLabels'],
  ];
  for (const [item, field] of cases) {
    assert.throws(
      () => validateProvisioningInput({ buildingKey: 'pilot-building', apartments: [item] }),
      (error) => error instanceof OperatorError
        && error.code === 'INVALID_INPUT'
        && error.field === field,
    );
  }
});

test('enforces key, text, and apartment bounds', () => {
  const apartment = { key: 'apt-01', floor: '1', addressLabel: 'Example' };
  assert.doesNotThrow(() => validateProvisioningInput({
    buildingKey: 'b'.repeat(64),
    apartments: [{ ...apartment, key: 'a'.repeat(64), floor: 'f'.repeat(32), addressLabel: 'x'.repeat(160) }],
  }));
  assert.throws(() => validateProvisioningInput({ buildingKey: 'b'.repeat(65), apartments: [apartment] }), /buildingKey/);
  assert.throws(() => validateProvisioningInput({
    buildingKey: 'pilot-building',
    apartments: [{ ...apartment, floor: 'f'.repeat(33) }],
  }), /floor/);
  assert.throws(() => validateProvisioningInput({
    buildingKey: 'pilot-building',
    apartments: [{ ...apartment, addressLabel: 'x'.repeat(161) }],
  }), /addressLabel/);

  const apartments = (count) => Array.from({ length: count }, (_, index) => ({
    ...apartment,
    key: `apt-${index}`,
  }));
  assert.doesNotThrow(() => validateProvisioningInput({ buildingKey: 'pilot-building', apartments: apartments(200) }));
  assert.throws(() => validateProvisioningInput({ buildingKey: 'pilot-building', apartments: apartments(201) }), /apartments/);
});

test('rejects malformed input with safe field paths', () => {
  const cases = [
    [null, 'input'],
    [{ ...valid, extra: true }, 'input'],
    [{ ...valid, buildingKey: 'bad key' }, 'buildingKey'],
    [{ ...valid, apartments: [] }, 'apartments'],
    [{ ...valid, apartments: [{ ...valid.apartments[0], floor: '\n' }] }, 'apartments[0].floor'],
    [{ ...valid, apartments: [{ ...valid.apartments[0], households: [] }] }, 'apartments[0].households'],
  ];

  for (const [input, field] of cases) {
    assert.throws(
      () => validateProvisioningInput(input),
      (error) => error instanceof OperatorError && error.code === 'INVALID_INPUT' && error.field === field,
    );
  }
});

test('rejects duplicate apartment keys', () => {
  const apartment = valid.apartments[0];
  assert.throws(() => validateProvisioningInput({
    buildingKey: 'pilot-building',
    apartments: [apartment, apartment],
  }), /apartments\[1\]\.key/);
});

test('compares immutable apartment data but ignores lifecycle fields', () => {
  const input = valid.apartments[0];
  const row = {
    buildingId: 10,
    floor: '1',
    addressLabel: 'Example entrance',
    status: 'inactive',
    planFileId: 'later-plan',
  };
  assert.equal(apartmentConflict(input, row, 10), null);
  assert.equal(apartmentConflict(input, { ...row, floor: '2' }, 10), 'floor');
  assert.equal(apartmentConflict(input, row, 11), 'building_id');
});

test('returns the stored field for an address label conflict', () => {
  const input = { floor: '1', addressLabel: 'Original' };
  const row = { buildingId: 10, floor: '1', addressLabel: 'Changed' };
  assert.equal(apartmentConflict(input, row, 10), 'address_label');
});

test('preserves operator errors and safely wraps unknown errors', () => {
  const original = new OperatorError('PROVISIONING_CONFLICT', 'Safe conflict');
  assert.equal(asOperatorError(original), original);

  const wrapped = asOperatorError(new Error('sensitive store detail'));
  assert.ok(wrapped instanceof OperatorError);
  assert.equal(wrapped.code, 'OPERATOR_STORE_FAILED');
  assert.equal(wrapped.message.includes('sensitive store detail'), false);
});

test('operator errors never include a supplied sensitive value', () => {
  assert.throws(
    () => validateProvisioningInput({ ...valid, buildingKey: 'secret name' }),
    (error) => !error.message.includes('secret name') && !String(error.field).includes('secret name'),
  );
});
