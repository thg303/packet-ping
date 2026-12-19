# Operator provisioning and invitation issuance design

Date: 2026-12-15
Status: approved, implemented, and passed final review
Issue: #2, Operator provisioning and invitation issuance

> **Update 2026-12-19:** UI and hybrid product decisions have been aligned to `UI_SPEC.md` and `docs/adr/0024-ui-spec-alignment.md`. The operator provisioning and invitation contracts in this spec remain unchanged; resident onboarding, aliases, pickup info, packages, and retention follow those documents.

## Scope

Build two authenticated organizer entry points on Telegram Serverless:

- `tasks/operatorProvision.js` creates a building, its apartments, and one household per mailbox.
- `tasks/operatorInvite.js` issues and explicitly replaces physical bootstrap invitations for pending households.

Both operations are idempotent. Provisioning uses stable, operator-supplied entity keys and rejects conflicting reuse. Invitation issuance uses an operator-supplied `requestId` as the per-household idempotency key. Only invitation token digests are persisted. Printable credentials go only to the organizer's local `tgcloud run` stdout.

The implementation adds pure domain modules, thin task adapters, SDK-backed store adapters, additive schema constraints, redacted operational logging, synthetic tests, and an early runtime cryptography probe. It adds no runtime npm dependencies.

## Confirmed choices

- Use explicit stable keys for buildings, apartments, and mailboxes. Identical retries are no-ops; conflicting immutable data is rejected rather than updated.
- Ordinary invitation retries never create a replacement. Intentional replacement requires `replace: true` and a new `requestId` for that household.
- Local `tgcloud run` stdout is the approved raw deep-link channel. Redacted application logs are a separate channel.
- Leave `plan_blob` and `plan_file_id` unset. Plan storage belongs to #12 and file-ID-only storage remains prohibited.
- New households start as `pending`. The first successful redemption in #3 changes the household to `active`.
- Issue and replace bootstrap invitations only for pending households. Active households use delegated invitations in #10; deactivated-household recovery belongs to #11.
- Require organizer contact and an HTTPS privacy notice URL as invitation-task input. Do not invent contact details or legal wording.
- Use the constraint-backed approach: entity keys, invitation request IDs, unique constraints, pure domain modules, and small task adapters. No generic operation journal.

## Module boundaries

Add or change these focused modules:

- `tgcloud/tasks/operatorProvision.js`: validate and orchestrate provisioning, emit redacted outcome logs.
- `tgcloud/tasks/operatorInvite.js`: validate and orchestrate issuance, obtain the bot username, print approved output, emit redacted logs.
- `tgcloud/lib/domain/provisioning.js`: SDK-free input validation and immutable-field comparison.
- `tgcloud/lib/domain/invitations.js`: SDK-free invitation input validation, expiry arithmetic, deep-link construction, and printable formatting.
- `tgcloud/lib/tokens.js`: Web Crypto random-token generation, base64url encoding, and SHA-256 hex digests. It imports no SDK module.
- `tgcloud/lib/store/provisioning.js`: database preflight and conflict-safe parent-to-child writes.
- `tgcloud/lib/store/invitations.js`: request-ID checks, eligibility rechecks, conditional revocation, and guarded insertion.
- `tgcloud/schema.js`: stable keys, request IDs, and uniqueness constraints.
- `tgcloud/lib/log.js`: allow the additional safe `operation` field while dropping everything not explicitly allowlisted.
- `docs/architecture.md`: keep the data model and operator flow aligned with the approved keys, states, request IDs, and constraints.

Task code coordinates adapters but contains no query construction or credential algorithm. Store adapters accept primitives and validated data, never ORM builders from callers. Printable output is returned to the task as data and printed there; it is never passed through the structured logger.

## Input contracts

Task input is a JSON object. Unknown fields, wrong types, empty required strings, and duplicate identifiers are rejected before any write. Keys and request IDs are neutral operational identifiers, not resident names.

All key-like fields match `[A-Za-z0-9][A-Za-z0-9._-]{0,63}`, allowing 1 to 64 ASCII characters. This applies to `buildingKey`, apartment `key`, `mailboxKey`, and `requestId`.

Other bounds:

- `floor`: trimmed string, 1 to 32 characters.
- `addressLabel`: trimmed string, 1 to 160 characters.
- `organizerContact`: trimmed string, 1 to 200 characters.
- `privacyNoticeUrl`: trimmed string, at most 500 characters, parsed as an HTTPS URL with a hostname and no embedded username or password.
- A provisioning run contains 1 to 200 apartments and at most 500 households. An apartment may have an empty household list.
- An invitation run contains 1 to 200 mailbox keys.

The organizer is responsible for keeping keys free of personal data. Validation enforces shape and bounds, while the neutral-label policy remains an operational requirement.

### Provisioning input

```json
{
  "buildingKey": "pilot-building",
  "apartments": [
    {
      "key": "apt-01",
      "floor": "1",
      "addressLabel": "Example entrance, apartment 01",
      "households": [
        { "mailboxKey": "apt-01-a" },
        { "mailboxKey": "apt-01-b" }
      ]
    }
  ]
}
```

`households` may be omitted or empty. Apartment keys are unique within the building. Mailbox keys are unique across the building, including across different apartments. Every household refers to its containing apartment. No status, disambiguator, alias, plan, or member field is accepted as input.

### Invitation input

```json
{
  "buildingKey": "pilot-building",
  "requestId": "bootstrap-2026-01",
  "replace": false,
  "mailboxKeys": ["apt-01-a", "apt-01-b"],
  "organizerContact": "Organizer, organizer@example.test",
  "privacyNoticeUrl": "https://example.test/privacy"
}
```

`replace` is optional and defaults to `false`. One `requestId` may be reused across different households in a batch, but it identifies only one issuance operation within each household. A repeated request ID is always `already_processed`, even if later input changes printable configuration or the replacement flag. A new operation requires a new request ID.

The raw token is never task input. Organizer contact and privacy URL are used only for printable output and are not persisted.

## Schema and migration

Add these columns and constraints without foreign keys:

| Table | Addition | Constraint |
| --- | --- | --- |
| `buildings` | `provisioning_key` text, required | unique |
| `apartments` | `provisioning_key` text, required | unique `(building_id, provisioning_key)` |
| `households` | `mailbox_key` text, required | unique `(building_id, mailbox_key)` |
| `invitations` | `request_id` text, required | unique `(household_id, request_id)` |

Add a partial unique index on `invitations(household_id)` with this predicate:

```sql
WHERE purpose = 'bootstrap'
  AND consumed_at IS NULL
  AND revoked_at IS NULL
```

This permits several delegated invitations later but only one unconsumed, unrevoked bootstrap invitation per household. An expired bootstrap invitation still occupies this index until explicit replacement revokes it. Existing indexes and all other columns remain unchanged.

Provisioning creates buildings and apartments with `status = 'active'`, and households with `status = 'pending'` and `disambiguator = NULL`. Both apartment plan columns remain `NULL`.

The additive required columns assume the affected baseline tables are empty. Before migration, verify that assumption. If any affected table contains rows, stop for an explicit backfill decision. Do not add empty defaults, weaken the constraints, delete data, or invent key values automatically.

## Provisioning flow

1. Validate the complete JSON input, all bounds, duplicate apartment and mailbox keys, and nested references.
2. Load existing records for all supplied keys. Reject any immutable-data conflict before writing.
3. Insert the missing building with a conflict-safe insert, then load it by `provisioning_key`.
4. For each apartment in input order, insert if missing, load by `(building_id, provisioning_key)`, and verify `building_id`, `floor`, and `address_label`.
5. For each household in input order, insert if missing, load by `(building_id, mailbox_key)`, and verify `building_id` and `apartment_id`.
6. Treat an existing record with matching immutable provisioning data as a no-op. Do not compare or modify `status`, `created_at`, `disambiguator`, plan data, or other lifecycle-controlled fields.
7. Stop on the first unexpected conflict or database failure. A later identical run resumes missing parents or children without duplicating existing ones.

A run may add previously absent apartments or households. It never updates an existing record. The preflight catches predictable conflicts before writes; uniqueness constraints and post-write verification remain necessary for concurrent runs.

## Invitation issuance flow

1. Validate the complete batch and duplicate mailbox references before any write.
2. Load every household by `(building_key, mailbox_key)`. Unknown households fail with `HOUSEHOLD_NOT_FOUND` before any invitation is issued.
3. For each household, look up `(household_id, request_id)` and its bootstrap invitation history:
   - If a request-ID row exists, classify that item as `already_processed`, regardless of current household status. This preserves exact-retry behavior even if #3 has since activated the household.
   - Otherwise require `household.status = 'pending'`; any other status fails with `HOUSEHOLD_NOT_PENDING`.
   - For a new ordinary request with existing history, classify the item as `already_issued` before any writes.
   - For a new replacement request with no bootstrap history, fail with `INVITATION_NOT_FOUND` before any writes.
4. Complete this whole-batch preflight before mutating invitations. If at least one item may insert a credential, call `api.getMe()` once, require a valid bot username, and fail before any write if it is unavailable. Skip the Bot API call for a complete no-op batch.
5. Process mailbox items sequentially in input order. Recheck the request ID first: an existing row remains `already_processed` regardless of household status. For every new request ID, recheck pending status and current history immediately before any mutation to handle concurrent changes.
6. For a new request with `replace = false`:
   - If the household has no bootstrap invitation history, insert one bootstrap invitation.
   - If any bootstrap invitation history exists, return `already_issued` and create and print nothing. Ordinary issuance cannot recover a revoked, consumed, expired, or lost-output credential.
7. For a new request with `replace = true`:
   - Load the current unconsumed, unrevoked bootstrap invitation, including an expired one.
   - If one exists, conditionally revoke that exact row. If the conditional write affects no row, re-read state and abort with `INVITATION_RACE` unless this request has now been persisted. Never insert based on a stale revocation attempt.
   - If none exists but prior bootstrap history exists, allow the insert so the same replacement request can recover a prior crash between revocation and insertion. No-history replacement was already rejected during preflight.
   - Insert the fresh invitation with the same `request_id`, `purpose = 'bootstrap'`, and `issuer_member_id = NULL`.
8. Re-read each newly inserted row immediately before printing. If another replacement has already revoked or consumed it, report `INVITATION_RACE` and print nothing for that item. Otherwise print the credential immediately before processing the next mailbox. A later failure cannot suppress output for earlier successful inserts.
9. On a uniqueness conflict, re-read by request ID and current household state. Return a no-op only if the exact request was persisted; otherwise stop with a safe conflict error.

Only successful inserts produce printable credentials. `already_processed`, `already_issued`, validation failures, and failed writes produce none.

### Partial failures and lost output

- Token generation occurs only when an insertion is about to be attempted. An unused generated token is never printed or persisted.
- Printing occurs only after insertion. A crash before insertion may be retried with the same request ID.
- If insertion succeeded but printing or the process failed, the retry is `already_processed` and cannot reconstruct the link from its digest. The organizer must explicitly replace it with a new request ID.
- Replacement revokes before insertion, favoring a temporary safe gap over two simultaneously valid bootstrap credentials. Repeating the same replacement request completes the gap if no invitation was inserted.
- The partial unique index is the final guard against two open bootstrap rows. Conditional revocation prevents a losing concurrent replacement from inserting against stale state.

## Credentials and printable output

Generate 16 bytes with `crypto.getRandomValues`, encode them directly as base64url without `Buffer`, and assert a 22-character token. Store lowercase hexadecimal `SHA-256(UTF-8(token))`, producing 64 characters. Keep raw tokens only in task memory and approved printable stdout.

Set `created_at` and `expires_at` from the same injected UTC clock reading. Expiry is exactly `14 * 24 * 60 * 60 = 1,209,600` seconds after creation. Store both through the schema's Unix-seconds timestamp mode.

Construct the deep link as:

```text
https://t.me/<bot_username>?start=<token>
```

Use the username returned by `api.getMe()`, not operator input. Do not log the Bot API response.

Each printable record includes:

- A format marker, `PAKETPING_INVITATION_V1`, and an end marker so local output can be separated unambiguously from redacted logs.
- Neutral building, apartment, and mailbox mapping details needed for offline distribution.
- The deep link.
- Expiry formatted with `Intl.DateTimeFormat('de-DE')` using `Europe/Berlin`, explicit date and time fields, and a short time-zone name.
- A concise German purpose statement and voluntary-participation statement, without security, anonymity, or legal-compliance claims.
- Organizer contact and the supplied privacy notice URL.
- `Sprachen: Deutsch, English, Русский, Українська, Türkçe, العربية`.

Print the complete record with `console.log` as one string. Do not pass it to `writeLog`, include it in a thrown error, save it to the repository, or write it to the database. No resident name, alias, plan reference, or production fixture may appear in it.

## Errors and logging

Use stable, non-secret operator error codes:

- `INVALID_INPUT`: includes only a machine-readable field path, never the supplied value.
- `PROVISIONING_CONFLICT`: identifies the entity kind and field path without echoing its data.
- `HOUSEHOLD_NOT_FOUND` and `HOUSEHOLD_NOT_PENDING`: safe eligibility failures.
- `INVITATION_NOT_FOUND`: replacement was requested for a household with no bootstrap invitation history.
- `INVITATION_RACE`: asks the organizer to inspect current state before retrying with the same request ID.
- `BOT_USERNAME_UNAVAILABLE`: no usable username was returned.
- `OPERATOR_STORE_FAILED`: generic database failure with no SQL, raw message, stack, or attached cause in application logs.

Thrown operator errors contain only fixed messages, safe codes, and allowlisted field paths. Do not attach raw SDK errors as `cause`, since console stack formatting could disclose them.

Structured events use `operator.provision` and `operator.invite`, with allowlisted `operation`, `outcome`, and `error_name` strings. Operation values distinguish create, issue, and replace. Logs contain no building, apartment, mailbox, request, contact, URL, token, raw error, or input values. Successful operations are console-logged as required by the operator-task ADR, while the separate printable block is the only place containing a credential.

## Verification

### Temporary runtime cryptography probe

Before implementing the store flow, add a temporary `tasks/cryptoProbe.js` and run:

```sh
npx tgcloud run tasks/cryptoProbe '{}'
```

The probe verifies that `crypto.getRandomValues` fills 16 bytes, `crypto.subtle.digest` computes SHA-256, a known SHA-256 test vector matches, base64url output is 22 characters, and hex digest output is 64 characters. It logs only byte counts and validation booleans, never random bytes or tokens. Remove the probe after the check. Failure stops implementation rather than selecting a weaker generator.

The same early platform spike exercises conditional inserts, conditional revocation, `RETURNING`, and concurrent writes against a throwaway database. The test establishes actual platform semantics rather than assuming SQLite transaction behavior.

### Pure tests

Run `npm test`. Cover:

- Every input bound, unknown field, duplicate key, invalid URL, and non-secret field-path error.
- Immutable provisioning comparisons and tolerance of lifecycle-field changes.
- Token byte length, base64url vectors and alphabet, SHA-256 vectors, and digest encoding.
- Exact expiry arithmetic and Europe/Berlin printable formatting.
- Deep-link construction and every required printable field.
- Initial issue, exact retry, prior-history no-op, explicit replacement, expired replacement, and ineligible-household decisions.
- Logger allowlisting and rejection of sensitive fields.
- Existing walking-skeleton behavior without regressions.

Only fixed, unusable synthetic test vectors and example contact details enter source control. No usable credential produced by an operator task is committed.

### Isolated platform checks

Use only an isolated test bot and throwaway database:

1. Provision, rerun identically, add new records, reject conflicts, and recover from synthetic partial parent/child states.
2. Verify building and apartment `active` status, household `pending` status, null plan fields, and no mutation of later lifecycle fields.
3. Issue invitations and verify 14-day expiry, digest-only persistence, request-ID no-ops, and no credential output on retries.
4. Replace with a new request ID, verify revocation and a fresh digest, and verify same-request replacement no-ops.
5. Recover a synthetic revoked-without-replacement state using the original replacement request ID.
6. Exercise concurrent initial issuance and replacement. Verify exactly one unconsumed, unrevoked bootstrap row and no printable output from losing writes.
7. Verify pending-only eligibility and exact-retry no-op behavior after simulating household activation. Do not implement redemption.
8. Capture stdout and structured logs. Assert raw synthetic credentials appear only between the approved printable markers and never in structured logs or errors.

### Deployment and migration checks

1. Run `npx tgcloud push`.
2. Review `npx tgcloud migrate --dry-run` and verify the affected tables are empty before applying required columns.
3. Apply the reviewed additive schema with `npx tgcloud migrate --safe`.
4. Confirm a clean subsequent dry run and rerun the isolated task checks.
5. Review the final diff against this spec and issue #2.

Do not use `push --force`, real neighbor data, production credentials, or real invitation distribution. If test-bot credentials are unavailable, report deployment, migration, and platform-run checks as blocked rather than passed.

## Non-goals

- Token-bearing `/start`, invitation redemption, membership creation, and household activation implementation.
- Aliases, pickup preferences, directory visibility, and pre-consent resident data.
- Delegated invitations, active-household replacement, account recovery, and deactivated-household recovery.
- Plan upload, plan bytes, file-ID caching, and resident plan retrieval.
- Cleanup schedules, retention sweeps, notification jobs, or resident delivery.
- A generic operation journal, organizer bot commands, Mini App, backups, exports, or production rollout.
