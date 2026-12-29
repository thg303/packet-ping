import test from 'node:test';
import assert from 'node:assert/strict';

import {
  authorizeMember,
  authorizePackageAccess,
  canNotifyMember,
  canSelectRecipientAlias,
  isAliasVisible,
} from '../tgcloud/lib/domain/auth.js';
import {
  authorizeHeldPackageManagement,
  authorizePackageCreation,
  classifyPackagePickup,
} from '../tgcloud/lib/domain/packages.js';

const activeMember = {
  id: 1,
  telegramUserId: 10,
  householdId: 20,
  buildingId: 5,
  status: 'active',
  notificationsPausedAt: null,
};

test('only active members in the expected building are authorized', () => {
  assert.deepEqual(authorizeMember({ member: activeMember, buildingId: 5 }), { ok: true });
  assert.deepEqual(authorizeMember({ member: activeMember, buildingId: 6 }), {
    ok: false,
    reason: 'forbidden',
  });
  assert.deepEqual(authorizeMember({ member: { ...activeMember, status: 'revoked' } }), {
    ok: false,
    reason: 'not_member',
  });
  assert.deepEqual(authorizeMember({ member: null }), { ok: false, reason: 'not_member' });
});

test('paused, departed, and cross-household members are not notification targets', () => {
  assert.equal(canNotifyMember({ member: activeMember, householdId: 20 }), true);
  assert.equal(
    canNotifyMember({ member: { ...activeMember, notificationsPausedAt: new Date() }, householdId: 20 }),
    false,
  );
  assert.equal(
    canNotifyMember({ member: { ...activeMember, status: 'revoked' }, householdId: 20 }),
    false,
  );
  assert.equal(
    canNotifyMember({ member: { ...activeMember, status: 'departed' }, householdId: 20 }),
    false,
  );
  assert.equal(canNotifyMember({ member: activeMember, householdId: 21 }), false);
  assert.equal(canNotifyMember({ member: null, householdId: 20 }), false);
});

test('paused and departed member aliases are hidden while other aliases stay visible', () => {
  const activeUnpaused = new Set([1, 2]);
  assert.equal(isAliasVisible({ id: 1, memberId: null }, activeUnpaused), true);
  assert.equal(isAliasVisible({ id: 2, memberId: 1 }, activeUnpaused), true);
  assert.equal(isAliasVisible({ id: 3, memberId: 99 }, activeUnpaused), false);
  assert.equal(isAliasVisible({ id: 4, memberId: 2 }, new Set([1])), false);
  assert.equal(isAliasVisible(null, activeUnpaused), false);
});

test('recipient aliases cannot resolve to paused members or cross-building households', () => {
  const alias = { id: 30, householdId: 20, memberId: 1 };
  const household = { id: 20, buildingId: 5, status: 'active' };
  assert.equal(
    canSelectRecipientAlias({ buildingId: 5, alias, household, member: activeMember }),
    true,
  );
  assert.equal(
    canSelectRecipientAlias({
      buildingId: 5,
      alias,
      household,
      member: { ...activeMember, notificationsPausedAt: new Date() },
    }),
    false,
  );
  assert.equal(
    canSelectRecipientAlias({
      buildingId: 5,
      alias,
      household,
      member: { ...activeMember, status: 'revoked' },
    }),
    false,
  );
  assert.equal(
    canSelectRecipientAlias({
      buildingId: 5,
      alias: { ...alias, memberId: null },
      household: { ...household, status: 'inactive' },
    }),
    false,
  );
  assert.equal(
    canSelectRecipientAlias({
      buildingId: 6,
      alias: { ...alias, memberId: null },
      household,
    }),
    false,
  );
  assert.equal(
    canSelectRecipientAlias({
      buildingId: 5,
      alias: { ...alias, householdId: 21 },
      household,
      member: activeMember,
    }),
    false,
  );
});

test('package access denies departed, cross-household, and holder-side pickup', () => {
  const packageRow = {
    id: 7,
    buildingId: 5,
    holdingHouseholdId: 20,
    recipientHouseholdId: 30,
    status: 'waiting',
  };
  assert.deepEqual(
    authorizePackageAccess({ member: activeMember, packageRow, as: 'holder' }),
    { ok: true },
  );
  assert.deepEqual(
    authorizePackageAccess({
      member: { ...activeMember, householdId: 30 },
      packageRow,
      as: 'recipient',
    }),
    { ok: true },
  );
  assert.deepEqual(
    authorizePackageAccess({ member: activeMember, packageRow, as: 'recipient' }),
    { ok: false, reason: 'forbidden' },
  );
  assert.deepEqual(
    authorizePackageAccess({
      member: { ...activeMember, householdId: 30 },
      packageRow: { ...packageRow, buildingId: 6 },
      as: 'recipient',
    }),
    { ok: false, reason: 'forbidden' },
  );
  assert.deepEqual(
    authorizePackageAccess({
      member: { ...activeMember, householdId: 30, status: 'revoked' },
      packageRow,
      as: 'recipient',
    }),
    { ok: false, reason: 'not_member' },
  );
  assert.deepEqual(
    authorizePackageAccess({ member: activeMember, packageRow: null, as: 'recipient' }),
    { ok: false, reason: 'not_found' },
  );
});

test('package creation rejects self-reports, departed members, and wrong households', () => {
  assert.deepEqual(
    authorizePackageCreation({
      member: activeMember,
      buildingId: 5,
      holdingHouseholdId: 20,
      recipientHouseholdId: 30,
    }),
    { ok: true },
  );
  assert.deepEqual(
    authorizePackageCreation({
      member: activeMember,
      buildingId: 5,
      holdingHouseholdId: 20,
      recipientHouseholdId: 20,
    }),
    { ok: false, reason: 'self' },
  );
  assert.deepEqual(
    authorizePackageCreation({
      member: activeMember,
      buildingId: 5,
      holdingHouseholdId: 21,
      recipientHouseholdId: 30,
    }),
    { ok: false, reason: 'forbidden' },
  );
  assert.deepEqual(
    authorizePackageCreation({
      member: { ...activeMember, status: 'revoked' },
      buildingId: 5,
      holdingHouseholdId: 20,
      recipientHouseholdId: 30,
    }),
    { ok: false, reason: 'not_member' },
  );
});

test('pickup classification allows only the recipient side and is idempotent', () => {
  const packageRow = {
    id: 7,
    buildingId: 5,
    holdingHouseholdId: 20,
    recipientHouseholdId: 30,
    status: 'waiting',
  };
  const recipient = { ...activeMember, householdId: 30 };
  assert.deepEqual(
    classifyPackagePickup({ member: recipient, packageRow }),
    { kind: 'picked_up', changed: true },
  );
  assert.deepEqual(
    classifyPackagePickup({ member: recipient, packageRow: { ...packageRow, status: 'picked_up' } }),
    { kind: 'picked_up', changed: false },
  );
  assert.deepEqual(
    classifyPackagePickup({ member: activeMember, packageRow }),
    { kind: 'forbidden' },
  );
  assert.deepEqual(
    classifyPackagePickup({ member: { ...recipient, status: 'revoked' }, packageRow }),
    { kind: 'not_member' },
  );
  assert.deepEqual(
    classifyPackagePickup({ member: recipient, packageRow: null }),
    { kind: 'not_found' },
  );
  assert.deepEqual(
    classifyPackagePickup({ member: recipient, packageRow: { ...packageRow, status: 'cancelled' } }),
    { kind: 'forbidden' },
  );
});

test('holder package management requires an active holding-household member and waiting package', () => {
  const packageRow = {
    id: 7,
    buildingId: 5,
    holdingHouseholdId: 20,
    recipientHouseholdId: 30,
    status: 'waiting',
  };
  assert.deepEqual(
    authorizeHeldPackageManagement({ member: activeMember, buildingId: 5, packageRow }),
    { ok: true },
  );
  assert.deepEqual(
    authorizeHeldPackageManagement({
      member: { ...activeMember, householdId: 30 },
      buildingId: 5,
      packageRow,
    }),
    { ok: false, reason: 'forbidden' },
  );
  assert.deepEqual(
    authorizeHeldPackageManagement({
      member: { ...activeMember, status: 'revoked' },
      buildingId: 5,
      packageRow,
    }),
    { ok: false, reason: 'not_member' },
  );
  assert.deepEqual(
    authorizeHeldPackageManagement({
      member: activeMember,
      buildingId: 5,
      packageRow: { ...packageRow, status: 'picked_up' },
    }),
    { ok: false, reason: 'not_waiting' },
  );
});
