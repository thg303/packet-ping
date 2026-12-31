# PaketPing Architecture and Threat Model

Status: engineering design for the pilot described in `paketping-spec.md`, aligned with `UI_SPEC.md` and `docs/adr/0024-ui-spec-alignment.md`. Decisions in `docs/adr/` and terms in `CONTEXT.md` are authoritative; this document turns them into a runtime design. It does not re-open agreed product decisions.

Scope: one building, private Telegram chats plus an organizer-only support group, Telegram Serverless (tgcloud) runtime, SQLite database, background tasks, no Mini App, no public webhook. The resident UI is plain Telegram messages, inline keyboards, and typed replies as specified in `UI_SPEC.md`.

## 1. System context

```
Resident (Telegram private chat)
        |
        v
Telegram Bot API  --->  Telegram Serverless runtime (tgcloud)
                          handlers/  message, callback_query
                          tasks/     cleanup, operator*
                          lib/       domain + adapters
                          schema.js  SQLite tables
        ^                       |
        |                       v
   Bot API calls          db / cache / tasks / fetch
```

- The organizer uses local CLI commands (`npx tgcloud run tasks/operator*`) and the organizer-only `/admin` private Telegram area for non-destructive operator tasks, and the local filesystem for printable artefacts. There is no resident-visible admin surface.
- Telegram authenticates update delivery. We build no public endpoint and configure no webhook secret.
- Telegram, its Serverless runtime and its database, and the organizer are trusted infrastructure. Chats are not end-to-end encrypted. We do not claim trustlessness or anonymity.

## 2. Runtime constraints that shape the design

These come from the official Serverless docs (`https://core.telegram.org/bots/serverless`) and must be re-verified against the deployed CLI version before coding.

- **Modules only.** Only `.js` files under `tgcloud/{schema.js,lib/,handlers/,endpoints/,tasks/}` deploy. No npm packages, no filesystem, no network except `fetch`, no timers (`setTimeout`). Imports are relative with the `.js` extension, or by module name.
- **No multi-statement transactions are documented.** Design every consequential transition as a single-statement conditional write guarded by a unique constraint, or as an idempotent sequence with compensating steps. Never assume rollback across statements.
- **No foreign keys.** `PRAGMA foreign_keys` is off and `.references()`/`foreignKey()` throw. Model relationships with plain columns, insert parents before children, delete children before parents, and sweep orphans.
- **Tasks run at most once, with no automatic retries.** A task that throws is not restarted. Retries and continuations are self-enqueued with an attempt count in `input`. `delay`/`at` horizon is 24 hours. Only a handful of tasks can be enqueued per run; batch work and self-enqueue for the next batch. Notification delivery is not queued (ADR-0024).
- **Schedules are UTC cron** declared in `tgcloud.jsonc`, run at most once per tick with no make-up, and are serialized per bot. Local time (Europe/Berlin) is computed inside the task.
- **Telegram sends have no exactly-once guarantee.** An ambiguous response can duplicate a message. Direct sends can fail or be blocked; report truthful outcomes and never promise perfect delivery.
- **Atomic key-value primitives exist.** `cache.add`, `cache.incr`, `kv.compareAndSwap` are atomic. `cache` is fast and expendable; `kv` persists but reads may lag unless `{ consistent: true }`. On the test bot the KV store returned `UNAVAILABLE` on writes, `kv.add` returned `false`, and `cache.get` returned `null` after writes, so short-lived cross-update state and update de-duplication use the SQLite `state_entries` table with expiry instead. `cache.incr` remains for rate-limit counters. The database remains the source of truth for anything that must survive.
- **Deploy and migrate are separate.** `push` is atomic and never changes data; `migrate` applies reviewed, classified schema changes (destructive ones confirmed individually). Rollback is a redeploy of the previous revision plus a forward-fix migration; there are no down migrations.
- **Photo uploads are already downscaled by Telegram.** The Bot API exposes several sizes per photo. We store one chosen size's bytes as a `Uint8Array` blob; no image library is needed in the runtime.
- **Task module names are identifier-style camelCase.** Telegram rejects task names containing hyphens, so task modules (for example `operatorPlan.js` and `operatorRecover.js`) must use camelCase names with no hyphens.
- **The V8 isolate has no global `URL` or `URLSearchParams`.** Validation must remain runtime-independent and must not depend on either global.
- **Verify early (spike):** CSPRNG availability in the V8 isolate (`crypto.getRandomValues` / `crypto.randomUUID`), the exact per-run task-enqueue cap, and SQLite conditional-write behaviour under concurrency.

Package note: use the official scaffolder `npm create @tgcloud/bot` and CLI `@tgcloud/cli`. The unrelated npm package named `tgcloud` is a third-party project and must not be used.

## 3. Module layout and seams

Domain logic stays pure and SDK-free wherever possible so it can be tested with Node's built-in test runner locally. Handlers and tasks are thin adapters that read the Telegram payload, call one domain service, and send replies. The SDK (`db`, `api`, `tasks`, `cache`, `fetch`) is imported only in adapters and in `lib/` store adapters.

```
tgcloud/
  schema.js
  handlers/
    message.js            # /start deep link, /admin routing, commands, onboarding, free-text routing
    callback_query.js     # inline button actions, admin callbacks; one callback_data parser
  tasks/
    cleanup.js            # retention sweep, scheduled
    operatorProvision.js  # idempotent building/apartment creation
    operatorInvite.js     # idempotent issue/reissue apartment invitations
    operatorPlan.js       # store apartment plan blob from a Telegram photo
    operatorOrganizer.js  # configure the organizer's Telegram user ID and username
    operatorRevoke.js     # organizer revokes a member or removes an alias
    operatorAlias.js      # organizer lists and CRUDs aliases
    operatorRecover.js    # organizer-issued replacement invitation
    operatorWipe.js       # destructive isolated-test-bot storage reset
  lib/
    domain/               # pure: no sdk imports
      state.js            # awaiting state ids, package state transitions
      callbacks.js        # parse/format callback_data (area:action:id)
      normalize.js        # alias normalization (case, spaces, German diacritics)
      i18n.js             # six-language translation table keyed by screen id
      address-label.js    # per-language apartment label resolution with fallback
      format.js           # copy builders, time formatting (Europe/Berlin)
      validate.js         # UI_SPEC input bounds and invariants
      search.js           # substring alias search, max 5, duplicate-name flat rule
      onboarding.js       # token/consent/name/flat validations
      packages.js         # package creation/pickup decisions
      auth.js             # pure membership/package/alias predicates
      admin.js            # organizer gate, English admin screens, and input parsers
    store/                # adapters over sdk/db
      members.js          # active membership, language, pause/resume
      account.js          # member leave/deletion and last-member cleanup
      onboarding.js       # pending invitation state + awaiting text states (state_entries)
      adminState.js       # organizer admin wizard state (state_entries)
      state.js            # expiring database-backed transient state
      notices.js          # tracked status notice message ids (state_entries)
      searchContext.js    # short-lived search result context for duplicate-name flat
      households.js
      aliases.js          # auto-published aliases; member-backed non-deletable
      pickup.js           # pickup times and note
      consents.js         # consent timestamp/policy version; unlink on delete
      invitations.js
      redemption.js       # atomic invitation consumption + member + own alias
      packages.js         # package CRUD, conditional pickup, household history
      plans.js
    auth.js               # requireMember / requirePackageAccess
    adminFlow.js          # organizer-only /admin routing and wizard flows
    operator/             # shared operator services for CLI tasks and Telegram admin
    tokens.js             # generate + digest invitation tokens
    ratelimit.js          # cache.incr based limits
    dedupe.js             # state_entries based update de-duplication
    config.js             # privacy policy URL + consent policy version (placeholder config)
    log.js                # redaction + structured console output
    telegram.js           # api wrapper: send/edit/photo + error classification
```

### Deep-module interfaces (selected)

Each module hides its queries and invariants behind a small surface. Callers pass primitives, not ORM builders.

- `auth.requireMember(telegramUserId, { buildingId }) -> { ok: true, member } | { ok: false, reason }`
  Loads an active member scoped to the building; returns language, household, private chat, pause status. Rejects unknown, revoked, wrong building.
- `auth.requirePackageAccess(telegramUserId, packageId, { as: 'holder' | 'recipient' }) -> { ok: true, member, package } | { ok: false, reason }`
  Verifies active membership, package building/scope, and the requested side in one call. Used by every callback that touches a package. Only the recipient side may mark picked up.
- `invitations.redeem(token, telegramUserId, privateChatId, lang, displayName) -> { ok, memberId, householdId } | RedeemError`
  Validates digest, expiry, revocation, unconsumed state, household eligibility, account conflict, and recorded consent; consumes the invitation in one conditional write; creates the member and the member's own non-deletable, auto-published alias idempotently (adopting an existing non-Telegram alias with the same normalized name inside the target household; rejecting a normalized name already used elsewhere in the apartment); returns no household details on failure.
- `aliases.listForHousehold(householdId) -> Alias[]`
  Lists member-backed and non-member aliases. `aliases.add(householdId, label)` adds a non-Telegram alias and rejects duplicate normalized names in the household's apartment; `aliases.rename(householdId, aliasId, label)` renames any household alias with the same apartment-wide uniqueness check; `aliases.remove(householdId, aliasId)` rejects aliases with `member_id` set.
- `packages.create(member, recipientAliasId) -> package`
  Resolves the selected alias to an active household in the same building, rejects self-report and inactive households, persists the package (`waiting`) with a recipient-label snapshot, then sends notifications directly to every active, unpaused recipient member. Never creates a notification job.
- `packages.markPickedUp(member, packageId) -> { package, changed }`
  Applies `waiting -> picked_up` only for an active member of the recipient household via a conditional update; repeated or stale callbacks are no-ops. Never lets the holder side mark picked up.
- `pickup.get(householdId) -> { times, note }`
  Reads pickup times/note; `setTimes`, `setNote`, `removeNote` update the household record. Shown to the other household only after a package connects them.
- `consents.record(telegramUserId, policyVersion, now) -> consentRecord`
  Records agreement timestamp and policy version before creating a member. `unlinkTelegramUser` clears the link on account deletion.
- `search.aliases(buildingId, query, excludeHouseholdId, limit) -> matches[]`
  Substring match over active aliases of active households, diacritic-folded, minimum 2 characters, capped at 5; returns flat only when duplicate displayed names need disambiguation.

## 4. Data model

`tgcloud/schema.js`, Drizzle-like DSL. No foreign keys; relationships are plain integer columns. All timestamps are UTC unix seconds (`integer(..., { mode: 'timestamp' })`). Telegram identifiers are 64-bit-safe integers, not `text`.

| Table | Key columns | Constraints / indexes |
|---|---|---|
| `buildings` | `id`, `provisioning_key`, `status`, `created_at` | unique `(provisioning_key)` |
| `apartments` | `id`, `building_id`, `provisioning_key`, `floor`, `address_label`, `address_labels` (json, nullable per-language overrides), `plan_blob` (blob, nullable), `plan_file_id` (text, nullable cache), `status`, `created_at` | index `(building_id, status)`; unique `(building_id, provisioning_key)` |
| `households` | `id`, `building_id`, `apartment_id`, `status`, `disambiguator` (nullable), `inactive_at` (nullable, set on deactivation), `created_at` | index `(building_id, status)`, `(apartment_id)` |
| `pickup_preferences` | `id`, `household_id`, `times_text`, `note_text`, `updated_at` | unique `(household_id)` |
| `operator_settings` | `id`, `organizer_contact`, `organizer_telegram_username` nullable, `organizer_telegram_user_id` nullable, `updated_at` | single row `id=1`; `owner_telegram_user_id` is deprecated |
| `support_settings` | `id`, `group_chat_id` nullable, `updated_at` | single row `id=1`; organizer-only group chat ID, no invite link |
| `support_threads` | `id`, `member_id`, `household_id`, `building_id`, `telegram_user_id`, `private_chat_id`, `language`, `status`, `group_chat_id`, `group_message_id` nullable, `group_thread_id` nullable, `created_at`, `updated_at`, `closed_at`, `closed_reason` | index `(status)`, `(member_id)`, `(group_chat_id, group_thread_id)`; no message body or photo bytes (messages live in `support_messages`) |
| `support_group_messages` | `id`, `thread_id`, `group_chat_id`, `group_message_id`, `created_at` | index `(thread_id)`; unique `(group_chat_id, group_message_id)`; routes organizer replies to the ticket |
| `support_messages` | `id`, `thread_id`, `author_role`, `kind`, `text` nullable, `photo_file_id` nullable, `created_at` | index `(thread_id, id)`; stores delivered conversation content, no image bytes |
| `provisioning_drafts` | `id`, `telegram_user_id`, `building_key`, `apartments` (json), `updated_at` | unique `(telegram_user_id)`; durable admin provisioning draft until confirmed or discarded |
| `delivery_aliases` | `id`, `household_id`, `apartment_id`, `member_id` (nullable), `display_label`, `normalized_search_label`, `created_at` | index `(household_id)`, `(normalized_search_label)`; unique `(apartment_id, normalized_search_label)`; unique `(member_id) WHERE member_id IS NOT NULL` |
| `members` | `id`, `telegram_user_id`, `private_chat_id`, `household_id`, `building_id`, `status`, `language`, `notifications_paused_at` (nullable), `joined_at`, `revoked_at`, `consumed_invitation_id` | partial unique `(telegram_user_id, building_id) WHERE status='active'`; unique `(consumed_invitation_id)` |
| `consent_records` | `id`, `telegram_user_id` (nullable, unlinked on account deletion), `policy_version`, `consented_at` | index `(telegram_user_id)` |
| `invitations` | `id`, `household_id`, `apartment_id`, `request_id`, `token_digest`, `purpose`, `issuer_member_id`, `expires_at`, `consumed_at`, `revoked_at`, `created_at` | unique `(token_digest)`; unique `(household_id, request_id)`; unique `(apartment_id, request_id)`; unique `(household_id) WHERE purpose='bootstrap' AND consumed_at IS NULL AND revoked_at IS NULL`; index `(household_id, consumed_at)` |
| `packages` | `id`, `building_id`, `holding_household_id`, `recipient_household_id`, `recipient_alias_id`, `recipient_label`, `status`, `created_at`, `picked_up_at` (nullable), `cancelled_at` (nullable) | index `(building_id, status)`, `(holding_household_id)`, `(recipient_household_id)` |
| `package_notifications` | `id`, `package_id`, `chat_id`, `message_id`, `created_at` | index `(package_id)`; tracks waiting-notification messages for deletion |
| `state_entries` | `id`, `state_key` (unique), `value` (json), `expires_at` | index `(expires_at)`; short-lived onboarding, awaiting, search, notice-tracking, admin wizard step, and update-dedupe state |
| `security_log` | `id`, `event`, `subject_hash`, `created_at` | index `(created_at)`; no raw tokens, aliases or payloads |

Notes:
- There is no `delivery_aliases.visibility`: all active household aliases are searchable automatically (ADR-0024). Aliases carry `apartment_id`, and normalized alias names are unique across all households in an apartment (ADR-0027). Member-backed aliases have `member_id` set, are created with the member, can be renamed, and cannot be removed while the member is active; non-Telegram occupant and organization aliases have `member_id` null and are removable.
- All household members are peers; there is no owner column. Pause is per member (`notifications_paused_at`) and hides only that member's own alias from search while pausing notifications to that member.
- `members.building_id` is denormalized from the household to make the one-active-household-per-account-per-building partial unique index possible. It is written from the household at membership creation and never trusted from client input.
- `households.disambiguator` holds the consented floor/label context shown only when needed to distinguish matches; the UI flat resolves the apartment's `address_labels` entry for the viewer's language, falling back to `address_label`. Multiple households may share an apartment, and operator invitations create pending placeholder households that are cleaned up if abandoned.
- `packages` has no count, message thread, or notification-job rows. Status is `waiting`, `picked_up`, or `cancelled` (holder cancel or household deactivation); `picked_up_at`/`cancelled_at` record the terminal timestamps. Picked-up and cancelled packages are kept as household history until the holding or recipient household is deleted. `recipient_label` snapshots the selected alias for stable display after rename/delete.
- `package_notifications` stores the Telegram chat and message ids of each sent waiting notification so cancel, reassign, pickup, and household deactivation can delete stale messages; cleanup removes rows whose package is missing or no longer `waiting` (ADR-0038). Tracking and deletion failures are redacted/best-effort and fall back to the neutral no-longer-waiting notice where applicable.
- `consent_records` holds only the consent timestamp, policy version, and Telegram ID link; account deletion clears the Telegram ID (unlinks the record) while preserving the consent evidence. The verified invitation context is held in short-lived state before consent so the callback can resume onboarding.
- `privacy_policy_settings` stores the hosted privacy notice URL outside the public source repository. `operatorPolicyUrl` sets it; onboarding refuses to save temporary invitation state when the setting is missing.
- `operator_settings` stores the organizer contact, the organizer Telegram username, and the organizer's Telegram user ID outside the public source repository. `operatorContact` sets the contact; `operatorOrganizer` sets the organizer Telegram user ID and/or username while leaving omitted settings unchanged; `operatorSettings` prints the privacy URL, organizer contact, organizer username, and organizer user ID. `operatorInvite` falls back to the stored privacy URL and contact when its input omits them and fails closed if the privacy URL, contact, or organizer username is unset. The configured organizer alone can send a plan photo to the bot to receive its selected Telegram `fileId`; the handler stores nothing and logs no file ID. ADR-0036 renamed the old `owner_telegram_user_id` column to `organizer_telegram_user_id`; the old column stays deprecated until a reviewed migration drops it.
- `notification_jobs`, `report_messages`, and `parcel_reports` are removed. The current implemented schema predates ADR-0024; a reviewed migration must drop those tables, drop `delivery_aliases.visibility`, replace `pickup_preferences.availability_text` with `times_text`/`note_text`, add consent/pause/package fields, and create `packages`/`consent_records`. ADR-0027 also removes `households.mailbox_key`, adds `apartment_id` to delivery aliases and invitations, and adds the apartment-wide alias and invitation uniqueness indexes.
- Plan blobs are the source of truth; `plan_file_id` is only a cache to speed resends and may be null.
- Plan data remains null during provisioning and is attached only by the plan-image flow.
- Provisioning retries ignore lifecycle-controlled fields such as status, disambiguator, and plan data.
- Invitation request IDs are non-secret idempotency keys, not bearer credentials.

## 5. Key flows

### 5.1 Bootstrap, invitation redemption, and onboarding

1. `operatorProvision` uses stable building and apartment keys. Identical retries no-op; conflicting immutable data fails, except that optional per-language `address_labels` may be added or replaced by re-provisioning (omitting them leaves stored labels unchanged). Buildings and apartments start active. Apartments carry `address_label` (canonical fallback and printed-invitation flat), optional `address_labels` overrides, and `floor`; households are created by invitations (ADR-0027).
2. `operatorInvite` uses a per-apartment request ID. Each issued invitation creates a pending placeholder household in the target apartment and inserts a fresh 16-byte base64url token; accepting it activates that household. Ordinary retries never reissue; if an open invitation exists a new request without replacement returns `already_issued`. Explicit replacement revokes open apartment bootstrap invitations, removes their pending households, and issues a fresh link. Only `sha256(token)` is stored; raw tokens appear only in local marked printable stdout, never in structured logs. Households per apartment are capped at 20 and per building at 500.
3. `/start <token>` in private chat: validate digest, expiry, revocation, unconsumed state, household eligibility, and account conflict without writing membership or consent rows. Hold the verified invitation context in a short-lived `state_entries` row with TTL so the consent callback can resume it and cleanup/`operatorWipe` can clear it. Preselect language from Telegram, fall back to German. Show the `consent` screen. Invalid, expired, revoked, reused, or missing tokens all show the same neutral message and never reveal household data.
4. The verified invitation context is already held in short-lived state before consent (step 3). On agreement, record the consent timestamp and policy version, move that context into the member's `name` awaiting state, and show the name screen. If the user abandons before completing onboarding, no member row exists; the consent record may remain.
5. On the `name` screen, consume the invitation atomically and create the active member plus the member's own non-deletable, auto-published alias:
   - `cache.add('redeem:'+digest, 1, { ttl: 30 })` acts as a short lock and throttles bursts; failure returns a neutral retry message.
   - Consume with one conditional update: `UPDATE invitations SET consumed_at=now WHERE token_digest=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>now RETURNING *`.
   - Insert the member with `consumed_invitation_id` unique. If the target household already has a non-Telegram alias with the same normalized name, atomically claim it as the member-backed alias; if the normalized name is used elsewhere in the apartment, reject with `duplicate_alias`, delete the provisional member, and release the invitation so onboarding can retry the name; otherwise insert the member-backed alias. If a step conflicts or fails, compensate by clearing `consumed_at` only when no member references the invitation, restoring an adopted alias if needed; otherwise treat as already redeemed.
6. Show `flat_confirm` prefilled with the invitation apartment's address label in the member's language (`address_labels` when present, otherwise `address_label`). When the apartment has a plan, send it as the photo with the confirmation text, plan-purpose note, and organizer Telegram handle when configured (falling back to the stored contact); otherwise send the text fallback. Both variants offer a Back button that returns to the name prompt to update the member's alias through the same uniqueness rules and alias-change notification. Confirming writes nothing: text screens are edited to `main_menu`, while photo screens delete the photo and send a fresh text `main_menu`. No separate flat field is stored.
7. Members manage non-Telegram aliases from the household screen; names are unique per apartment on normalized labels, every alias is searchable immediately, and changes notify the other active members. Duplicate add/rename attempts keep the input state active. Pickup times and note are set later from the pickup screen. Unregistered households are never enumerable.
8. Duplicate updates are filtered by `dedupe` (`state_entries` key `upd:<update_id>` with a 24-hour expiry, failing open on database error), and every step is idempotent.

### 5.2 Delegated invitations

An active member issues a 48-hour single-use invitation for another Telegram occupant of the same household. Same token and redemption path, `purpose='delegated'`, `issuer_member_id` set; accepting joins the inviter's household automatically. Existing members are notified. The bootstrap token is never reused. Only the organizer revokes another member or removes an alias. The new Telegram member also receives their own non-deletable alias on redemption unless the household alias is adopted.

### 5.3 Searching and reporting a package

1. Holder chooses `📦 I received a package` and types at least 2 characters. Search auto-published aliases of active households in the same building: case-insensitive substring with diacritic folding, excluding the caller's own household, capped at 5 results. Show `· flat {flat}` only when displayed names collide; `{flat}` is the apartment's address label in the searcher's language (`address_labels` when present, otherwise `address_label`).
2. On selection, re-check holder is active and recipient household is active in the same building; reject self-report. Resolve the selected alias to its recipient household; if no active recipient household can be reached, use the offline fallback and reveal no member counts or identities.
3. Persist `packages` first with holding household, recipient household, selected alias and label snapshot, status `waiting`, created time. There is no count, reject/cancel draft, message thread, or notification job.
4. Send the notification directly to the selected member when the alias belongs to a Telegram account, otherwise to every active, unpaused member of the recipient household. Notification includes the selected recipient alias, the holding household's primary label (or localized flat fallback) and flat, both resolved in each recipient member's language from `address_labels` with `address_label` fallback, and the `Picked up` / `Packages for me` buttons. When the holding apartment has a plan, send the notification as a photo message with the plan image and the notification text as its caption; fall back to text with a `View floor plan` button if photo delivery fails. Never include the sender identity, carrier, tracking number, or contents.
5. Show the `sent` confirmation screen without recipient pickup info, and include the holding household's pickup times and optional note in the recipient notification; leave out blocks that are unset and never fabricate a time. Pickup info is never shown in directory search.
6. Telegram send failures are logged redacted and do not roll back the package; there are no retry states or outbox jobs. The sender's screen follows the UI copy from `UI_SPEC.md`.

### 5.4 Pickup acknowledgement

`pkg:mine` lists `waiting` packages for the caller's household, showing the holding household's primary alias (or localized flat fallback), its flat in the viewer's language, and the received time in Europe/Berlin. When the holding apartment has a plan, each waiting package also offers `pkg:plan:<package_id>`, which replaces the invoking screen with the holding apartment's plan photo, captioned with its address label in the viewer's language (`address_labels` when present, otherwise `address_label`) and carrying a Back button (`pkg:planback`) that deletes the photo and sends a fresh `pkg:mine` screen. Any active member of the recipient household may press `pkg:picked:<package_id>`:

- Verify active membership and recipient-household scope; reject holder-side callbacks.
- Apply one conditional update `UPDATE packages SET status='picked_up', picked_up_at=now WHERE id=? AND status='waiting' AND recipient_household_id=?` returning the row; repeated or stale callbacks are harmless.
- Delete the message that carried the button (text or photo) and answer the callback with a detailed pickup toast; if deletion fails, edit the message to the detailed confirmation with a Menu button. Pickup from `pkg:mine` refreshes that screen and shows the toast without deleting it. Other active members may have their own notification copy; stale buttons there revalidate server-side, delete that stale copy, and show the same toast.
- On the first successful pickup, every active unpaused member of the holding household is notified directly with the package's recipient alias. There is no reject or cancel user action. Waiting packages do not auto-expire; the MVP sends no reminders. Picked-up and cancelled packages are retained until their household is deleted.

### 5.5 Package history

`pkg:held:<page>` lists waiting packages held by the caller's household, newest first, 10 per page. Any active holding-household member can reassign or cancel them; stale callbacks revalidate package status and only waiting packages change. Reassignment reuses the alias search with the target package stored in the search state. Both reassign and cancel attempt to delete original recipient notification messages tracked in `package_notifications` and fall back to the neutral no-longer-waiting notice when deletion fails or no reference exists. `hist:open` shows a chooser with received and held-for-others lists. `hist:received:<page>` lists `picked_up` packages where the caller's household is the recipient household, newest `picked_up_at` first; `hist:held:<page>` lists `picked_up` packages where the caller's household is the holding household. Lists are household-scoped, show 10 per page, and revalidate active membership on every callback. Received entries resolve the holding household's primary alias with the apartment flat as fallback when the household is inactive; held entries use the package's `recipient_label` snapshot. `cancelled` packages and waiting packages are not shown in history.

### 5.6 Help and support tickets

Active members use `/help` or the main-menu `🆘 Help` button. Support fails closed when `support_settings.group_chat_id` is unset. The organizer creates a private group containing only themselves and the bot and sends `/support_group` there; the bot verifies the sender's numeric organizer ID, an active organizer membership, and `getChatMemberCount === 2` (organizer + bot, with the bot as group admin so Telegram counts it), then stores the chat ID. No resident joins or links to the group.

A resident sends text or one photo with optional caption from the `support_new` awaiting state. The bot verifies the support group still has only the organizer and the bot, creates a `support_threads` row, and checks whether the group is a forum. In a forum it creates a topic named from the resident's name and flat, posts the request there with `message_thread_id`, and stores the topic id; in a plain group it posts directly. The named request (name, flat, text, optional Telegram `file_id`) carries a Close button, and the bot's group message id is mapped in `support_group_messages`. Topic creation failure fails the ticket closed and notifies the organizer privately. Resident follow-ups post under the same ticket, in the same topic when present, and add another mapping. Only the organizer's messages in the ticket topic or Telegram replies to a mapped bot message (text or one photo with optional caption) are relayed to the resident's private chat with Reply and Close buttons. A member count other than 2, or an inactive organizer, pauses delivery and notifies the organizer privately.

Delivered resident and organizer messages are stored in `support_messages` (author role, kind `text` or `photo`, text or caption, optional Telegram photo file id, timestamp) only after the group post or private relay succeeds; failed deliveries store nothing. Image bytes are never stored and logs never include content or file ids. Help lists the member's requests with status and date, 5 per page; opening one shows a chronological transcript paginated 5 messages per page, with Reply and Close for open requests and read-only history for closed requests. Legacy threads with no stored messages show an empty-history notice. Closed requests are not reopened.

Either the resident or organizer can close a ticket. Inactivity auto-closes tickets after 7 days, account deletion or revocation closes them, and cleanup deletes closed ticket metadata, their stored conversation content, and group-message mappings 90 days after closure.

### 5.7 Pause, departure, deletion, and recovery

- Pause sets `members.notifications_paused_at`; notifications to that member stop and that member's own alias is hidden from search. Other household members, aliases, and packages are unaffected. Resume clears the value and restores both.
- Delete/leave removes the member and their alias, notifies remaining active household members, and unlinks the consent record's Telegram ID. If it was the last member, deactivate the household, revoke unused delegated invitations, remove all household aliases, and cancel waiting packages (`status='cancelled'`) with holders notified. Picked-up packages remain under retention.
- Conflicting claims are resolved offline by the organizer. Recovery: an existing member issues a delegated invitation; if none remain, the organizer issues a fresh apartment invitation to create a new household there. The bot never transfers a household by name or old token.
- Organizer revocation/alias removal runs as an idempotent CLI task keyed by building, apartment, alias, and an optional Telegram user ID. A member-backed alias revokes that member (invalidating access, removing the alias, revoking unused delegated invitations they issued, notifying remaining active household members, and deactivating the household if last). A non-Telegram alias is deleted directly and remaining active household members are notified.
- Administrative changes remain idempotent CLI tasks guarded by the organizer token.

### 5.8 Retention

A UTC schedule runs `tasks/cleanup.js` (e.g. hourly). It keeps picked-up and cancelled packages as household history until their household is deleted, deletes invitations after 90 days, redacted security logs after 90 days, expired `state_entries`, abandoned pending households with no open invitation, and sweeps orphans including `package_notifications` for terminal or missing packages. Stored support messages are deleted when their thread is missing or when the thread is closed past the 90-day cutoff, together with closed thread metadata. Waiting packages are kept while open. Consent records are retained with policy version and timestamp; account deletion removes their Telegram ID link. There are no notification jobs to retain. Cleanup computes Europe/Berlin time only for display, not for retention arithmetic.

## 6. Authorization model

- Default deny. Only private-chat updates are processed, except the organizer-only support group. Group/supergroup updates are ignored unless the chat ID matches `support_settings.group_chat_id`; support group binding and replies additionally require the organizer's numeric Telegram user ID, and every ticket post re-checks that the group has exactly 2 members and that the organizer is still an active member.
- Trust the Telegram user identity because the platform authenticated the update, never because of a display name or user-supplied field.
- On every command and callback: load active membership server-side and verify building, household and resource scope. Callback payloads are untrusted identifiers, not permissions; parse and format `area:action:id` in one module.
- Directory search returns active aliases of active households in the caller's building, excludes the caller's own household, requires at least 2 characters, caps at 5 results, and shows flat only for duplicate displayed names. Each Telegram member's own alias is non-deletable; non-member aliases are removable.
- Package reads/writes are limited to active members of the holding or recipient household. Only recipient-household active members may mark a package picked up; the holder cannot do so. Household history is readable only by active members of the household on the relevant received or held side. No package exists outside the two households.
- Apartment address and floor are readable only by active members of the building. A floor plan is readable only by the recipient household in package context (shown inline in the package notification photo, or via the `pkg:plan:<id>` callback from the notification fallback or `Packages for me`, showing the holding apartment's plan with its localized address-label caption and a Back button), never in search results or logs.
- Pickup times and note are readable only by the recipient household in an existing package relationship (holder info in the recipient notification); the holder does not see the recipient's pickup info. Never in directory lookup and never by unrelated or departed members.
- Notifications are sent directly only to active recipient-household members, excluding paused members, after the package is persisted; re-check membership before sending. There is no queued job that can leak to departed members.
- Plain status notices (picked up, cancelled, household join/leave/revoke, alias change) are sent directly and their message ids are tracked in `state_entries` under `notice:<telegram_user_id>` with a 48-hour TTL. On the recipient's next private message or callback, tracked ids are best-effort deleted before showing the next screen; deletion failures are logged and ignored. Package waiting notifications are tracked in `package_notifications` and deleted on pickup, holder cancel/reassign, and household-deactivation cancellation, best-effort with fallback notices where applicable (ADR-0038).
- Onboarding stores nothing before consent, validates the invitation without revealing household data, and records consent timestamp/policy version on agreement.
- Non-destructive operator actions are available through the organizer-only `/admin` private Telegram surface and the idempotent CLI tasks, authorized by the numeric organizer Telegram user ID and re-checked on every admin callback, text, and photo; the destructive `operatorWipe` task stays CLI-only.

## 7. Threat model

| # | Threat | Vector | Impact | Mitigation | Residual risk |
|---|---|---|---|---|---|
| T1 | Invitation guessing | Brute-force deep links | Unauthorized membership | 128-bit CSPRNG token; digest-only storage; generic errors; `cache.incr` redemption rate limit | Theoretically negligible guess probability |
| T2 | Invitation replay / reuse | Re-shared or duplicated link | Extra membership | Single-use atomic consume; unique `consumed_invitation_id`; idempotent redemption | A copied unread invitation can still be redeemed once by whoever has it |
| T3 | Invitation theft / misdelivery | Photographed invitation, wrong door | Household takeover | Sealed invitations per apartment; expiry; revocation; member notification on join; organizer recovery | Physical distribution trust is a stated limit |
| T4 | Concurrent redemption | Two updates race | Double membership / corruption | Single-statement conditional update + unique constraint; `cache.add` lock; compensating cleanup | None expected if constraints verified |
| T5 | Unauthorized takeover | Typing a household name | Account hijack | No name-based claim; peer/organizer recovery only; members notified; no owner role | Organizer must resolve conflicting claims offline |
| T6 | Duplicate / similar names | Aliases collide | Wrong recipient package | Normalized alias names unique per apartment; substring search without silent merging; flat (apartment `address_label`) only when displayed names collide across apartments; ambiguity → offline fallback, never broadcast | Human misselection remains possible |
| T7 | Malicious / spam packages | Repeat false packages | Noise, harassment | Per-member `cache.incr` limits; no broadcast; organizer revocation | Proportional, not identity surveillance |
| T8 | Former resident retains access | Stale membership | Privacy breach | Immediate revocation; direct sends re-check membership; no queued jobs | Data already received cannot be recalled |
| T9 | Cross-household access | Forged callback IDs | Data leak | Server-side scope checks on every call; opaque numeric IDs; wrong building denied | None expected |
| T10 | Stale callbacks | Old button pressed later | State corruption | Re-validate state and authorization; conditional `waiting -> picked_up` update; repeated callbacks harmless | None expected |
| T11 | Replayed updates | Telegram retry / duplicate delivery | Duplicate packages or messages | `dedupe` by `update_id`; unique constraints; idempotent transitions | Dedupe TTL window (24h) is finite |
| T12 | Leaked tokens / logs | Committed secrets, verbose logs | Impersonation, privacy | `.tgcloud/` git-ignored; digest-only tokens; redacted structured logs; no raw payloads/aliases/plan refs | Infrastructure operators retain privileged access |
| T13 | Notification send failure | Blocked bot, 429, crash, network | Missed notice; duplicate or missing message | Persist package before direct send; re-check membership; redacted failure logs; package remains source of truth; no retry outbox (ADR-0024) | Higher than a durable outbox: a transient failure can leave the recipient unnotified; ambiguous response can duplicate a message |
| T14 | Plan image exposure | Unauthorized fetch, log leak | Privacy | Blob in DB; authorized members only; no public URL; never logged | Building members can screenshot plans |
| T15 | Enumeration | Probing errors/search | Household discovery | Generic errors; all active household aliases searchable only within building; minimum 2 chars; max 5 results; rate limits | Active household aliases are visible to building members by design; an authenticated member can probe substrings |
| T16 | Data loss | No backups | Loss of pilot data | Accepted and documented; re-provision path | Unrecoverable loss remains possible |
| T17 | Platform trust | Telegram / runtime access | Metadata exposure | Stated in privacy notice; not sold as E2E or anonymous | Trust in Telegram and organizer remains |
| T18 | Organizer Telegram account compromise | Stolen organizer session or device | Operator capabilities, invitation token exposure | Numeric organizer gate re-checked on every update; Telegram account security; invitation tokens exist in organizer chat history | Accepted for single-organizer pilot; Telegram account security and organizer chat history are trusted |
| T19 | Support content exposure to non-organizers | Extra member added to support group | Resident support text/photo seen by an unintended person | Bot verifies the group has exactly 2 members and the organizer is active before binding and before every ticket/relay; no invite link is created or shared; support conversation content is stored in the application database for 90 days after close, only for the owning member's transcript, never logged, and deleted by cleanup; replies from non-organizers ignored | A person already in the group at the moment before a ticket post can see it until the next check; organizer must keep the group limited to themselves and the bot; Telegram chat copies remain as before |

## 8. Testing strategy

Seams, from highest to lowest:

1. **End-to-end handler checks** via `npx tgcloud run handlers/message|callback_query '<payload>'` against an isolated test bot and synthetic fixtures. This exercises onboarding, consent/name/flat, callback parsing, search, package creation, pickup, alias/pickup CRUD, pause/delete, authorization, storage, and replies at the platform seam.
2. **Task checks** via `npx tgcloud run tasks/cleanup|operator*` with synthetic input and a throwaway database. Verify retention arithmetic, orphan sweeps, and operator idempotency. There is no notify task.
3. **Pure domain unit tests** with Node's built-in `node:test` for `lib/domain/*` (callback parsing, search/normalization, i18n, formatting, validation, package transitions, onboarding rules). These import no SDK, so they run locally without the platform.
4. **Concurrency checks** for invitation redemption and package pickup: run the conditional statements against a test database and assert that only one of two competing operations wins or that repeated pickup is idempotent.

Rules: test external behaviour, not implementation; use only synthetic data; never place real tokens, neighbour data, or plan references in fixtures, logs, or the repository. `tgcloud run` does not verify platform auth, so authorization tests must also assert the code's own checks, not rely on the harness. Notification tests must assert direct-send failure handling and that the package survives.

## 9. Deployment and rollback

- `.tgcloud/` is git-ignored and belongs to the local development/test bot. The production bot token is stored only in the GitHub `production` environment secret `TGCLOUD_TOKEN`; do not keep it in a local checkout.
- Local/test deploy: `npx tgcloud push` (atomic code + schedules), then `npx tgcloud migrate` for reviewed schema changes. Production deploys from the `production` branch through `.github/workflows/deploy-production.yml`: environment approval gates `tgcloud fetch`, `push`, `migrate --dry-run`, and `migrate --safe`. The environment restricts deployments to `production` and requires a reviewer; `push` never changes data. On an existing database, the ADR-0027 migration requires wiping resident data with `operatorWipe '{ "keepSettings": true }'` before dropping `households.mailbox_key` and adding required `apartment_id` columns.
- Rollback: redeploy the previous revision with `push`; if a migration shipped, apply a forward-fix migration. There are no down migrations.
- Keep `tgcloud.jsonc` schedules under version control; removing a schedule requires `"schedules": {}` or the block, not deleting the key.
- The current schema predates ADR-0024. Align it through a reviewed migration: drop `parcel_reports`, `report_messages`, and `notification_jobs`; remove `delivery_aliases.visibility`; replace pickup `availability_text` with `times_text` and `note_text`; add `consent_records` and `packages` plus member pause and alias ownership fields. Review destructive changes with `migrate --dry-run`; no foreign keys.
- Pilot first with synthetic households on a test bot, then a small voluntary real-building cohort. Never distribute invitations or upload real neighbour data as part of coding or automated testing.

## 10. Open spikes and decisions still owed

- Verify CSPRNG availability in the isolate and pick the token generation call.
- Verify the per-run task-enqueue cap and database conditional-write semantics under concurrency.
- Confirm Telegram's current photo-size set for plan storage and pick the stored size.
- Operator/legal: GDPR basis, consent policy versions, privacy-notice and terms wording, imprint/contact, deletion requests, hosting-region assessment.
- Product polish/open questions in `UI_SPEC.md`: unpicked package reminders/expiry, notification send-failure copy, rate-limit numbers.
- Engineering: write and execute the UI-alignment schema migration and screen tickets from `UI_SPEC.md`.
