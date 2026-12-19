import test from 'node:test';
import assert from 'node:assert/strict';

import { classifyRedeemable, isValidInvitationToken } from '../tgcloud/lib/domain/redemption.js';

const now = new Date('2026-01-01T00:00:00Z');
const validToken = 'BwcHBwcHBwcHBwcHBwcHBw';

function invitation(overrides = {}) {
  return {
    id: 1,
    householdId: 7,
    purpose: 'bootstrap',
    expiresAt: new Date('2026-01-15T00:00:00Z'),
    consumedAt: null,
    revokedAt: null,
    ...overrides,
  };
}

test('accepts only 22-character base64url invitation tokens', () => {
  assert.equal(isValidInvitationToken(validToken), true);
  assert.equal(isValidInvitationToken('A'.repeat(22)), true);
  assert.equal(isValidInvitationToken('_-'.repeat(11)), true);
  for (const value of ['', 'short', 'A'.repeat(21), 'A'.repeat(23), 'A'.repeat(21) + '=', 'A'.repeat(21) + '!', null, 42]) {
    assert.equal(isValidInvitationToken(value), false);
  }
});

test('classifies a valid bootstrap invitation for a pending household', () => {
  assert.deepEqual(
    classifyRedeemable({ invitation: invitation(), household: { id: 7, status: 'pending' }, now }),
    { ok: true },
  );
});

test('rejects missing, consumed, revoked, and expired invitations identically', () => {
  const household = { id: 7, status: 'pending' };
  for (const candidate of [
    null,
    invitation({ consumedAt: new Date('2025-12-31T00:00:00Z') }),
    invitation({ revokedAt: new Date('2025-12-31T00:00:00Z') }),
    invitation({ expiresAt: now }),
    invitation({ expiresAt: new Date('2025-12-31T23:59:59Z') }),
    invitation({ expiresAt: null }),
  ]) {
    assert.deepEqual(classifyRedeemable({ invitation: candidate, household, now }), { ok: false });
  }
  assert.deepEqual(classifyRedeemable({ invitation: invitation(), household: null, now }), { ok: false });
});

test('rejects unknown purposes and household states that do not match the purpose', () => {
  assert.deepEqual(
    classifyRedeemable({ invitation: invitation({ purpose: 'other' }), household: { id: 7, status: 'pending' }, now }),
    { ok: false },
  );
  assert.deepEqual(
    classifyRedeemable({ invitation: invitation(), household: { id: 7, status: 'active' }, now }),
    { ok: false },
  );
  assert.deepEqual(
    classifyRedeemable({ invitation: invitation(), household: { id: 7, status: 'inactive' }, now }),
    { ok: false },
  );
  assert.deepEqual(
    classifyRedeemable({
      invitation: invitation({ purpose: 'delegated' }),
      household: { id: 7, status: 'active' },
      now,
    }),
    { ok: true },
  );
  assert.deepEqual(
    classifyRedeemable({
      invitation: invitation({ purpose: 'delegated' }),
      household: { id: 7, status: 'pending' },
      now,
    }),
    { ok: false },
  );
});

test('rejects expired, revoked, consumed, and unknown delegated invitations identically', () => {
  const household = { id: 7, status: 'active' };
  for (const candidate of [
    invitation({ purpose: 'delegated', expiresAt: now }),
    invitation({ purpose: 'delegated', revokedAt: new Date('2025-12-31T00:00:00Z') }),
    invitation({ purpose: 'delegated', consumedAt: new Date('2025-12-31T00:00:00Z') }),
  ]) {
    assert.deepEqual(classifyRedeemable({ invitation: candidate, household, now }), { ok: false });
  }
});
