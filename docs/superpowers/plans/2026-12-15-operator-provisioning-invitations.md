# Operator Provisioning and Invitations Implementation Plan

> **Historical note (2026-12-19):** Operator provisioning and invitation issuance contracts remain valid, but resident onboarding now follows `UI_SPEC.md` and `docs/adr/0024-ui-spec-alignment.md` (token validation, consent, name, flat confirmation; auto-published household aliases; simple packages; six languages). This plan remains a record of the completed operator implementation.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build idempotent organizer tasks for building, apartment, and household provisioning, plus digest-only bootstrap invitation issuance and explicit replacement for pending households.

**Architecture:** Keep validation, comparisons, invitation decisions, token encoding, expiry arithmetic, and printable formatting in SDK-free modules. Keep SQLite queries in two store adapters and Bot API access in `tasks/operatorInvite.js`. Enforce retries and concurrency with stable keys, per-household request IDs, conditional writes, and unique indexes rather than assumed multi-statement transactions.

**Tech Stack:** Plain JavaScript ES modules, Telegram Serverless SDK, `@tgcloud/cli` 0.3.0, Node.js 24 built-in `node:test`, Web Crypto, SQLite schema DSL and conditional writes.

**Spec:** [Operator provisioning and invitation issuance design](../specs/2026-12-15-operator-provisioning-invitations-design.md)

## Global Constraints

- Use relative imports with explicit `.js` extensions inside `tgcloud/`; use `sdk` imports only in tasks and store adapters.
- Add no runtime npm dependencies, foreign keys, schedules, resident-facing behavior, plan data, delegated invitations, redemption, membership, or recovery behavior.
- Use stable keys matching `[A-Za-z0-9][A-Za-z0-9._-]{0,63}`. Reject conflicting immutable provisioning data rather than updating it.
- Buildings and apartments start as `active`; households start as `pending`. Invitation issuance and replacement are pending-only except that an existing request ID remains a no-op after activation.
- Invitation tokens contain 16 CSPRNG bytes, encoded as 22 base64url characters. Persist only lowercase hexadecimal SHA-256 digests.
- `created_at` and `expires_at` use the same UTC clock reading and differ by exactly 1,209,600 seconds.
- Ordinary retries never replace an invitation. Replacement requires `replace: true` and a new per-household `requestId`.
- Print credentials only to local `tgcloud run` stdout between `PAKETPING_INVITATION_V1` markers. Never pass them to the structured logger, errors, fixtures, or the repository.
- Logs are allowlisted JSON. Never log raw input, labels, request IDs, tokens, contacts, URLs, SQL, raw errors, stacks, or Bot API responses.
- Use synthetic data and an isolated test bot only. Do not use `push --force` or distribute generated invitations.
- Adding required schema columns requires empty affected tables. If they contain rows, stop for an explicit backfill decision.
- Do not mutate git history without explicit user confirmation. Every commit step below requires fresh confirmation immediately before staging.
- If test-bot credentials are unavailable, mark platform checks blocked. If Web Crypto is missing or fails, stop rather than using a weaker generator.

---

### Task 1: Token generation and digest primitives

**Files:**
- Create: `test/tokens.test.js`
- Create: `tgcloud/lib/tokens.js`

**Interfaces:**
- Consumes: Runtime `globalThis.crypto`; tests inject Node's `webcrypto` or a deterministic wrapper.
- Produces: `encodeBase64url(bytes: Uint8Array) -> string`, `sha256Hex(value: string | Uint8Array, cryptoImpl?: Crypto) -> Promise<string>`, and `generateInvitationToken(cryptoImpl?: Crypto) -> Promise<{ token: string, digest: string }>`.

- [x] **Step 1: Write the failing token tests**

Create `test/tokens.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

import { encodeBase64url, generateInvitationToken, sha256Hex } from '../tgcloud/lib/tokens.js';

test('encodes bytes as unpadded base64url', () => {
  assert.equal(encodeBase64url(new Uint8Array()), '');
  assert.equal(encodeBase64url(new Uint8Array([0])), 'AA');
  assert.equal(encodeBase64url(new Uint8Array([255, 255, 255])), '____');
  assert.equal(encodeBase64url(new TextEncoder().encode('hello')), 'aGVsbG8');
  assert.equal(encodeBase64url(new Uint8Array(16)), 'AAAAAAAAAAAAAAAAAAAAAA');
});

test('computes lowercase SHA-256 hex for UTF-8 text', async () => {
  assert.equal(
    await sha256Hex('abc', webcrypto),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

test('generates 16 bytes, a 22-character token, and its digest', async () => {
  const deterministicCrypto = {
    getRandomValues(bytes) {
      assert.equal(bytes.length, 16);
      bytes.fill(7);
      return bytes;
    },
    subtle: webcrypto.subtle,
  };

  const result = await generateInvitationToken(deterministicCrypto);
  assert.deepEqual(result, {
    token: 'BwcHBwcHBwcHBwcHBwcHBw',
    digest: '53479c57115bd14b55343fbce239d9533e132aa8ab47799d6e2077acf76fd41f',
  });
});

test('rejects non-byte input to the encoder', () => {
  assert.throws(() => encodeBase64url('not bytes'), TypeError);
});
```

- [x] **Step 2: Run the tests and verify the missing-module failure**

Run:

```bash
node --test test/tokens.test.js
```

Expected: FAIL because `tgcloud/lib/tokens.js` does not exist.

- [x] **Step 3: Implement the token primitives**

Create `tgcloud/lib/tokens.js`:

```js
const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const textEncoder = new TextEncoder();

export function encodeBase64url(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected Uint8Array');

  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const hasB = index + 1 < bytes.length;
    const hasC = index + 2 < bytes.length;
    const b = hasB ? bytes[index + 1] : 0;
    const c = hasC ? bytes[index + 2] : 0;
    const value = (a << 16) | (b << 8) | c;

    output += BASE64URL[(value >>> 18) & 63];
    output += BASE64URL[(value >>> 12) & 63];
    if (hasB) output += BASE64URL[(value >>> 6) & 63];
    if (hasC) output += BASE64URL[value & 63];
  }
  return output;
}

export async function sha256Hex(value, cryptoImpl = globalThis.crypto) {
  const bytes = typeof value === 'string' ? textEncoder.encode(value) : value;
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected text or Uint8Array');

  const digest = await cryptoImpl.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function generateInvitationToken(cryptoImpl = globalThis.crypto) {
  const bytes = cryptoImpl.getRandomValues(new Uint8Array(16));
  const token = encodeBase64url(bytes);
  if (token.length !== 22) throw new Error('Unexpected invitation token length');

  const digest = await sha256Hex(token, cryptoImpl);
  return { token, digest };
}
```

- [x] **Step 4: Run token and existing tests**

Run:

```bash
npm test
```

Expected: all token, start, i18n, and log tests PASS.

- [x] **Step 5: Commit the token primitives after explicit user confirmation**

```bash
git add test/tokens.test.js tgcloud/lib/tokens.js
git commit -m "add invitation token primitives"
```

---

### Task 2: Shared operator validation and provisioning domain

**Files:**
- Create: `tgcloud/lib/domain/operator-error.js`
- Create: `tgcloud/lib/domain/operator-input.js`
- Create: `tgcloud/lib/domain/provisioning.js`
- Create: `test/provisioning.test.js`

**Interfaces:**
- Consumes: Task 1 has no dependency on this task; later tasks consume these pure exports.
- Produces: `OperatorError`, `invalidInput(field)`, `asOperatorError(error)`, `object(value, allowed, path)`, `key(value, path)`, `text(value, max, path)`, `list(value, min, max, path, optional?)`, `validateProvisioningInput(input)`, `apartmentConflict(input, row, buildingId)`, and `householdConflict(input, row, buildingId, apartmentId)`.

- [x] **Step 1: Write the failing provisioning and error tests**

Create `test/provisioning.test.js`:

```js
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
```

- [x] **Step 2: Run the tests and verify the missing-module failure**

Run:

```bash
node --test test/provisioning.test.js
```

Expected: FAIL because the domain modules do not exist.

- [x] **Step 3: Implement shared operator errors and strict input helpers**

Create `tgcloud/lib/domain/operator-error.js`:

```js
export class OperatorError extends Error {
  constructor(code, message, field = null) {
    super(message);
    this.name = code;
    this.code = code;
    if (field) this.field = field;
  }
}

export function invalidInput(field) {
  return new OperatorError('INVALID_INPUT', `Invalid operator input at ${field}`, field);
}

export function asOperatorError(error) {
  if (error instanceof OperatorError) return error;
  return new OperatorError('OPERATOR_STORE_FAILED', 'Operator task failed');
}
```

Create `tgcloud/lib/domain/operator-input.js`:

```js
import { invalidInput } from './operator-error.js';

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export function object(value, allowed, path) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw invalidInput(path);
  const allowedSet = new Set(allowed);
  for (const field of Object.keys(value)) {
    if (!allowedSet.has(field)) throw invalidInput(path === 'input' ? field : `${path}.${field}`);
  }
  return value;
}

export function key(value, path) {
  if (typeof value !== 'string' || !KEY_PATTERN.test(value)) throw invalidInput(path);
  return value;
}

export function text(value, max, path) {
  if (typeof value !== 'string') throw invalidInput(path);
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > max || CONTROL_CHARACTERS.test(trimmed)) {
    throw invalidInput(path);
  }
  return trimmed;
}

export function list(value, min, max, path, optional = false) {
  if (value === undefined && optional) return [];
  if (!Array.isArray(value) || value.length < min || value.length > max) throw invalidInput(path);
  return value;
}
```

- [x] **Step 4: Implement provisioning validation and comparisons**

Create `tgcloud/lib/domain/provisioning.js`:

```js
import { invalidInput } from './operator-error.js';
import { key, list, object, text } from './operator-input.js';

export function validateProvisioningInput(input) {
  try {
    object(input, ['buildingKey', 'apartments'], 'input');
  } catch {
    throw invalidInput('input');
  }

  const buildingKey = key(input.buildingKey, 'buildingKey');
  const apartmentsInput = list(input.apartments, 1, 200, 'apartments');
  const apartmentKeys = new Set();
  const mailboxKeys = new Set();
  let householdCount = 0;

  const apartments = apartmentsInput.map((apartmentInput, apartmentIndex) => {
    const apartmentPath = `apartments[${apartmentIndex}]`;
    object(apartmentInput, ['key', 'floor', 'addressLabel', 'households'], apartmentPath);
    const apartmentKey = key(apartmentInput.key, `${apartmentPath}.key`);
    if (apartmentKeys.has(apartmentKey)) throw invalidInput(`${apartmentPath}.key`);
    apartmentKeys.add(apartmentKey);

    const householdsInput = list(apartmentInput.households, 0, 500, `${apartmentPath}.households`, true);
    householdCount += householdsInput.length;
    if (householdCount > 500) throw invalidInput(`${apartmentPath}.households`);

    const households = householdsInput.map((householdInput, householdIndex) => {
      const householdPath = `${apartmentPath}.households[${householdIndex}]`;
      object(householdInput, ['mailboxKey'], householdPath);
      const mailboxKey = key(householdInput.mailboxKey, `${householdPath}.mailboxKey`);
      if (mailboxKeys.has(mailboxKey)) throw invalidInput(`${householdPath}.mailboxKey`);
      mailboxKeys.add(mailboxKey);
      return { mailboxKey };
    });

    return {
      key: apartmentKey,
      floor: text(apartmentInput.floor, 32, `${apartmentPath}.floor`),
      addressLabel: text(apartmentInput.addressLabel, 160, `${apartmentPath}.addressLabel`),
      households,
    };
  });

  return { buildingKey, apartments };
}

export function apartmentConflict(input, row, buildingId) {
  if (row.buildingId !== buildingId) return 'building_id';
  if (row.floor !== text(input.floor, 32, 'floor')) return 'floor';
  if (row.addressLabel !== text(input.addressLabel, 160, 'addressLabel')) return 'address_label';
  return null;
}

export function householdConflict(input, row, buildingId, apartmentId) {
  if (row.buildingId !== buildingId) return 'building_id';
  if (row.apartmentId !== apartmentId) return 'apartment_id';
  return null;
}
```

- [x] **Step 5: Run all pure tests**

Run:

```bash
npm test
```

Expected: all tests PASS.

- [x] **Step 6: Commit validation primitives after explicit user confirmation**

```bash
git add tgcloud/lib/domain/operator-error.js tgcloud/lib/domain/operator-input.js tgcloud/lib/domain/provisioning.js test/provisioning.test.js
git commit -m "add operator provisioning validation"
```

---

### Task 3: Invitation validation, decisions, expiry, and printable formatting

**Files:**
- Create: `tgcloud/lib/domain/invitations.js`
- Create: `test/invitations.test.js`

**Interfaces:**
- Consumes: `invalidInput`, `object`, `key`, `text`, and `list` from Task 2.
- Produces: `INVITATION_LIFETIME_SECONDS`, `validateInvitationInput(input)`, `classifyInvitation({ household, requestExists, historyCount, replace })`, `invitationWindow(now)`, `buildDeepLink(botUsername, token)`, `formatBerlinExpiry(date)`, and `formatPrintableInvitation(details)`.

- [x] **Step 1: Write the failing invitation domain tests**

Create `test/invitations.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';

import { OperatorError } from '../tgcloud/lib/domain/operator-error.js';
import {
  INVITATION_LIFETIME_SECONDS,
  buildDeepLink,
  classifyInvitation,
  formatBerlinExpiry,
  formatPrintableInvitation,
  invitationWindow,
  validateInvitationInput,
} from '../tgcloud/lib/domain/invitations.js';

const valid = {
  buildingKey: 'pilot-building',
  requestId: 'bootstrap-2026-01',
  mailboxKeys: ['apt-01-a'],
  organizerContact: 'Organizer, organizer@example.test',
  privacyNoticeUrl: 'https://example.test/privacy',
};

test('normalizes invitation input and defaults replace to false', () => {
  const result = validateInvitationInput(valid);
  assert.equal(result.replace, false);
  assert.equal(result.requestId, 'bootstrap-2026-01');

  assert.throws(() => validateInvitationInput({ ...valid, mailboxKeys: ['same', 'same'] }), /mailboxKeys\[1\]/);
  assert.throws(() => validateInvitationInput({ ...valid, privacyNoticeUrl: 'http://example.test' }), /privacyNoticeUrl/);
  assert.throws(() => validateInvitationInput({ ...valid, replace: 'yes' }), /replace/);
  assert.throws(
    () => validateInvitationInput({ ...valid, organizerContact: 'secret\nline' }),
    (error) => error instanceof OperatorError && !error.message.includes('secret'),
  );
});

test('enforces invitation key, contact, URL, and batch bounds', () => {
  const mailboxKeys = (count) => Array.from({ length: count }, (_, index) => `mailbox-${index}`);
  assert.doesNotThrow(() => validateInvitationInput({
    ...valid,
    requestId: 'r'.repeat(64),
    mailboxKeys: mailboxKeys(200),
    organizerContact: 'c'.repeat(200),
  }));
  assert.throws(() => validateInvitationInput({ ...valid, requestId: 'r'.repeat(65) }), /requestId/);
  assert.throws(() => validateInvitationInput({ ...valid, mailboxKeys: mailboxKeys(201) }), /mailboxKeys/);
  assert.throws(() => validateInvitationInput({ ...valid, organizerContact: 'c'.repeat(201) }), /organizerContact/);
  assert.throws(() => validateInvitationInput({ ...valid, privacyNoticeUrl: 'https://user:pass@example.test/privacy' }), /privacyNoticeUrl/);
  assert.throws(() => validateInvitationInput({ ...valid, privacyNoticeUrl: `https://example.test/${'x'.repeat(500)}` }), /privacyNoticeUrl/);
  assert.throws(() => validateInvitationInput({ ...valid, unexpected: true }), /unexpected/);
});

test('classifies exact retries before checking household status', () => {
  assert.deepEqual(
    classifyInvitation({ household: { status: 'active' }, requestExists: true, historyCount: 1, replace: false }),
    { kind: 'already_processed' },
  );
});

test('classifies issue, prior history, replacement, and eligibility errors', () => {
  const household = { status: 'pending' };
  assert.deepEqual(classifyInvitation({ household, requestExists: false, historyCount: 0, replace: false }), { kind: 'issue' });
  assert.deepEqual(classifyInvitation({ household, requestExists: false, historyCount: 1, replace: false }), { kind: 'already_issued' });
  assert.deepEqual(classifyInvitation({ household, requestExists: false, historyCount: 1, replace: true }), { kind: 'replace' });
  assert.deepEqual(classifyInvitation({ household, requestExists: false, historyCount: 0, replace: true }), { kind: 'error', code: 'INVITATION_NOT_FOUND' });
  assert.deepEqual(classifyInvitation({ household: null, requestExists: false, historyCount: 0, replace: false }), { kind: 'error', code: 'HOUSEHOLD_NOT_FOUND' });
  assert.deepEqual(classifyInvitation({ household: { status: 'inactive' }, requestExists: false, historyCount: 2, replace: true }), { kind: 'error', code: 'HOUSEHOLD_NOT_PENDING' });
});

test('uses one UTC timestamp and exactly fourteen days', () => {
  const now = new Date('2026-01-01T00:00:00.999Z');
  const { createdAt, expiresAt } = invitationWindow(now);
  assert.equal(createdAt.toISOString(), '2026-01-01T00:00:00.000Z');
  assert.equal((expiresAt - createdAt) / 1000, INVITATION_LIFETIME_SECONDS);
  assert.equal(INVITATION_LIFETIME_SECONDS, 1209600);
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
    mailboxKey: 'apt-01-a',
    botUsername: 'example_bot',
    token,
    expiresAt,
  });
  for (const expected of [
    'PAKETPING_INVITATION_V1',
    'END_PAKETPING_INVITATION_V1',
    'pilot-building / apt-01 / apt-01-a',
    'Example entrance',
    `https://t.me/example_bot?start=${token}`,
    valid.organizerContact,
    valid.privacyNoticeUrl,
    'Die Teilnahme ist freiwillig.',
    'Sprachen: Deutsch, English, Русский, Українська, Türkçe, العربية',
  ]) {
    assert.ok(output.includes(expected), expected);
  }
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
```

- [x] **Step 2: Run the tests and verify the missing-module failure**

Run:

```bash
node --test test/invitations.test.js
```

Expected: FAIL because `tgcloud/lib/domain/invitations.js` does not exist.

- [x] **Step 3: Implement the invitation domain module**

Create `tgcloud/lib/domain/invitations.js`:

```js
import { invalidInput } from './operator-error.js';
import { key, list, object, text } from './operator-input.js';

export const INVITATION_LIFETIME_SECONDS = 14 * 24 * 60 * 60;
const USERNAME_PATTERN = /^[A-Za-z0-9_]{5,64}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const INVALID_URL_CHARACTERS = /[\s\u0000-\u001f\u007f-\u009f\\]/;
const HTTPS_URL_PATTERN = /^https:\/\/([^/?#]+)(?:[/?#][\s\S]*)?$/i;
const HOST_LABEL_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const IPV6_GROUP_PATTERN = /^[0-9A-Fa-f]{1,4}$/;

export function validateInvitationInput(input) {
  object(input, ['buildingKey', 'requestId', 'replace', 'mailboxKeys', 'organizerContact', 'privacyNoticeUrl'], 'input');
  if (input.replace !== undefined && typeof input.replace !== 'boolean') throw invalidInput('replace');

  const mailboxInput = list(input.mailboxKeys, 1, 200, 'mailboxKeys');
  const seen = new Set();
  const mailboxKeys = mailboxInput.map((value, index) => {
    const mailboxKey = key(value, `mailboxKeys[${index}]`);
    if (seen.has(mailboxKey)) throw invalidInput(`mailboxKeys[${index}]`);
    seen.add(mailboxKey);
    return mailboxKey;
  });

  const privacyNoticeUrl = text(input.privacyNoticeUrl, 500, 'privacyNoticeUrl');
  if (!isValidHttpsUrl(privacyNoticeUrl)) throw invalidInput('privacyNoticeUrl');

  return {
    buildingKey: key(input.buildingKey, 'buildingKey'),
    requestId: key(input.requestId, 'requestId'),
    replace: input.replace ?? false,
    mailboxKeys,
    organizerContact: text(input.organizerContact, 200, 'organizerContact'),
    privacyNoticeUrl,
  };
}

export function classifyInvitation({ household, requestExists, historyCount, replace }) {
  if (requestExists) return { kind: 'already_processed' };
  if (!household) return { kind: 'error', code: 'HOUSEHOLD_NOT_FOUND' };
  if (household.status !== 'pending') return { kind: 'error', code: 'HOUSEHOLD_NOT_PENDING' };
  if (replace) {
    return historyCount === 0
      ? { kind: 'error', code: 'INVITATION_NOT_FOUND' }
      : { kind: 'replace' };
  }
  return historyCount === 0 ? { kind: 'issue' } : { kind: 'already_issued' };
}

export function invitationWindow(now) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError('Invalid clock reading');
  const createdAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const expiresAt = new Date(createdAt.getTime() + INVITATION_LIFETIME_SECONDS * 1000);
  return { createdAt, expiresAt };
}

export function buildDeepLink(botUsername, token) {
  if (!USERNAME_PATTERN.test(botUsername)) throw new TypeError('Invalid bot username');
  if (!TOKEN_PATTERN.test(token)) throw new TypeError('Invalid invitation token');
  return `https://t.me/${botUsername}?start=${token}`;
}

export function formatBerlinExpiry(date) {
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Berlin',
    timeZoneName: 'short',
  }).format(date);
}

export function formatPrintableInvitation(details) {
  const deepLink = buildDeepLink(details.botUsername, details.token);
  return [
    'PAKETPING_INVITATION_V1',
    `Verteilung: ${details.buildingKey} / ${details.apartmentKey} / ${details.mailboxKey}`,
    `Adresse: ${details.addressLabel}`,
    'PaketPing hilft Nachbar:innen dabei, entgegengenommene Pakete zu finden.',
    'Die Teilnahme ist freiwillig.',
    `Einladung: ${deepLink}`,
    `Gültig bis: ${formatBerlinExpiry(details.expiresAt)}`,
    `Kontakt: ${details.organizerContact}`,
    `Datenschutzhinweise: ${details.privacyNoticeUrl}`,
    'Sprachen: Deutsch, English, Русский, Українська, Türkçe, العربية',
    'END_PAKETPING_INVITATION_V1',
  ].join('\n');
}

function isValidHttpsUrl(value) {
  if (INVALID_URL_CHARACTERS.test(value)) return false;
  const match = HTTPS_URL_PATTERN.exec(value);
  if (!match || match[1].includes('@')) return false;
  return isValidAuthority(match[1]);
}

function isValidAuthority(authority) {
  if (authority.startsWith('[')) {
    const bracketEnd = authority.indexOf(']');
    if (bracketEnd < 0) return false;
    const remainder = authority.slice(bracketEnd + 1);
    if (remainder && (!remainder.startsWith(':') || !isValidPort(remainder.slice(1)))) return false;
    return isValidIpv6(authority.slice(1, bracketEnd));
  }
  const colon = authority.lastIndexOf(':');
  if (colon < 0) return isValidHostname(authority);
  return isValidHostname(authority.slice(0, colon)) && isValidPort(authority.slice(colon + 1));
}

function isValidHostname(host) {
  if (!host || host.length > 253) return false;
  if (/^[0-9.]+$/.test(host)) return isValidIpv4(host);
  return host.split('.').every((label) => HOST_LABEL_PATTERN.test(label));
}

function isValidIpv4(host) {
  return IPV4_PATTERN.test(host) && host.split('.').every((part) => Number(part) <= 255);
}

function isValidPort(port) {
  if (!/^\d+$/.test(port)) return false;
  const number = Number(port);
  return number >= 1 && number <= 65535;
}

function isValidIpv6(host) {
  if (!host || !/^[0-9A-Fa-f:.]+$/.test(host)) return false;
  const compressedAt = host.indexOf('::');
  if (compressedAt !== -1 && host.indexOf('::', compressedAt + 2) !== -1) return false;
  if (compressedAt === -1) return countIpv6Groups(host, true) === 8;
  const left = countIpv6Groups(host.slice(0, compressedAt), false);
  const right = countIpv6Groups(host.slice(compressedAt + 2), true);
  return left >= 0 && right >= 0 && left + right < 8;
}

function countIpv6Groups(part, allowIpv4) {
  if (part === '') return 0;
  const groups = part.split(':');
  let count = 0;
  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index];
    if (group.includes('.')) {
      if (!allowIpv4 || index !== groups.length - 1 || !isValidIpv4(group)) return -1;
      count += 2;
    } else if (IPV6_GROUP_PATTERN.test(group)) {
      count += 1;
    } else {
      return -1;
    }
  }
  return count;
}
```

Formatting consumes the persisted `expiresAt` directly and never recalculates a second expiry.

- [x] **Step 4: Run all pure tests**

Run:

```bash
npm test
```

Expected: all tests PASS.

- [x] **Step 5: Commit invitation domain behavior after explicit user confirmation**

```bash
git add tgcloud/lib/domain/invitations.js test/invitations.test.js
git commit -m "add invitation domain behavior"
```

---

### Task 4: Runtime cryptography and conditional-write spike

**Files:**
- Create temporarily: `tgcloud/tasks/operatorProbe.js`
- Remove before the next task: `tgcloud/tasks/operatorProbe.js`

**Interfaces:**
- Consumes: `generateInvitationToken` and `sha256Hex` from Task 1, plus `sdk/db` raw SQL.
- Produces: A pass/fail platform result only. No probe module, probe table, token, or random bytes remain in the repository.

- [x] **Step 1: Create the temporary platform probe**

Create `tgcloud/tasks/operatorProbe.js`:

```js
import db, { sql } from 'sdk/db';

import { generateInvitationToken, sha256Hex } from '../lib/tokens.js';

export default async function operatorProbe() {
  const checks = {};

  try {
    const generated = await generateInvitationToken();
    checks.crypto = generated.token.length === 22 && generated.digest.length === 64;
    checks.sha256Vector = (await sha256Hex('abc'))
      === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

    await db.run(sql`DROP TABLE IF EXISTS operator_probe`);
    await db.run(sql`CREATE TABLE operator_probe (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      probe_key TEXT NOT NULL UNIQUE,
      revoked_at INTEGER
    )`);

    const first = await db.run(sql`INSERT INTO operator_probe (probe_key)
      VALUES (${'same'}) ON CONFLICT DO NOTHING RETURNING id`);
    const duplicate = await db.run(sql`INSERT INTO operator_probe (probe_key)
      VALUES (${'same'}) ON CONFLICT DO NOTHING RETURNING id`);
    checks.conditionalInsert = first.rows.length === 1 && duplicate.rows.length === 0;

    const revoke = await db.run(sql`UPDATE operator_probe SET revoked_at = 1
      WHERE probe_key = ${'same'} AND revoked_at IS NULL RETURNING id`);
    const revokeAgain = await db.run(sql`UPDATE operator_probe SET revoked_at = 1
      WHERE probe_key = ${'same'} AND revoked_at IS NULL RETURNING id`);
    checks.conditionalUpdate = revoke.rows.length === 1 && revokeAgain.rows.length === 0;

    const concurrent = await Promise.all(Array.from({ length: 8 }, () => db.run(sql`
      INSERT INTO operator_probe (probe_key) VALUES (${'race'})
      ON CONFLICT DO NOTHING RETURNING id
    `)));
    checks.concurrentUniqueness = concurrent.reduce((sum, result) => sum + result.rows.length, 0) === 1;

    console.log(JSON.stringify({ event: 'operator_probe', checks }));
    if (Object.values(checks).some((value) => value !== true)) {
      throw new Error('Operator platform probe failed');
    }
  } finally {
    await db.run(sql`DROP TABLE IF EXISTS operator_probe`);
  }
}
```

The probe deliberately prints only booleans. It never prints `generated.token`, `generated.digest`, or random bytes.

- [x] **Step 2: Run the probe against the isolated test bot**

Run:

```bash
npx tgcloud run tasks/operatorProbe '{}'
```

Expected: one JSON result with `crypto`, `sha256Vector`, `conditionalInsert`, `conditionalUpdate`, and `concurrentUniqueness` all `true`, followed by successful temporary-table cleanup.

If credentials are unavailable, mark this and all store/platform tasks blocked. If any capability check fails, stop and report the failed capability rather than substituting another generator or assuming different SQLite behavior.

- [x] **Step 3: Remove the temporary probe and confirm cleanup**

Run:

```bash
rm tgcloud/tasks/operatorProbe.js
git status --short
```

Expected: no `operatorProbe.js` path appears. Do not commit the temporary probe.

---

### Task 5: Schema constraints and provisioning task

**Files:**
- Modify: `tgcloud/schema.js`
- Modify: `tgcloud/lib/log.js`
- Modify: `test/log.test.js`
- Create: `tgcloud/lib/store/provisioning.js`
- Create: `tgcloud/tasks/operatorProvision.js`
- Create temporarily and remove: `tgcloud/tasks/operatorTableCounts.js`

**Interfaces:**
- Consumes: `validateProvisioningInput`, comparison helpers, `asOperatorError`, and the SDK behavior verified in Task 4.
- Produces: `provision(input) -> Promise<{ created: { buildings: number, apartments: number, households: number }, existing: { buildings: number, apartments: number, households: number } }>` and the default `operatorProvision(input, ctx)` task. The task returns only safe counts; the platform ignores its return value.

- [x] **Step 1: Add the failing logger operation-field test**

In `test/log.test.js`, add `operation: 'create'` to both the input fields and the expected object in the first test's `assert.deepEqual`. Also add `requestId: 'sensitive-request-id'` to the unallowlisted input and assert:

```js
assert.equal(line.includes('sensitive-request-id'), false);
```

Run:

```bash
node --test test/log.test.js
```

Expected: FAIL because `operation` is currently dropped.

- [x] **Step 2: Add the operation field and run logger tests**

Change the allowlist in `tgcloud/lib/log.js`:

```js
const ALLOWED_FIELDS = ['chat_type', 'language', 'outcome', 'error_name', 'operation'];
```

Run:

```bash
npm test
```

Expected: all tests PASS.

- [x] **Step 3: Add stable keys and invitation constraints to the schema**

In `tgcloud/schema.js`, make these exact additions while preserving every existing table and index:

```js
export const buildings = table('buildings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  provisioningKey: text('provisioning_key').notNull(),
  status: text('status').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  provisioningKeyIdx: uniqueIndex('uidx_buildings_provisioning_key').on(t.provisioningKey),
}));

export const apartments = table('apartments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  buildingId: integer('building_id').notNull(),
  provisioningKey: text('provisioning_key').notNull(),
  floor: text('floor').notNull(),
  addressLabel: text('address_label').notNull(),
  planBlob: blob('plan_blob'),
  planFileId: text('plan_file_id'),
  status: text('status').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  buildingStatusIdx: index('idx_apartments_building_status').on(t.buildingId, t.status),
  buildingProvisioningIdx: uniqueIndex('uidx_apartments_building_provisioning')
    .on(t.buildingId, t.provisioningKey),
}));

export const households = table('households', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  buildingId: integer('building_id').notNull(),
  apartmentId: integer('apartment_id').notNull(),
  mailboxKey: text('mailbox_key').notNull(),
  status: text('status').notNull(),
  disambiguator: text('disambiguator'),
  createdAt: createdAt(),
}, (t) => ({
  buildingStatusIdx: index('idx_households_building_status').on(t.buildingId, t.status),
  apartmentIdx: index('idx_households_apartment').on(t.apartmentId),
  buildingMailboxIdx: uniqueIndex('uidx_households_building_mailbox').on(t.buildingId, t.mailboxKey),
}));
```

Add `requestId` and the two indexes to `invitations`:

```js
export const invitations = table('invitations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  householdId: integer('household_id').notNull(),
  requestId: text('request_id').notNull(),
  tokenDigest: text('token_digest').notNull(),
  purpose: text('purpose').notNull(),
  issuerMemberId: integer('issuer_member_id'),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  consumedAt: integer('consumed_at', { mode: 'timestamp' }),
  revokedAt: integer('revoked_at', { mode: 'timestamp' }),
  createdAt: createdAt(),
}, (t) => ({
  tokenDigestIdx: uniqueIndex('uidx_invitations_token_digest').on(t.tokenDigest),
  householdConsumedIdx: index('idx_invitations_household_consumed').on(t.householdId, t.consumedAt),
  householdRequestIdx: uniqueIndex('uidx_invitations_household_request').on(t.householdId, t.requestId),
  openBootstrapIdx: uniqueIndex('uidx_invitations_open_bootstrap').on(t.householdId)
    .where(sql`${t.purpose} = 'bootstrap' AND ${t.consumedAt} IS NULL AND ${t.revokedAt} IS NULL`),
}));
```

Do not add defaults to the new required columns and do not change existing rows automatically.

- [x] **Step 4: Implement the provisioning store adapter**

Create `tgcloud/lib/store/provisioning.js`:

```js
import db, { and, eq } from 'sdk/db';

import { apartments, buildings, households } from '../../schema.js';
import { asOperatorError, OperatorError } from '../domain/operator-error.js';
import { apartmentConflict, householdConflict } from '../domain/provisioning.js';

function conflict(path, field) {
  const location = `${path}.${field}`;
  throw new OperatorError('PROVISIONING_CONFLICT', `Provisioning conflict at ${location}`, location);
}

async function buildingByKey(provisioningKey) {
  return db.select().from(buildings).where(eq(buildings.provisioningKey, provisioningKey)).get();
}

async function apartmentByKey(buildingId, provisioningKey) {
  return db.select().from(apartments).where(and(
    eq(apartments.buildingId, buildingId),
    eq(apartments.provisioningKey, provisioningKey),
  )).get();
}

async function householdByKey(buildingId, mailboxKey) {
  return db.select().from(households).where(and(
    eq(households.buildingId, buildingId),
    eq(households.mailboxKey, mailboxKey),
  )).get();
}

async function preflight(input) {
  const building = await buildingByKey(input.buildingKey);
  if (!building) return;

  for (let apartmentIndex = 0; apartmentIndex < input.apartments.length; apartmentIndex += 1) {
    const apartmentInput = input.apartments[apartmentIndex];
    const apartment = await apartmentByKey(building.id, apartmentInput.key);
    if (apartment) {
      const field = apartmentConflict(apartmentInput, apartment, building.id);
      if (field) conflict(`apartments[${apartmentIndex}]`, field);
    }

    for (let householdIndex = 0; householdIndex < apartmentInput.households.length; householdIndex += 1) {
      const householdInput = apartmentInput.households[householdIndex];
      const household = await householdByKey(building.id, householdInput.mailboxKey);
      if (!household) continue;
      if (household.buildingId !== building.id) {
        conflict(`apartments[${apartmentIndex}].households[${householdIndex}]`, 'building_id');
      }
      if (apartment && household.apartmentId !== apartment.id) {
        conflict(`apartments[${apartmentIndex}].households[${householdIndex}]`, 'apartment_id');
      }
      const parent = apartment ?? await db.select().from(apartments)
        .where(eq(apartments.id, household.apartmentId)).get();
      if (!parent || parent.provisioningKey !== apartmentInput.key) {
        conflict(`apartments[${apartmentIndex}].households[${householdIndex}]`, 'apartment_id');
      }
    }
  }
}

export async function provision(input) {
  try {
    await preflight(input);
    const totals = {
      created: { buildings: 0, apartments: 0, households: 0 },
      existing: { buildings: 0, apartments: 0, households: 0 },
    };

    const buildingInsert = await db.insert(buildings).values({
      provisioningKey: input.buildingKey,
      status: 'active',
    }).onConflictDoNothing({ target: buildings.provisioningKey }).run();
    totals[buildingInsert.rowsAffected === 1 ? 'created' : 'existing'].buildings += 1;
    const building = await buildingByKey(input.buildingKey);
    if (!building) throw new Error('Building insert did not produce a readable row');

    for (let apartmentIndex = 0; apartmentIndex < input.apartments.length; apartmentIndex += 1) {
      const apartmentInput = input.apartments[apartmentIndex];
      const apartmentInsert = await db.insert(apartments).values({
        buildingId: building.id,
        provisioningKey: apartmentInput.key,
        floor: apartmentInput.floor,
        addressLabel: apartmentInput.addressLabel,
        status: 'active',
      }).onConflictDoNothing({ target: [apartments.buildingId, apartments.provisioningKey] }).run();
      totals[apartmentInsert.rowsAffected === 1 ? 'created' : 'existing'].apartments += 1;
      const apartment = await apartmentByKey(building.id, apartmentInput.key);
      if (!apartment) throw new Error('Apartment insert did not produce a readable row');
      const apartmentField = apartmentConflict(apartmentInput, apartment, building.id);
      if (apartmentField) conflict(`apartments[${apartmentIndex}]`, apartmentField);

      for (let householdIndex = 0; householdIndex < apartmentInput.households.length; householdIndex += 1) {
        const householdInput = apartmentInput.households[householdIndex];
        const householdInsert = await db.insert(households).values({
          buildingId: building.id,
          apartmentId: apartment.id,
          mailboxKey: householdInput.mailboxKey,
          status: 'pending',
        }).onConflictDoNothing({ target: [households.buildingId, households.mailboxKey] }).run();
        totals[householdInsert.rowsAffected === 1 ? 'created' : 'existing'].households += 1;
        const household = await householdByKey(building.id, householdInput.mailboxKey);
        if (!household) throw new Error('Household insert did not produce a readable row');
        const householdField = householdConflict(householdInput, household, building.id, apartment.id);
        if (householdField) {
          conflict(`apartments[${apartmentIndex}].households[${householdIndex}]`, householdField);
        }
      }
    }

    return totals;
  } catch (error) {
    throw asOperatorError(error);
  }
}
```

- [x] **Step 5: Implement the thin provisioning task**

Create `tgcloud/tasks/operatorProvision.js`:

```js
import { asOperatorError } from '../lib/domain/operator-error.js';
import { validateProvisioningInput } from '../lib/domain/provisioning.js';
import { writeLog } from '../lib/log.js';
import { provision } from '../lib/store/provisioning.js';

export default async function operatorProvision(rawInput) {
  try {
    const input = validateProvisioningInput(rawInput);
    const result = await provision(input);
    const created = result.created.buildings + result.created.apartments + result.created.households;
    writeLog('operator.provision', {
      operation: 'create',
      outcome: created === 0 ? 'unchanged' : 'completed',
    });
    return result;
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog('operator.provision', {
      operation: 'create',
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}
```

- [x] **Step 6: Run pure tests and deploy the schema without migrating**

Run:

```bash
npm test
npx tgcloud push
npx tgcloud migrate --dry-run
```

Expected: pure tests PASS; `push` deploys modules without applying schema changes; the dry run lists the new columns and indexes only. Do not use `push --force`.

- [x] **Step 7: Verify empty tables and apply the safe migration**

Create temporary `tgcloud/tasks/operatorTableCounts.js`:

```js
import db from 'sdk/db';

import { apartments, buildings, households, invitations } from '../schema.js';

export default async function operatorTableCounts() {
  console.log(JSON.stringify({
    buildings: await db.$count(buildings),
    apartments: await db.$count(apartments),
    households: await db.$count(households),
    invitations: await db.$count(invitations),
  }));
}
```

Run:

```bash
npx tgcloud run tasks/operatorTableCounts '{}'
```

Expected: all four counts are `0`. If any is nonzero, stop for an explicit backfill decision. Otherwise run:

```bash
npx tgcloud migrate --safe
npx tgcloud migrate --dry-run
```

Expected: the additive migration succeeds and the second dry run reports no pending changes.

- [x] **Step 8: Exercise provisioning and idempotent retries**

Run the following synthetic task twice:

```bash
npx tgcloud run tasks/operatorProvision '{"buildingKey":"pilot-building","apartments":[{"key":"apt-01","floor":"1","addressLabel":"Example entrance","households":[{"mailboxKey":"apt-01-a"},{"mailboxKey":"apt-01-b"}]}]}'
npx tgcloud run tasks/operatorTableCounts '{}'
```

Expected: the first run completes, the second is `unchanged`, and counts remain `{ "buildings": 1, "apartments": 1, "households": 2, "invitations": 0 }`.

Extend provisioning with a second apartment and household, then rerun the original command again:

```bash
npx tgcloud run tasks/operatorProvision '{"buildingKey":"pilot-building","apartments":[{"key":"apt-02","floor":"2","addressLabel":"Second example","households":[{"mailboxKey":"apt-02-a"}]}]}'
npx tgcloud run tasks/operatorProvision '{"buildingKey":"pilot-building","apartments":[{"key":"apt-01","floor":"1","addressLabel":"Example entrance","households":[{"mailboxKey":"apt-01-a"},{"mailboxKey":"apt-01-b"}]}]}'
npx tgcloud run tasks/operatorTableCounts '{}'
```

Expected: counts become one building, two apartments, and three households, then remain unchanged. The original apartment has no households in the second input, but existing households are not deleted or changed.

Verify conflict rejection and non-secret errors:

```bash
npx tgcloud run tasks/operatorProvision '{"buildingKey":"pilot-building","apartments":[{"key":"apt-01","floor":"CHANGED","addressLabel":"Example entrance"}]}'
```

Expected: `PROVISIONING_CONFLICT` at `apartments[0].floor`, with no `CHANGED` value in structured logs and no new records.

- [x] **Step 9: Remove the inspector and commit provisioning after explicit user confirmation**

Run:

```bash
rm tgcloud/tasks/operatorTableCounts.js
git status --short
```

Confirm no temporary inspector or generated invitation file remains, then:

```bash
git add tgcloud/schema.js tgcloud/lib/log.js test/log.test.js tgcloud/lib/store/provisioning.js tgcloud/tasks/operatorProvision.js
git commit -m "add idempotent operator provisioning"
```

---

### Task 6: Invitation store, issue/replace task, and operational checks

**Files:**
- Create: `tgcloud/lib/store/invitations.js`
- Create: `tgcloud/tasks/operatorInvite.js`
- Create temporarily and remove: `tgcloud/tasks/operatorInvitationInspect.js`

**Interfaces:**
- Consumes: Task 3 invitation domain functions, Task 4 write semantics, Task 5 schema and log field.
- Produces: `prepareInvitations(input) -> Promise<PreparedItem[]>`, `processInvitation(item, options) -> Promise<{ kind: string, token?: string, invitation?: object }>`, and the default `operatorInvite(input, ctx)` task. `PreparedItem` contains `action`, `buildingKey`, `buildingId`, `apartmentKey`, `apartmentId`, `addressLabel`, `mailboxKey`, and `householdId`. Options contain `requestId`, `replace`, optional `now()`, and optional `cryptoImpl`. Only `processInvitation` returns a raw token, and only to the task.

- [x] **Step 1: Implement invitation persistence and rechecks**

Create `tgcloud/lib/store/invitations.js`:

```js
import db, { and, eq, isNull } from 'sdk/db';

import { apartments, buildings, households, invitations } from '../../schema.js';
import {
  classifyInvitation,
  invitationWindow,
} from '../domain/invitations.js';
import { asOperatorError, OperatorError } from '../domain/operator-error.js';
import { generateInvitationToken } from '../tokens.js';

function actionError(action) {
  if (action.kind !== 'error') return action;
  throw new OperatorError(action.code, action.code.replaceAll('_', ' ').toLowerCase());
}

async function requestRow(householdId, requestId) {
  return db.select().from(invitations).where(and(
    eq(invitations.householdId, householdId),
    eq(invitations.requestId, requestId),
  )).get();
}

async function historyCount(householdId) {
  return db.$count(invitations, and(
    eq(invitations.householdId, householdId),
    eq(invitations.purpose, 'bootstrap'),
  ));
}

async function contextByMailbox(buildingKey, mailboxKey) {
  const building = await db.select().from(buildings)
    .where(eq(buildings.provisioningKey, buildingKey)).get();
  if (!building) return { household: null };

  const household = await db.select().from(households).where(and(
    eq(households.buildingId, building.id),
    eq(households.mailboxKey, mailboxKey),
  )).get();
  if (!household) return { household: null };

  const apartment = await db.select().from(apartments)
    .where(eq(apartments.id, household.apartmentId)).get();
  if (!apartment) return { household: null };

  return {
    building,
    apartment,
    household,
    buildingKey,
    mailboxKey,
  };
}

async function contextByIds(item) {
  const building = await db.select().from(buildings).where(eq(buildings.id, item.buildingId)).get();
  const apartment = await db.select().from(apartments).where(eq(apartments.id, item.apartmentId)).get();
  const household = await db.select().from(households).where(and(
    eq(households.id, item.householdId),
    eq(households.buildingId, item.buildingId),
    eq(households.apartmentId, item.apartmentId),
  )).get();
  if (!building || !apartment || !household) return { household: null };
  return {
    building,
    apartment,
    household,
    buildingKey: building.provisioningKey,
    mailboxKey: household.mailboxKey,
  };
}

async function classifiedContext(context, requestId, replace) {
  const existingRequest = context.household
    ? await requestRow(context.household.id, requestId)
    : null;
  const count = context.household ? await historyCount(context.household.id) : 0;
  const action = classifyInvitation({
    household: context.household,
    requestExists: Boolean(existingRequest),
    historyCount: count,
    replace,
  });
  return { context, existingRequest, count, action: actionError(action) };
}

export async function prepareInvitations(input) {
  try {
    const prepared = [];
    for (const mailboxKey of input.mailboxKeys) {
      const context = await contextByMailbox(input.buildingKey, mailboxKey);
      const state = await classifiedContext(context, input.requestId, input.replace);
      prepared.push({
        action: state.action.kind,
        buildingKey: input.buildingKey,
        buildingId: context.building?.id,
        apartmentKey: context.apartment?.provisioningKey,
        apartmentId: context.apartment?.id,
        addressLabel: context.apartment?.addressLabel,
        mailboxKey,
        householdId: context.household?.id,
      });
    }
    return prepared;
  } catch (error) {
    throw asOperatorError(error);
  }
}

async function insertCredential(item, options, now) {
  const { createdAt, expiresAt } = invitationWindow(now);
  const generated = await generateInvitationToken(options.cryptoImpl ?? globalThis.crypto);
  const rows = await db.insert(invitations).values({
    householdId: item.householdId,
    requestId: options.requestId,
    tokenDigest: generated.digest,
    purpose: 'bootstrap',
    issuerMemberId: null,
    createdAt,
    expiresAt,
  }).onConflictDoNothing().returning().run();

  if (rows.length === 0) {
    const existing = await requestRow(item.householdId, options.requestId);
    if (existing) return { kind: 'already_processed' };
    throw new OperatorError('INVITATION_RACE', 'Invitation state changed concurrently');
  }

  const persisted = await db.select().from(invitations)
    .where(eq(invitations.id, rows[0].id)).get();
  if (!persisted || persisted.consumedAt !== null || persisted.revokedAt !== null) {
    throw new OperatorError('INVITATION_RACE', 'Invitation was replaced before printing');
  }
  return { kind: options.replace ? 'replaced' : 'issued', token: generated.token, invitation: persisted };
}

export async function processInvitation(item, options) {
  try {
    const context = await contextByIds(item);
    const state = await classifiedContext(context, options.requestId, options.replace);
    const action = state.action.kind;
    if (action === 'already_processed' || action === 'already_issued') return { kind: action };

    const now = options.now ? options.now() : new Date();
    if (action === 'replace') {
      const current = await db.select().from(invitations).where(and(
        eq(invitations.householdId, item.householdId),
        eq(invitations.purpose, 'bootstrap'),
        isNull(invitations.consumedAt),
        isNull(invitations.revokedAt),
      )).get();

      if (current) {
        const revoked = await db.update(invitations).set({ revokedAt: now }).where(and(
          eq(invitations.id, current.id),
          isNull(invitations.consumedAt),
          isNull(invitations.revokedAt),
        )).returning().run();
        if (revoked.length === 0) {
          const existing = await requestRow(item.householdId, options.requestId);
          if (existing) return { kind: 'already_processed' };
          throw new OperatorError('INVITATION_RACE', 'Invitation revocation changed concurrently');
        }
      } else if (state.count === 0) {
        throw new OperatorError('INVITATION_NOT_FOUND', 'No bootstrap invitation to replace');
      }
    }

    return await insertCredential(item, options, now);
  } catch (error) {
    throw asOperatorError(error);
  }
}
```

`prepareInvitations` completes all reads and classifications before the task obtains a username or performs a write. `processInvitation` repeats classification so an existing request ID remains a no-op after activation, while every new request ID rechecks pending status.

- [x] **Step 2: Implement the thin Bot API and printable-output task**

Create `tgcloud/tasks/operatorInvite.js`:

```js
import { api } from 'sdk';

import { formatPrintableInvitation, validateInvitationInput } from '../lib/domain/invitations.js';
import { asOperatorError, OperatorError } from '../lib/domain/operator-error.js';
import { writeLog } from '../lib/log.js';
import { prepareInvitations, processInvitation } from '../lib/store/invitations.js';

async function botUsername() {
  try {
    const me = await api.getMe();
    if (typeof me?.username !== 'string' || !/^[A-Za-z0-9_]{5,64}$/.test(me.username)) {
      throw new Error('Missing bot username');
    }
    return me.username;
  } catch {
    throw new OperatorError('BOT_USERNAME_UNAVAILABLE', 'Bot username is unavailable');
  }
}

export default async function operatorInvite(rawInput) {
  let operation = 'issue';
  try {
    const input = validateInvitationInput(rawInput);
    operation = input.replace ? 'replace' : 'issue';
    const prepared = await prepareInvitations(input);
    const needsCredentials = prepared.some((item) => item.action === 'issue' || item.action === 'replace');
    const username = needsCredentials ? await botUsername() : null;
    const outcomes = [];

    for (const item of prepared) {
      const result = await processInvitation(item, {
        requestId: input.requestId,
        replace: input.replace,
      });
      if (result.token) {
        const printable = formatPrintableInvitation({
          ...item,
          buildingKey: input.buildingKey,
          organizerContact: input.organizerContact,
          privacyNoticeUrl: input.privacyNoticeUrl,
          botUsername: username,
          token: result.token,
          expiresAt: result.invitation.expiresAt,
        });
        console.log(printable);
      }
      outcomes.push(result.kind);
      writeLog('operator.invite', { operation, outcome: result.kind });
    }

    return { outcomes };
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog('operator.invite', {
      operation,
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}
```

The static imports match the rest of the repository. Bot API access stays in this task; the store receives only persistence inputs.

- [x] **Step 3: Run pure tests and deploy the completed task modules**

Run:

```bash
npm test
npx tgcloud push
```

Expected: all pure tests PASS and both operator tasks deploy without applying additional schema changes.

- [x] **Step 4: Create a safe invitation inspector**

Create temporary `tgcloud/tasks/operatorInvitationInspect.js`:

```js
import db, { and, eq, isNull } from 'sdk/db';

import { buildings, households, invitations } from '../schema.js';

export default async function operatorInvitationInspect(input) {
  let household;
  if (input.activateMailbox || input.revokeOpenMailbox) {
    const building = await db.select().from(buildings)
      .where(eq(buildings.provisioningKey, input.buildingKey)).get();
    household = await db.select().from(households).where(and(
      eq(households.buildingId, building.id),
      eq(households.mailboxKey, input.activateMailbox ?? input.revokeOpenMailbox),
    )).get();
    if (input.activateMailbox) {
      await db.update(households).set({ status: 'active' }).where(eq(households.id, household.id)).run();
    } else {
      await db.update(invitations).set({ revokedAt: new Date() }).where(and(
        eq(invitations.householdId, household.id),
        isNull(invitations.consumedAt),
        isNull(invitations.revokedAt),
      )).run();
    }
  }

  const rows = await db.select().from(invitations).all();
  console.log(JSON.stringify({
    invitations: rows.length,
    openBootstrap: rows.filter((row) => row.purpose === 'bootstrap' && !row.consumedAt && !row.revokedAt).length,
    digestLengths: [...new Set(rows.map((row) => row.tokenDigest.length))],
    expirySeconds: [...new Set(rows.map((row) => (row.expiresAt - row.createdAt) / 1000))],
  }));
}
```

The inspector prints counts, digest lengths, and expiry differences only. It never prints request IDs, labels, digests, tokens, or household data.

- [x] **Step 5: Exercise initial issue, exact retry, and explicit replacement**

Use a fresh synthetic household with no invitation history, then run:

```bash
npx tgcloud run tasks/operatorInvite '{"buildingKey":"pilot-building","requestId":"issue-001","mailboxKeys":["apt-01-a"],"organizerContact":"Organizer, organizer@example.test","privacyNoticeUrl":"https://example.test/privacy"}'
npx tgcloud run tasks/operatorInvitationInspect '{}'
```

Expected: one complete marked printable block; one invitation row; one open bootstrap row; digest length 64; expiry difference 1209600. No raw token or deep link appears outside the marked block.

Run the identical command and inspector again:

```bash
npx tgcloud run tasks/operatorInvite '{"buildingKey":"pilot-building","requestId":"issue-001","mailboxKeys":["apt-01-a"],"organizerContact":"Organizer, organizer@example.test","privacyNoticeUrl":"https://example.test/privacy"}'
npx tgcloud run tasks/operatorInvitationInspect '{}'
```

Expected: `already_processed`, no printable block, and unchanged row counts.

Replace it twice with the same new request ID:

```bash
npx tgcloud run tasks/operatorInvite '{"buildingKey":"pilot-building","requestId":"replace-002","replace":true,"mailboxKeys":["apt-01-a"],"organizerContact":"Organizer, organizer@example.test","privacyNoticeUrl":"https://example.test/privacy"}'
npx tgcloud run tasks/operatorInvite '{"buildingKey":"pilot-building","requestId":"replace-002","replace":true,"mailboxKeys":["apt-01-a"],"organizerContact":"Organizer, organizer@example.test","privacyNoticeUrl":"https://example.test/privacy"}'
npx tgcloud run tasks/operatorInvitationInspect '{}'
```

Expected: only the first replacement prints; the second is `already_processed`; two invitation rows exist, one is open, and the original is revoked.

Verify that a new ordinary request cannot create another credential:

```bash
npx tgcloud run tasks/operatorInvite '{"buildingKey":"pilot-building","requestId":"ordinary-003","mailboxKeys":["apt-01-a"],"organizerContact":"Organizer, organizer@example.test","privacyNoticeUrl":"https://example.test/privacy"}'
```

Expected: `already_issued`, no printable block, and no new invitation.

Run the automated output-boundary assertion against the still-unused synthetic `apt-01-b` household:

```bash
node --input-type=module <<'NODE'
import { spawnSync } from 'node:child_process';

const input = JSON.stringify({
  buildingKey: 'pilot-building',
  requestId: 'redaction-check',
  mailboxKeys: ['apt-01-b'],
  organizerContact: 'Organizer, organizer@example.test',
  privacyNoticeUrl: 'https://example.test/privacy',
});
const run = () => spawnSync('npx', ['tgcloud', 'run', 'tasks/operatorInvite', input], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
});

const first = run();
if (first.status !== 0) throw new Error('Synthetic redaction-check issuance failed');
const output = `${first.stdout}\n${first.stderr}`;
const match = output.match(/https:\/\/t\.me\/[A-Za-z0-9_]+\?start=([A-Za-z0-9_-]{22})/);
if (!match) throw new Error('Missing synthetic printable deep link');
const token = match[1];
const outside = output.replace(/PAKETPING_INVITATION_V1[\s\S]*?END_PAKETPING_INVITATION_V1/, '');
if (outside.includes(token)) throw new Error('Token leaked outside the printable block');

const retry = run();
if (retry.status !== 0) throw new Error('Synthetic redaction-check retry failed');
const retryOutput = `${retry.stdout}\n${retry.stderr}`;
if (retryOutput.includes('PAKETPING_INVITATION_V1') || retryOutput.includes(token)) {
  throw new Error('Credential printed on exact retry');
}
console.log(JSON.stringify({ redaction: 'pass' }));
NODE
```

- [x] **Step 6: Exercise revoked-gap recovery and exact retry after activation**


Simulate a crash that revoked an old invitation before its replacement was inserted:

```bash
npx tgcloud run tasks/operatorInvitationInspect '{"buildingKey":"pilot-building","revokeOpenMailbox":"apt-01-a"}'
npx tgcloud run tasks/operatorInvite '{"buildingKey":"pilot-building","requestId":"replace-004","replace":true,"mailboxKeys":["apt-01-a"],"organizerContact":"Organizer, organizer@example.test","privacyNoticeUrl":"https://example.test/privacy"}'
```

Expected: the replacement succeeds because prior history exists but no current open invitation remains.

Simulate activation, then repeat the same request and attempt a new request:

```bash
npx tgcloud run tasks/operatorInvitationInspect '{"buildingKey":"pilot-building","activateMailbox":"apt-01-a"}'
npx tgcloud run tasks/operatorInvite '{"buildingKey":"pilot-building","requestId":"replace-004","replace":true,"mailboxKeys":["apt-01-a"],"organizerContact":"Organizer, organizer@example.test","privacyNoticeUrl":"https://example.test/privacy"}'
npx tgcloud run tasks/operatorInvite '{"buildingKey":"pilot-building","requestId":"blocked-005","replace":true,"mailboxKeys":["apt-01-a"],"organizerContact":"Organizer, organizer@example.test","privacyNoticeUrl":"https://example.test/privacy"}'
```

Expected: the exact retry is `already_processed`; the new request fails with `HOUSEHOLD_NOT_PENDING`; neither prints a credential.

- [x] **Step 7: Remove the inspector and run final task-level checks**

Run:

```bash
rm tgcloud/tasks/operatorInvitationInspect.js
npm test
git diff --check
git status --short
```

Expected: all tests PASS, no whitespace errors, and no temporary inspector or secret output file remains.

- [x] **Step 8: Commit invitation issuance after explicit user confirmation**

```bash
git add tgcloud/lib/store/invitations.js tgcloud/tasks/operatorInvite.js
git commit -m "add idempotent invitation issuance"
```

---

### Task 7: Concurrency verification, architecture alignment, and final review

**Files:**
- Create temporarily and remove: `tgcloud/tasks/operatorConcurrencyProbe.js`
- Modify: `docs/architecture.md`
- Modify only to fix verified in-scope findings: files from Tasks 1 through 6

**Interfaces:**
- Consumes: All prior task interfaces and the isolated test database.
- Produces: Verified concurrent uniqueness, updated architecture documentation, and a final spec/standards review.

- [x] **Step 1: Create the temporary concurrency probe**

Create `tgcloud/tasks/operatorConcurrencyProbe.js`:

```js
import db, { and, eq, isNull } from 'sdk/db';

import { invitations } from '../schema.js';
import { prepareInvitations, processInvitation } from '../lib/store/invitations.js';

async function openCount(householdId) {
  return db.$count(invitations, and(
    eq(invitations.householdId, householdId),
    eq(invitations.purpose, 'bootstrap'),
    isNull(invitations.consumedAt),
    isNull(invitations.revokedAt),
  ));
}

function insertedCount(settled) {
  return settled.filter((result) => result.status === 'fulfilled' && result.value.token).length;
}

function safeFailures(settled) {
  return settled
    .filter((result) => result.status === 'rejected')
    .every((result) => !String(result.reason).includes('https://t.me/'));
}

export default async function operatorConcurrencyProbe(input) {
  const prepared = await prepareInvitations(input);
  if (prepared.length !== 1 || prepared[0].action !== 'issue') {
    throw new Error('Concurrency probe requires one fresh pending household');
  }

  const options = { requestId: input.requestId, replace: false };
  const initial = await Promise.allSettled([
    processInvitation(prepared[0], options),
    processInvitation(prepared[0], options),
  ]);
  const inserted = insertedCount(initial);
  const open = await openCount(prepared[0].householdId);

  const replacementInputA = { ...input, requestId: `${input.requestId}-a`, replace: true };
  const replacementInputB = { ...input, requestId: `${input.requestId}-b`, replace: true };
  const replacementA = await prepareInvitations(replacementInputA);
  const replacementB = await prepareInvitations(replacementInputB);
  const replacements = await Promise.allSettled([
    processInvitation(replacementA[0], { requestId: replacementInputA.requestId, replace: true }),
    processInvitation(replacementB[0], { requestId: replacementInputB.requestId, replace: true }),
  ]);
  const replacementInserted = insertedCount(replacements);
  const openAfterReplacements = await openCount(prepared[0].householdId);
  const allSettled = [...initial, ...replacements];

  console.log(JSON.stringify({
    event: 'operator_concurrency_probe',
    inserted,
    open,
    replacementInserted,
    openAfterReplacements,
    safeFailures: safeFailures(allSettled),
  }));

  if (inserted !== 1 || open !== 1 || replacementInserted < 1 || openAfterReplacements !== 1) {
    throw new Error('Concurrent invitation invariant failed');
  }
}
```

The probe never prints fulfilled tokens. It requires a fresh pending household, races two identical initial requests, then races two explicit replacement request IDs. A replacement that linearizes after another may succeed by replacing its predecessor; the invariant is one open credential after all writes, not exactly one replacement attempt.

- [x] **Step 2: Run concurrent initial issuance and replacement**

Provision a fresh synthetic household, then run the probe:

```bash
npx tgcloud run tasks/operatorProvision '{"buildingKey":"pilot-building","apartments":[{"key":"apt-race","floor":"R","addressLabel":"Concurrency example","households":[{"mailboxKey":"apt-race-a"}]}]}'
npx tgcloud run tasks/operatorConcurrencyProbe '{"buildingKey":"pilot-building","requestId":"race-001","replace":false,"mailboxKeys":["apt-race-a"]}'
```

Expected: `inserted` is `1`, `open` is `1`, `replacementInserted` is at least `1`, `openAfterReplacements` is `1`, and `safeFailures` is `true`. Only successful inserts return tokens in memory, failed writes return none, no token appears in probe output, and both unique request and open-bootstrap constraints hold.

Remove the probe:

```bash
rm tgcloud/tasks/operatorConcurrencyProbe.js
```

- [x] **Step 3: Update the architecture data model and flow**

In `docs/architecture.md`, update the `buildings`, `apartments`, `households`, and `invitations` rows to include these exact fields and constraints:

```markdown
| `buildings` | `id`, `provisioning_key`, `status`, `created_at` | unique `(provisioning_key)` |
| `apartments` | `id`, `building_id`, `provisioning_key`, `floor`, `address_label`, `plan_blob` (blob, nullable), `plan_file_id` (text, nullable cache), `status`, `created_at` | index `(building_id, status)`; unique `(building_id, provisioning_key)` |
| `households` | `id`, `building_id`, `apartment_id`, `mailbox_key`, `status`, `disambiguator` (nullable), `created_at` | index `(building_id, status)`, `(apartment_id)`; unique `(building_id, mailbox_key)` |
| `invitations` | `id`, `household_id`, `request_id`, `token_digest`, `purpose`, `issuer_member_id`, `expires_at`, `consumed_at`, `revoked_at`, `created_at` | unique `(token_digest)`; unique `(household_id, request_id)`; unique `(household_id) WHERE purpose='bootstrap' AND consumed_at IS NULL AND revoked_at IS NULL`; index `(household_id, consumed_at)` |
```

Update §5.1 steps 1 and 2 with this flow:

```markdown
1. `operatorProvision` uses stable building, apartment, and mailbox keys. Identical retries no-op; conflicting immutable data fails. Buildings and apartments start active; households start pending and become active on first successful redemption.
2. `operatorInvite` uses a per-household request ID. Ordinary retries never reissue. Explicit replacement requires a new request ID, conditionally revokes the prior bootstrap invitation, and inserts a fresh 16-byte base64url token. Only `sha256(token)` is stored. Raw tokens appear only in local marked printable stdout, never in structured logs.
```

Document in §4 notes:

```markdown
- Plan data remains null during provisioning and is attached only by the plan-image flow.
- Provisioning retries ignore lifecycle-controlled fields such as status, disambiguator, and plan data.
- Invitation request IDs are non-secret idempotency keys, not bearer credentials.
```

- [x] **Step 4: Run complete local and platform verification**

Run:

```bash
npm test
npx tgcloud push
npx tgcloud migrate --dry-run
git diff --check
git status --short
```

Expected: all pure tests PASS, all intended task modules deploy, migration dry run is clean, no whitespace errors appear, and no temporary probe or secret artifact remains.

Run the synthetic walking-skeleton checks without `ctx.update`:

```bash
npx tgcloud run handlers/message '{ chat: { id: 123, type: "private" }, from: { id: 456, language_code: "de" }, text: "/start" }'
npx tgcloud run handlers/message '{ chat: { id: 123, type: "private" }, from: { id: 456, language_code: "en-US" }, text: "/start" }'
npx tgcloud run handlers/message '{ chat: { id: 123, type: "private" }, from: { id: 456, language_code: "en" }, text: "/start secret-token" }'
npx tgcloud run handlers/message '{ chat: { id: -100123, type: "supergroup" }, from: { id: 456, language_code: "de" }, text: "/start" }'
```

Expected: German and English replies are returned without real sends; the token-bearing start and supergroup update return no reply. Redemption remains out of scope for #3.

- [x] **Step 5: Review against the approved spec and issue #2**

Use the `code-review` skill with fixed point `7df0e93`. Check both repository standards and every requirement in `docs/superpowers/specs/2026-12-15-operator-provisioning-invitations-design.md` and GitHub issue #2.

Confirm explicitly:

- Stable keys, strict validation, conflict rejection, and lifecycle-tolerant retries.
- Fourteen-day digest-only invitations and pending-only eligibility.
- Exact-request no-ops, explicit replacement, revoked-gap recovery, and concurrent uniqueness.
- Approved local printable output and redacted structured logs.
- No plan data, redemption, membership, delegated invitation, recovery, schedule, production data, or temporary probe leaked into scope.
- Every platform check is either observed passing or clearly reported blocked.

Fix every verified in-scope finding and rerun `npm test` plus the affected platform checks before completion.

- [x] **Step 6: Commit documentation and review fixes after explicit user confirmation**

Stage only files actually changed during architecture alignment and verified fixes. If no code changed, the documentation command is:

```bash
git add docs/architecture.md
git commit -m "document operator provisioning invariants"
```

If fixes were necessary, add their exact paths explicitly to the same commit after showing `git status --short` and `git diff` to the user. Do not use broad `git add .`.
