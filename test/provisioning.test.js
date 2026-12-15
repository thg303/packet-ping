import test from 'node:test';
import assert from 'node:assert/strict';

import { asOperatorError, OperatorError } from '../tgcloud/lib/domain/operator-error.js';
import {
  apartmentConflict,
  householdConflict,
  validateProvisioningInput,
} from '../tgcloud/lib/domain/provisioning.js';

const valid = {
  buildingKey: 'pilot-building',
  apartments: [{
    key: 'apt-01',
    floor: ' 1 ',
    addressLabel: ' Example entrance ',
    households: [{ mailboxKey: 'apt-01-a' }, { mailboxKey: 'apt-01-b' }],
  }],
};

test('normalizes valid provisioning input and defaults households', () => {
  const result = validateProvisioningInput(valid);
  assert.equal(result.buildingKey, 'pilot-building');
  assert.equal(result.apartments[0].floor, '1');
  assert.equal(result.apartments[0].addressLabel, 'Example entrance');
  assert.equal(result.apartments[0].households.length, 2);

  const withoutHouseholds = validateProvisioningInput({
    buildingKey: 'pilot-building',
    apartments: [{ key: 'apt-02', floor: '2', addressLabel: 'Second' }],
  });
  assert.deepEqual(withoutHouseholds.apartments[0].households, []);
});

test('enforces key, text, apartment, and household bounds', () => {
  const apartment = { key: 'apt-01', floor: '1', addressLabel: 'Example', households: [] };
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

  const households = (count) => Array.from({ length: count }, (_, index) => ({ mailboxKey: `mailbox-${index}` }));
  assert.doesNotThrow(() => validateProvisioningInput({
    buildingKey: 'pilot-building',
    apartments: [{ ...apartment, households: households(500) }],
  }));
  assert.throws(() => validateProvisioningInput({
    buildingKey: 'pilot-building',
    apartments: [{ ...apartment, households: households(501) }],
  }), /households/);
});

test('enforces the aggregate household bound across apartments', () => {
  const households = (prefix, count) => Array.from({ length: count }, (_, index) => ({
    mailboxKey: `${prefix}-${index}`,
  }));
  const input = (secondHouseholdCount) => ({
    buildingKey: 'pilot-building',
    apartments: [
      { key: 'apt-01', floor: '1', addressLabel: 'First', households: households('apt-01', 250) },
      { key: 'apt-02', floor: '2', addressLabel: 'Second', households: households('apt-02', secondHouseholdCount) },
    ],
  });

  assert.doesNotThrow(() => validateProvisioningInput(input(250)));
  assert.throws(
    () => validateProvisioningInput(input(251)),
    (error) => error instanceof OperatorError && error.field === 'apartments[1].households',
  );
});

test('rejects malformed input with safe field paths', () => {
  const cases = [
    [null, 'input'],
    [{ ...valid, extra: true }, 'input'],
    [{ ...valid, buildingKey: 'bad key' }, 'buildingKey'],
    [{ ...valid, apartments: [] }, 'apartments'],
    [{ ...valid, apartments: [{ ...valid.apartments[0], floor: '\n' }] }, 'apartments[0].floor'],
  ];

  for (const [input, field] of cases) {
    assert.throws(
      () => validateProvisioningInput(input),
      (error) => error instanceof OperatorError && error.code === 'INVALID_INPUT' && error.field === field,
    );
  }
});

test('rejects duplicate apartment and mailbox keys', () => {
  const apartment = valid.apartments[0];
  assert.throws(() => validateProvisioningInput({
    buildingKey: 'pilot-building',
    apartments: [apartment, apartment],
  }), /apartments\[1\]\.key/);

  assert.throws(() => validateProvisioningInput({
    buildingKey: 'pilot-building',
    apartments: [{
      ...apartment,
      households: [{ mailboxKey: 'same' }, { mailboxKey: 'same' }],
    }],
  }), /apartments\[0\]\.households\[1\]\.mailboxKey/);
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

test('compares household parents without comparing status or disambiguator', () => {
  const input = { mailboxKey: 'apt-01-a' };
  const row = {
    buildingId: 10,
    apartmentId: 20,
    status: 'active',
    disambiguator: 'Consented later',
  };
  assert.equal(householdConflict(input, row, 10, 20), null);
  assert.equal(householdConflict(input, row, 10, 21), 'apartment_id');
  assert.equal(householdConflict(input, row, 11, 20), 'building_id');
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
