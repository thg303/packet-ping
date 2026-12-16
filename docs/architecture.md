# PaketPing Architecture and Threat Model

Status: engineering design for the pilot described in `paketping-spec.md`. Decisions in `docs/adr/` and terms in `CONTEXT.md` are authoritative; this document turns them into a runtime design. It does not re-open agreed product decisions.

Scope: one building, private Telegram chats, Telegram Serverless (tgcloud) runtime, SQLite database, background tasks, no Mini App, no public webhook.

## 1. System context

```
Resident (Telegram private chat)
        |
        v
Telegram Bot API  --->  Telegram Serverless runtime (tgcloud)
                          handlers/  callback_query, message
                          tasks/     notification, cleanup, operator*
                          lib/       domain + adapters
                          schema.js  SQLite tables
        ^                       |
        |                       v
   Bot API calls          db / cache / kv / tasks / fetch
```

- The organizer provisions data and prints invitations using local CLI commands (`npx tgcloud run tasks/operator*`) and the local filesystem for printable artefacts. There is no admin surface in the resident bot.
- Telegram authenticates update delivery. We build no public endpoint and configure no webhook secret.
- Telegram, its Serverless runtime and its database, and the organizer are trusted infrastructure. Chats are not end-to-end encrypted. We do not claim trustlessness or anonymity.

## 2. Runtime constraints that shape the design

These come from the official Serverless docs (`https://core.telegram.org/bots/serverless`) and must be re-verified against the deployed CLI version before coding.

- **Modules only.** Only `.js` files under `tgcloud/{schema.js,lib/,handlers/,endpoints/,tasks/}` deploy. No npm packages, no filesystem, no network except `fetch`, no timers (`setTimeout`). Imports are relative with the `.js` extension, or by module name.
- **No multi-statement transactions are documented.** Design every consequential transition as a single-statement conditional write guarded by a unique constraint, or as an idempotent sequence with compensating steps. Never assume rollback across statements.
- **No foreign keys.** `PRAGMA foreign_keys` is off and `.references()`/`foreignKey()` throw. Model relationships with plain columns, insert parents before children, delete children before parents, and sweep orphans.
- **Tasks run at most once, with no automatic retries.** A task that throws is not restarted. Retries and continuations are self-enqueued with an attempt count in `input`. `delay`/`at` horizon is 24 hours. Only a handful of tasks can be enqueued per run; batch work and self-enqueue for the next batch.
- **Schedules are UTC cron** declared in `tgcloud.jsonc`, run at most once per tick with no make-up, and are serialized per bot. Local time (Europe/Berlin) is computed inside the task.
- **Telegram sends have no exactly-once guarantee.** An ambiguous response can duplicate a message. Persist work before sending and report truthful status; never promise perfect delivery.
- **Atomic key-value primitives exist.** `cache.add`, `cache.incr`, `kv.compareAndSwap` are atomic. `cache` is fast and expendable; `kv` persists but reads may lag unless `{ consistent: true }`. The database remains the source of truth for anything that must survive.
- **Deploy and migrate are separate.** `push` is atomic and never changes data; `migrate` applies reviewed, classified schema changes (destructive ones confirmed individually). Rollback is a redeploy of the previous revision plus a forward-fix migration; there are no down migrations.
- **Photo uploads are already downscaled by Telegram.** The Bot API exposes several sizes per photo. We store one chosen size's bytes as a `Uint8Array` blob; no image library is needed in the runtime.
- **Task module names are identifier-style camelCase.** Telegram rejects task names containing hyphens, so task modules (for example `operatorPlan.js` and `operatorRecover.js`) must use camelCase names with no hyphens.
- **The V8 isolate has no global `URL` or `URLSearchParams`.** Validation must remain runtime-independent and must not depend on either global.
- **Verify early (spike):** CSPRNG availability in the V8 isolate (`crypto.getRandomValues` / `crypto.randomUUID`), the exact per-run task-enqueue cap, and SQLite conditional-write behaviour under concurrency.

Package note: use the official scaffolder `npm create @tgcloud/bot` and CLI `@tgcloud/cli`. The unrelated npm package named `tgcloud` is a third-party project and must not be used.

## 3. Module layout and seams

Domain logic stays pure and SDK-free wherever possible so it can be tested with Node's built-in test runner locally. Handlers and tasks are thin adapters that read the Telegram payload, call one domain service, and send replies. The SDK (`db`, `api`, `tasks`, `cache`, `kv`, `fetch`) is imported only in adapters and in `lib/` store adapters.

```
tgcloud/
  schema.js
  handlers/
    message.js            # /start deep link, commands, free-text routing
    callback_query.js     # inline button actions
  tasks/
    notify.js             # deliver notification jobs in batches, self-enqueue
    cleanup.js            # retention sweep, scheduled
    operatorProvision.js # idempotent: building/apartment/household creation
    operatorInvite.js    # idempotent: issue/reissue physical invitations
    operatorPlan.js       # store apartment plan blob from a Telegram photo
    operatorRecover.js    # organizer-issued replacement invitation
  lib/
    domain/               # pure: no sdk imports
      state.js            # report + notification state machines
      normalize.js        # alias normalization (case, spaces, German diacritics)
      i18n.js             # translation table + t(lang,key,params)
      format.js           # copy builders, time formatting (Europe/Berlin)
      validate.js         # input bounds and invariants
    store/                # adapters over sdk/db
      members.js
      households.js
      aliases.js          # household alias CRUD + per-alias visibility
      pickup.js           # household pickup availability
      invitations.js
      redemption.js       # atomic invitation consumption + membership creation
      reports.js
      messages.js
      notifications.js
      plans.js
    auth.js               # requireMember / requireReportAccess
    tokens.js             # generate + digest invitation tokens
    ratelimit.js          # cache.incr based limits
    dedupe.js             # kv.add based update de-duplication
    log.js                # redaction + structured console output
    telegram.js           # api wrapper: send/edit/photo + error classification
```

### Deep-module interfaces (selected)

Each module hides its queries and invariants behind a small surface. Callers pass primitives, not ORM builders.

- `auth.requireMember(telegramUserId, { buildingId }) -> Member | AuthError`
  Loads an active member scoped to the building; returns language, household, private chat. Rejects unknown, revoked, wrong building.
- `auth.requireReportAccess(telegramUserId, reportId, { as: 'holder' | 'recipient' }) -> { member, report }`
  Verifies active membership, report state, and the requested side in one call. Used by every callback that touches a report.
- `invitations.redeem(token, telegramUserId, privateChatId, lang) -> { ok, householdId } | RedeemError`
  Validates digest, expiry, revocation, unconsumed state, household eligibility and account conflict; consumes atomically; creates membership idempotently; returns no household details on failure.
- `reports.create(member, recipientHouseholdId, count) -> report`
  Re-checks recipient activity, persists the report, writes notification jobs, then enqueues `notify`. Rejects self-report and unknown/inactive recipients.
- `reports.transition(member, reportId, action) -> report`
  Applies collect/cancel/reject only from a legal current state and only for the authorized side; terminal transitions are idempotent.
- `messages.post(member, reportId, body) -> message`
  Verifies report is open and member is on either side; stores the message and enqueues delivery to the other household.
- `notifications.claimNextBatch(limit) -> jobs[]`
  Atomically claims pending or due jobs with a single conditional update; callers send and then mark sent/retry/failed.

## 4. Data model

`tgcloud/schema.js`, Drizzle-like DSL. No foreign keys; relationships are plain integer columns. All timestamps are UTC unix seconds (`integer(..., { mode: 'timestamp' })`). Telegram identifiers are 64-bit-safe integers, not `text`.

| Table | Key columns | Constraints / indexes |
|---|---|---|
| `buildings` | `id`, `provisioning_key`, `status`, `created_at` | unique `(provisioning_key)` |
| `apartments` | `id`, `building_id`, `provisioning_key`, `floor`, `address_label`, `plan_blob` (blob, nullable), `plan_file_id` (text, nullable cache), `status`, `created_at` | index `(building_id, status)`; unique `(building_id, provisioning_key)` |
| `households` | `id`, `building_id`, `apartment_id`, `mailbox_key`, `status`, `disambiguator` (nullable), `created_at` | index `(building_id, status)`, `(apartment_id)`; unique `(building_id, mailbox_key)` |
| `pickup_preferences` | `id`, `household_id`, `availability_text`, `updated_at` | unique `(household_id)` |
| `delivery_aliases` | `id`, `household_id`, `display_label`, `normalized_search_label`, `visibility`, `created_at` | index `(household_id)`, `(normalized_search_label)` |
| `members` | `id`, `telegram_user_id`, `private_chat_id`, `household_id`, `building_id`, `status`, `language`, `joined_at`, `revoked_at`, `consumed_invitation_id` | partial unique `(telegram_user_id, building_id) WHERE status='active'`; unique `(consumed_invitation_id)` |
| `invitations` | `id`, `household_id`, `request_id`, `token_digest`, `purpose`, `issuer_member_id`, `expires_at`, `consumed_at`, `revoked_at`, `created_at` | unique `(token_digest)`; unique `(household_id, request_id)`; unique `(household_id) WHERE purpose='bootstrap' AND consumed_at IS NULL AND revoked_at IS NULL`; index `(household_id, consumed_at)` |
| `parcel_reports` | `id`, `building_id`, `holding_household_id`, `recipient_household_id`, `created_by_member_id`, `count`, `state`, `created_at`, `resolved_at` | index `(building_id, state)`, `(holding_household_id)`, `(recipient_household_id)` |
| `report_messages` | `id`, `report_id`, `author_household_id`, `body`, `created_at` | index `(report_id, created_at)` |
| `notification_jobs` | `id`, `report_id`, `event_type`, `target_member_id`, `state`, `attempts`, `next_attempt_at`, `deduplication_key`, `created_at` | unique `(deduplication_key)`; index `(state, next_attempt_at)` |
| `security_log` | `id`, `event`, `subject_hash`, `created_at` | index `(created_at)`; no raw tokens, aliases or payloads |

Notes:
- `members.building_id` is denormalized from the household to make the one-active-household-per-account-per-building partial unique index possible. It is written from the household at membership creation and never trusted from client input.
- `households.disambiguator` holds the consented floor/label context shown only when needed to distinguish matches.
- `report_messages` has no member identity; `author_household_id` is the only attribution.
- `notification_jobs.deduplication_key` encodes report + event + target so a retry or duplicate update cannot enqueue a second logical delivery.
- Plan blobs are the source of truth; `plan_file_id` is only a cache to speed resends and may be null.
- Plan data remains null during provisioning and is attached only by the plan-image flow.
- Provisioning retries ignore lifecycle-controlled fields such as status, disambiguator, and plan data.
- Invitation request IDs are non-secret idempotency keys, not bearer credentials.
- `delivery_aliases.visibility` is `unpublished` on creation and changes to `published` only through explicit member opt-in.

## 5. Key flows

### 5.1 Bootstrap and invitation redemption

1. `operatorProvision` uses stable building, apartment, and mailbox keys. Identical retries no-op; conflicting immutable data fails. Buildings and apartments start active; households start pending and become active on first successful redemption.
2. `operatorInvite` uses a per-household request ID. Ordinary retries never reissue. Explicit replacement requires a new request ID, conditionally revokes the prior bootstrap invitation, and inserts a fresh 16-byte base64url token. Only `sha256(token)` is stored. Raw tokens appear only in local marked printable stdout, never in structured logs.
3. `/start <token>` in private chat: preselect language from Telegram, fall back to German.
4. Redemption is atomic:
   - `cache.add('redeem:'+digest, 1, { ttl: 30 })` acts as a short lock and throttles bursts; failure returns a neutral retry message.
   - Consume with one conditional update: `UPDATE invitations SET consumed_at=now WHERE token_digest=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>now RETURNING *`.
   - Insert the member with `consumed_invitation_id` unique. If the insert conflicts or fails, compensate by clearing `consumed_at` only when no member references the invitation; otherwise treat as already redeemed.
5. On success: choose/confirm alias, optional pickup availability, explicit directory opt-in, show menu. Invalid, expired, revoked and reused tokens all return the same neutral failure; never reveal household data.
6. Duplicate updates are filtered by `dedupe` (`kv.add('upd:'+update_id, 1, { ttl: 86400 })`), and every step is idempotent.

### 5.2 Delegated invitations

An active member issues a 48-hour single-use invitation for another occupant of the same household. Same token and redemption path, `purpose='delegated'`, `issuer_member_id` set. Existing members are notified. The bootstrap token is never reused. Only the organizer revokes another member.

### 5.3 Reporting a parcel

1. Holder selects an opted-in alias; only active aliases in the holder's building are searchable.
2. On confirm: re-check holder is active and recipient household is active in the same building; reject self-report; reject ambiguous match with the offline fallback.
3. Persist `parcel_reports` first, then `notification_jobs` for each active recipient member, then enqueue `notify`. The report survives any notification failure.
4. Notification includes holder alias, report time, apartment floor/label where needed, the recipient's stated availability verbatim (or nothing), and a collection action. Never fabricate a time.
5. If no active recipient member exists, tell the holder delivery was not possible and keep the report open; do not reveal counts or identities.

### 5.4 Report messages

Either household's active members may post free text while the report is open. Store `report_messages` with `author_household_id`, then enqueue delivery to the other household's active members. Body is relayed verbatim without Telegram identity. On resolution the thread is read-only and deleted with the report under retention.

### 5.5 Collection, cancellation, rejection

Terminal states: `collected`, `cancelled`, `rejected`. Only recipient members collect or reject; only holder members cancel. Each transition is a single conditional update guarded by `state='open'` and the caller's side. Repeated or stale callbacks are no-ops. On resolution, notify the other household, close the thread, and let cleanup delete after 30 days.

### 5.6 Notification delivery

`tasks/notify.js`:
1. `notifications.claimNextBatch(n)` atomically flips due jobs to `sending` with an attempt increment.
2. For each job, re-check target member is still active and the report still permits the event.
3. Send via `telegram.js`. Classify `BotApiError`: `429` with `retry_after` → schedule retry; blocked/`403` → `failed`; transient → bounded retry with backoff; ambiguous → mark `unknown` and surface truthful status.
4. Mark `sent`/`retry`/`failed`; enqueue the next batch or the next retry. No unbounded loops, no waits beyond the 24-hour horizon.

States: `pending -> sending -> sent | retry -> sending | failed | skipped`. `deduplication_key` prevents double delivery of the same logical event.

### 5.7 Departure, deactivation, recovery

Self-leave revokes the member immediately. When the last member leaves, deactivate the household, revoke unused delegated invitations, and cancel open reports with holders notified. Recovery: existing member issues a delegated invitation; if none remain, the organizer issues a fresh physical invitation. Conflicting claims are resolved offline by the organizer. The bot never transfers a household by name or old token.

### 5.8 Retention

A UTC schedule runs `tasks/cleanup.js` (e.g. hourly). It deletes resolved reports and their messages after 30 days, invitations after 90 days, redacted security logs after 90 days, and notification jobs 7 days after resolution. It also sweeps orphans (children whose parent is gone) and purges expired credentials. It computes Europe/Berlin time only for display, not for retention arithmetic.

## 6. Authorization model

- Default deny. Only private-chat updates are processed; group/supergroup updates are ignored.
- Trust the Telegram user identity because the platform authenticated the update, never because of a display name or user-supplied field.
- On every command and callback: load active membership server-side and verify building, household and resource scope. Callback payloads are untrusted identifiers, not permissions.
- Directory search returns only active, opted-in aliases in the caller's building; floor/label context only when needed to disambiguate.
- Report reads/writes are limited to active members of the two households while open; read-only after resolution; nothing outside the report.
- Apartment address, floor and plan are readable only by active members of the building.
- Pickup availability is shown only inside a report to the counterpart household.
- Notification workers re-check membership and report state before sending, so departed members receive nothing queued earlier.
- Administrative actions live only in operator tasks, are idempotent, and require the CLI token.

## 7. Threat model

| # | Threat | Vector | Impact | Mitigation | Residual risk |
|---|---|---|---|---|---|
| T1 | Invitation guessing | Brute-force deep links | Unauthorized membership | 128-bit CSPRNG token; digest-only storage; generic errors; `cache.incr` redemption rate limit | Theoretically negligible guess probability |
| T2 | Invitation replay / reuse | Re-shared or duplicated link | Extra membership | Single-use atomic consume; unique `consumed_invitation_id`; idempotent redemption | A copied unread invitation can still be redeemed once by whoever has it |
| T3 | Invitation theft / misdelivery | Wrong mailbox, photographed letter | Household takeover | Sealed individual invitations; expiry; revocation; member notification on join; organizer recovery | Physical distribution trust is a stated limit |
| T4 | Concurrent redemption | Two updates race | Double membership / corruption | Single-statement conditional update + unique constraint; `cache.add` lock; compensating cleanup | None expected if constraints verified |
| T5 | Unauthorized takeover | Typing a household name | Account hijack | No name-based claim; peer/organizer recovery only; members notified | Organizer must resolve conflicting claims offline |
| T6 | Duplicate / similar names | Aliases collide | Wrong recipient report | Normalized search without silent merging; consented disambiguator; ambiguity → offline fallback, never broadcast | Human misselection remains possible |
| T7 | Malicious / spam reports | Repeat false reports | Noise, harassment | Per-member `cache.incr` limits; no broadcast; organizer revocation; truthful status | Proportional, not identity surveillance |
| T8 | Former resident retains access | Stale membership | Privacy breach | Immediate revocation; worker re-checks; no new jobs to revoked members | Data already received cannot be recalled |
| T9 | Cross-household access | Forged callback IDs | Data leak | Server-side scope checks on every call; opaque IDs; wrong building denied | None expected |
| T10 | Stale callbacks | Old button pressed later | State corruption | Re-validate state and authorization; terminal transitions immutable and idempotent | None expected |
| T11 | Replayed updates | Telegram retry / duplicate delivery | Duplicate reports or messages | `dedupe` by `update_id`; unique dedup keys; idempotent transitions | Dedupe TTL window (24h) is finite |
| T12 | Leaked tokens / logs | Committed secrets, verbose logs | Impersonation, privacy | `.tgcloud/` git-ignored; digest-only tokens; redacted structured logs; no raw payloads/aliases/plan refs | Infrastructure operators retain privileged access |
| T13 | Partial notification failure | Blocked bot, 429, crash | Missed notice | Persist jobs before send; bounded retry; truthful status; never roll back a valid report | Telegram has no exactly-once send; duplicates possible |
| T14 | Plan image exposure | Unauthorized fetch, log leak | Privacy | Blob in DB; authorized members only; no public URL; never logged | Building members can screenshot plans |
| T15 | Enumeration | Probing errors/search | Household discovery | Generic errors; opted-in search only; rate limits | Active aliases are visible to building members by design |
| T16 | Data loss | No backups | Loss of pilot data | Accepted and documented; re-provision path | Unrecoverable loss remains possible |
| T17 | Platform trust | Telegram / runtime access | Metadata exposure | Stated in privacy notice; not sold as E2E or anonymous | Trust in Telegram and organizer remains |

## 8. Testing strategy

Seams, from highest to lowest:

1. **End-to-end handler checks** via `npx tgcloud run handlers/message|callback_query '<payload>'` against an isolated test bot and synthetic fixtures. This exercises routing, authorization, storage and replies at the platform seam.
2. **Task checks** via `npx tgcloud run tasks/notify|cleanup|operator*` with synthetic input and a throwaway database. Verify retry classification, batching, retention arithmetic and idempotency.
3. **Pure domain unit tests** with Node's built-in `node:test` for `lib/domain/*` (state machines, normalization, i18n, formatting, validation). These import no SDK, so they run locally without the platform.
4. **Concurrency checks** for invitation redemption, job claiming and state transitions: run the conditional statements against a test database and assert that only one of two competing operations wins.

Rules: test external behaviour, not implementation; use only synthetic data; never place real tokens, neighbour data or plan references in fixtures, logs or the repository. `tgcloud run` does not verify platform auth, so authorization tests must also assert the code's own checks, not rely on the harness.

## 9. Deployment and rollback

- `.tgcloud/` is git-ignored; tokens come from `npx tgcloud login` locally or `TGCLOUD_TOKEN` in CI.
- Deploy: `npx tgcloud push` (atomic code + schedules), then `npx tgcloud migrate` for reviewed schema changes. `push` never changes data.
- Rollback: redeploy the previous revision with `push`; if a migration shipped, apply a forward-fix migration. There are no down migrations.
- Keep `tgcloud.jsonc` schedules under version control; removing a schedule requires `"schedules": {}` or the block, not deleting the key.
- Pilot first with synthetic households on a test bot, then a small voluntary real-building cohort. Never distribute invitations or upload real neighbour data as part of coding or automated testing.

## 10. Open spikes and decisions still owed

- Verify CSPRNG availability in the isolate and pick the token generation call.
- Verify the per-run task-enqueue cap and database conditional-write semantics under concurrency.
- Confirm Telegram's current photo-size set for plan storage and pick the stored size.
- Operator/legal: GDPR basis, privacy-notice wording, deletion requests, hosting-region assessment.
- Product polish: exact notification copy, rate-limit numbers, mailbox count.
- Then: break the work into tracer-bullet tickets and implement.
