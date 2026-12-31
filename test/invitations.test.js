import test from 'node:test';
import assert from 'node:assert/strict';

import { OperatorError } from '../tgcloud/lib/domain/operator-error.js';
import {
  DELEGATED_INVITATION_LIFETIME_SECONDS,
  INVITATION_LIFETIME_SECONDS,
  buildDeepLink,
  canIssueDelegatedInvitation,
  classifyApartmentInvitation,
  delegatedInvitationWindow,
  formatBerlinExpiry,
  formatPrintableInvitation,
  invitationWindow,
  validateInvitationInput,
} from '../tgcloud/lib/domain/invitations.js';

const valid = {
  buildingKey: 'pilot-building',
  requestId: 'bootstrap-2026-01',
  apartmentKeys: ['apt-01'],
  organizerContact: 'Organizer, organizer@example.test',
  privacyNoticeUrl: 'https://example.test/privacy',
};

test('normalizes invitation input and defaults replace to false', () => {
  const result = validateInvitationInput(valid);
  assert.equal(result.replace, false);
  assert.equal(result.requestId, 'bootstrap-2026-01');

  assert.throws(() => validateInvitationInput({ ...valid, apartmentKeys: ['same', 'same'] }), /apartmentKeys\[1\]/);
  assert.throws(() => validateInvitationInput({ ...valid, privacyNoticeUrl: 'http://example.test' }), /privacyNoticeUrl/);
  assert.throws(() => validateInvitationInput({ ...valid, replace: 'yes' }), /replace/);
  assert.throws(
    () => validateInvitationInput({ ...valid, organizerContact: 'secret\nline' }),
    (error) => error instanceof OperatorError && !error.message.includes('secret'),
  );
});

test('allows omitted apartmentKeys to target every active apartment in the building', () => {
  const result = validateInvitationInput({
    buildingKey: 'pilot-building',
    requestId: 'bootstrap-2026-01',
  });
  assert.equal(result.apartmentKeys, null);
});

test('omits organizer contact and privacy URL so the task can fall back to stored settings', () => {
  const result = validateInvitationInput({
    buildingKey: 'pilot-building',
    requestId: 'bootstrap-2026-01',
    apartmentKeys: ['apt-01'],
  });
  assert.equal(result.organizerContact, null);
  assert.equal(result.privacyNoticeUrl, null);

  const provided = validateInvitationInput({ ...valid });
  assert.equal(provided.organizerContact, valid.organizerContact);
  assert.equal(provided.privacyNoticeUrl, valid.privacyNoticeUrl);
});

test('enforces invitation key, contact, URL, and batch bounds', () => {
  const apartmentKeys = (count) => Array.from({ length: count }, (_, index) => `apartment-${index}`);
  assert.doesNotThrow(() => validateInvitationInput({
    ...valid,
    requestId: 'r'.repeat(64),
    apartmentKeys: apartmentKeys(200),
    organizerContact: 'c'.repeat(200),
  }));
  assert.throws(() => validateInvitationInput({ ...valid, requestId: 'r'.repeat(65) }), /requestId/);
  assert.throws(() => validateInvitationInput({ ...valid, apartmentKeys: apartmentKeys(201) }), /apartmentKeys/);
  assert.throws(() => validateInvitationInput({ ...valid, organizerContact: 'c'.repeat(201) }), /organizerContact/);
  assert.throws(() => validateInvitationInput({ ...valid, privacyNoticeUrl: 'https://user:pass@example.test/privacy' }), /privacyNoticeUrl/);
  assert.throws(() => validateInvitationInput({ ...valid, privacyNoticeUrl: `https://example.test/${'x'.repeat(500)}` }), /privacyNoticeUrl/);
  assert.throws(() => validateInvitationInput({ ...valid, unexpected: true }), /unexpected/);
});

test('classifies exact retries before checking apartment status', () => {
  assert.deepEqual(
    classifyApartmentInvitation({
      apartment: { status: 'inactive' },
      requestExists: true,
      openInvitationExists: false,
      historyCount: 1,
      replace: false,
    }),
    { kind: 'already_processed' },
  );
});

test('classifies issue, open invitation, replacement, and eligibility errors', () => {
  const apartment = { status: 'active' };
  assert.deepEqual(
    classifyApartmentInvitation({ apartment, requestExists: false, openInvitationExists: false, historyCount: 0, replace: false }),
    { kind: 'issue' },
  );
  assert.deepEqual(
    classifyApartmentInvitation({ apartment, requestExists: false, openInvitationExists: true, historyCount: 1, replace: false }),
    { kind: 'already_issued' },
  );
  assert.deepEqual(
    classifyApartmentInvitation({ apartment, requestExists: false, openInvitationExists: true, historyCount: 1, replace: true }),
    { kind: 'replace' },
  );
  assert.deepEqual(
    classifyApartmentInvitation({ apartment, requestExists: false, openInvitationExists: false, historyCount: 1, replace: true }),
    { kind: 'replace' },
  );
  assert.deepEqual(
    classifyApartmentInvitation({ apartment, requestExists: false, openInvitationExists: false, historyCount: 0, replace: true }),
    { kind: 'error', code: 'INVITATION_NOT_FOUND' },
  );
  assert.deepEqual(
    classifyApartmentInvitation({ apartment: null, requestExists: false, openInvitationExists: false, historyCount: 0, replace: false }),
    { kind: 'error', code: 'APARTMENT_NOT_FOUND' },
  );
  assert.deepEqual(
    classifyApartmentInvitation({ apartment: { status: 'inactive' }, requestExists: false, openInvitationExists: false, historyCount: 2, replace: true }),
    { kind: 'error', code: 'APARTMENT_NOT_ACTIVE' },
  );
});

test('uses one UTC timestamp and exactly fourteen days', () => {
  const now = new Date('2026-01-01T00:00:00.999Z');
  const { createdAt, expiresAt } = invitationWindow(now);
  assert.equal(createdAt.toISOString(), '2026-01-01T00:00:00.000Z');
  assert.equal((expiresAt - createdAt) / 1000, INVITATION_LIFETIME_SECONDS);
  assert.equal(INVITATION_LIFETIME_SECONDS, 1209600);
});

test('uses one UTC timestamp and exactly forty-eight hours for delegated invitations', () => {
  const now = new Date('2026-01-01T12:34:56.789Z');
  const { createdAt, expiresAt } = delegatedInvitationWindow(now);
  assert.equal(createdAt.toISOString(), '2026-01-01T12:34:56.000Z');
  assert.equal((expiresAt - createdAt) / 1000, DELEGATED_INVITATION_LIFETIME_SECONDS);
  assert.equal(DELEGATED_INVITATION_LIFETIME_SECONDS, 172800);
});

test('allows only an active member of an active household to issue delegated invitations', () => {
  const member = { id: 3, householdId: 7, buildingId: 2, status: 'active' };
  const household = { id: 7, buildingId: 2, status: 'active' };
  assert.equal(canIssueDelegatedInvitation({ member, household }), true);
  for (const candidate of [
    { member: null, household },
    { member, household: null },
    { member: { ...member, status: 'revoked' }, household },
    { member, household: { ...household, status: 'pending' } },
    { member, household: { ...household, status: 'inactive' } },
    { member, household: { ...household, id: 8 } },
    { member, household: { ...household, buildingId: 3 } },
  ]) {
    assert.equal(canIssueDelegatedInvitation(candidate), false);
  }
});

test('builds the Telegram deep link and formats every printable field', () => {
  const token = 'BwcHBwcHBwcHBwcHBwcHBw';
  const expiresAt = new Date('2026-01-15T00:00:00Z');
  assert.equal(buildDeepLink('example_bot', token), `https://t.me/example_bot?start=${token}`);
  assert.match(formatBerlinExpiry(expiresAt), /15\.01\.2026/);
  assert.match(formatBerlinExpiry(expiresAt), /01:00/);

  const output = formatPrintableInvitation({
    ...valid,
    apartmentKey: 'apt-01',
    addressLabel: 'Example entrance',
    botUsername: 'example_bot',
    token,
    expiresAt,
  });
  for (const expected of [
    'PAKETPING_INVITATION_V1',
    'END_PAKETPING_INVITATION_V1',
    'pilot-building / apt-01',
    'Example entrance',
    `https://t.me/example_bot?start=${token}`,
    valid.organizerContact,
    valid.privacyNoticeUrl,
    'Die Teilnahme ist freiwillig.',
    'Sprachen: Deutsch, English, Русский, Українська, Türkçe, العربية',
  ]) {
    assert.ok(output.includes(expected), expected);
  }
  assert.equal(output.includes('apt-01-a'), false);
});

test('validates privacy URLs without the global URL implementation', () => {
  const originalUrl = globalThis.URL;
  delete globalThis.URL;
  try {
    assert.equal(globalThis.URL, undefined);

    for (const privacyNoticeUrl of [
      'https://example.test',
      'HTTPS://Example.test:1/privacy?lang=de#notice',
      'https://example.test:65535/privacy',
      'https://[2001:db8::1]:8443/privacy',
      'https://192.0.2.1:8443/privacy',
    ]) {
      const normalized = ` ${privacyNoticeUrl} `;
      assert.equal(
        validateInvitationInput({ ...valid, privacyNoticeUrl: normalized }).privacyNoticeUrl,
        privacyNoticeUrl,
      );
    }

    for (const privacyNoticeUrl of [
      'http://example.test/privacy',
      'ftp://example.test/privacy',
      'https://user:pass@example.test/privacy',
      'https://user@example.test/privacy',
      'https:///privacy',
      'https://:443/privacy',
      'https://-example.test/privacy',
      'https://example..test/privacy',
      'https://exa_mple.test/privacy',
      'https://example.test:0/privacy',
      'https://example.test:65536/privacy',
      'https://example.test:abc/privacy',
      'https://example.test:/privacy',
      'https://example.test:80:90/privacy',
      'https://example.test/privacy notice',
      'https://example.test/privacy\tnotice',
      'https://example.test/privacy\u0085notice',
      'https://example.test\\@evil.test/privacy',
      'https://256.1.1.1/privacy',
      'https://[1:2:3:4:5:6:7:8:9]/privacy',
      'https://[::1]junk/privacy',
    ]) {
      assert.throws(
        () => validateInvitationInput({ ...valid, privacyNoticeUrl }),
        (error) => error instanceof OperatorError
          && error.code === 'INVALID_INPUT'
          && error.field === 'privacyNoticeUrl',
        privacyNoticeUrl,
      );
    }
  } finally {
    globalThis.URL = originalUrl;
  }
});
