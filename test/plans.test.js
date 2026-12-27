import test from 'node:test';
import assert from 'node:assert/strict';

import {
  authorizePlanAccess,
  selectPhotoSize,
  selectPlanPhotoSize,
  toBytes,
  validatePlanInput,
} from '../tgcloud/lib/domain/plans.js';

const buildingKey = 'pilot-building';
const apartmentKey = 'apt-01';

test('validates operator plan input and selects a downscaled Telegram photo size', () => {
  const result = validatePlanInput({
    buildingKey,
    apartmentKey,
    photo: [
      { file_id: 'small', file_unique_id: 'u1', width: 90, height: 90, file_size: 100 },
      { file_id: 'medium', file_unique_id: 'u2', width: 800, height: 600, file_size: 900 },
      { file_id: 'large', file_unique_id: 'u3', width: 2560, height: 1920, file_size: 9000 },
    ],
  });
  assert.deepEqual(result, {
    buildingKey,
    apartmentKey,
    selected: { fileId: 'medium', width: 800, height: 600, fileSize: 900 },
  });
});

test('validates every Telegram photo size before selecting one', () => {
  assert.equal(selectPlanPhotoSize([
    { file_id: 'small', width: 90, height: 90 },
    { file_id: 'large', width: 2560, height: 1920 },
  ]).fileId, 'small');
  assert.throws(
    () => selectPlanPhotoSize([
      { file_id: 'valid', width: 800, height: 600 },
      { file_id: 'malformed', width: 0, height: 10 },
    ]),
    (error) => error.code === 'INVALID_INPUT' && error.field === 'photo[1].width',
  );
});

test('accepts a direct Telegram file id as the plan source', () => {
  assert.deepEqual(validatePlanInput({ buildingKey, apartmentKey, fileId: ' telegram-file ' }), {
    buildingKey,
    apartmentKey,
    selected: { fileId: 'telegram-file', width: null, height: null, fileSize: null },
  });
});

test('picks the largest photo within the plan width cap and falls back to the smallest', () => {
  assert.equal(selectPhotoSize([
    { file_id: 'w', width: 2560, height: 1920 },
    { file_id: 'x', width: 800, height: 600 },
    { file_id: 'y', width: 1280, height: 960 },
  ]).fileId, 'y');

  assert.equal(selectPhotoSize([
    { file_id: 'big', width: 2560, height: 1920 },
    { file_id: 'mid', width: 1600, height: 1200 },
  ]).fileId, 'mid');

  assert.equal(selectPhotoSize([null, { file_id: 'bad', width: 0, height: 10 }]), null);
  assert.equal(selectPhotoSize([]), null);
});

test('rejects malformed operator plan input with safe field paths', () => {
  const cases = [
    [null, 'input'],
    [{ buildingKey, apartmentKey, photo: [], fileId: 'x', extra: true }, 'extra'],
    [{ buildingKey, apartmentKey }, 'photo'],
    [{ buildingKey, apartmentKey, photo: [], fileId: 'x' }, 'fileId'],
    [{ buildingKey, apartmentKey, photo: [] }, 'photo'],
    [{ buildingKey, apartmentKey, photo: [{ file_id: 'x', width: 0, height: 10 }] }, 'photo[0].width'],
    [{ buildingKey, apartmentKey, photo: [{ width: 10, height: 10 }] }, 'photo[0].file_id'],
    [{ buildingKey, apartmentKey, fileId: 'bad\u0000id' }, 'fileId'],
    [{ buildingKey: 'bad key', apartmentKey, fileId: 'x' }, 'buildingKey'],
  ];

  for (const [input, field] of cases) {
    assert.throws(
      () => validatePlanInput(input),
      (error) => error.code === 'INVALID_INPUT' && error.field === field,
      field,
    );
  }
});

test('coerces plan blobs from supported byte containers only', () => {
  const bytes = new Uint8Array([1, 2, 3]);
  assert.equal(toBytes(bytes), bytes);
  assert.deepEqual([...toBytes(bytes.buffer)], [1, 2, 3]);
  assert.equal(toBytes('not bytes'), null);
  assert.equal(toBytes(null), null);
});

test('allows only an active recipient household member to access the holding apartment plan', () => {
  const member = {
    id: 1,
    telegramUserId: 10,
    status: 'active',
    buildingId: 5,
    householdId: 30,
  };
  const packageRow = {
    id: 7,
    buildingId: 5,
    holdingHouseholdId: 20,
    recipientHouseholdId: 30,
    status: 'waiting',
  };
  const holdingHousehold = { id: 20, buildingId: 5 };

  assert.deepEqual(
    authorizePlanAccess({ member, packageRow, holdingHousehold }),
    { ok: true },
  );
  assert.deepEqual(
    authorizePlanAccess({
      member: { ...member, id: 2, telegramUserId: 11 },
      packageRow,
      holdingHousehold,
    }),
    { ok: true },
  );
  assert.deepEqual(
    authorizePlanAccess({
      member: { ...member, householdId: 20 },
      packageRow,
      holdingHousehold,
    }),
    { ok: false, reason: 'forbidden' },
  );
  assert.deepEqual(
    authorizePlanAccess({
      member: { ...member, householdId: 21 },
      packageRow,
      holdingHousehold,
    }),
    { ok: false, reason: 'forbidden' },
  );
  assert.deepEqual(
    authorizePlanAccess({
      member: { ...member, buildingId: 6 },
      packageRow,
      holdingHousehold,
    }),
    { ok: false, reason: 'forbidden' },
  );
  assert.deepEqual(
    authorizePlanAccess({
      member: { ...member, status: 'revoked' },
      packageRow,
      holdingHousehold,
    }),
    { ok: false, reason: 'not_member' },
  );
  assert.deepEqual(
    authorizePlanAccess({
      member,
      packageRow: { ...packageRow, status: 'cancelled' },
      holdingHousehold,
    }),
    { ok: false, reason: 'forbidden' },
  );
  assert.deepEqual(
    authorizePlanAccess({
      member,
      packageRow,
      holdingHousehold: { id: 20, buildingId: 6 },
    }),
    { ok: false, reason: 'forbidden' },
  );
  assert.deepEqual(
    authorizePlanAccess({
      member,
      packageRow,
      holdingHousehold: { id: 21, buildingId: 5 },
    }),
    { ok: false, reason: 'forbidden' },
  );
  assert.deepEqual(
    authorizePlanAccess({ member, packageRow: null, holdingHousehold }),
    { ok: false, reason: 'not_found' },
  );
});
