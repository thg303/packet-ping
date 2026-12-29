# PaketPing — Product and Engineering Brief

Status: discovery grilling complete; decisions are recorded in `CONTEXT.md` and `docs/adr/`. UI and hybrid product decisions aligned to `UI_SPEC.md` on 2026-12-19; see `docs/adr/0024-ui-spec-alignment.md`. Not yet an approved implementation contract.

## Instructions for the receiving AI agent

Use this document as the starting context for a grilling/discovery session (including a Grill Me with Docs workflow). Inspect the existing repository and its documentation if available. Ask one consequential question at a time, explain your recommended answer and trade-offs, and follow dependencies between decisions. Do not silently convert proposals into requirements. Record agreed terminology, decisions and invariants in the repository's documentation conventions; identify contradictions. Do not begin implementation until the core product, trust model, data lifecycle and deployment decisions are agreed. Never ask again for decisions explicitly settled below. If a library or platform capability is uncertain, consult its official documentation. Use synthetic data only in examples and tests.

## 1. Product intent

A private Telegram bot for residents of an apartment building. When a resident accepts a parcel addressed to another resident, they can notify the recipient quickly without exchanging phone numbers or joining a public group. The recipient can acknowledge collection. Initial pilot: one apartment building in Germany. Aim for a reporting flow that takes under ten seconds for a typical registered resident; validate this with actual use rather than treating it as a guaranteed SLA.

Pilot success criteria (4–6 weeks): at least 30% of households activated, at least 20 packages, at least 70% of packages picked up within 7 days, median package-to-notification under 10 seconds, zero cross-household authorization incidents, and the organizer able to issue and recover households without developer help.

### Confirmed decisions

- Telegram bot is the initial interface, implemented on Telegram Serverless (tgcloud) and deployed with the `tgcloud` CLI; no separate hosting or polling process. The UI is plain Telegram messages, inline keyboards, and typed replies per `UI_SPEC.md`.
- Apartment address data is stored separately from households; an apartment records its floor, `address_label` (canonical flat and optional per-language `address_labels` overrides shown to users in their language), and a floor-plan photo.
- Households can declare free-text pickup times and an optional pickup note, surfaced to the other household once a package exists.
- Operator apartment invitations are the initial verification method; onboarding follows `UI_SPEC.md`: validated token, consent, name, flat confirmation, then main menu.
- Membership is organized around households within apartments, not individual legal identities. An apartment may contain several households; a household may have several Telegram members and has no owner role; non-Telegram occupants and organizations are delivery aliases, and each Telegram member's own name is a non-deletable alias.
- All household aliases are searchable automatically within the building; there is no per-alias publish opt-in. Normalized alias names are unique within an apartment.
- A resident reports a package on behalf of their household to another household; the selected member receives a private notification when the alias belongs to a Telegram account, otherwise every active member of the recipient household does, with no durable notification-job outbox.
- A package has status `waiting`, `picked_up`, or `cancelled`; there is no parcel count or report message thread. A holding household may cancel or reassign a waiting package before pickup (ADR-0037); household deactivation/last-member deletion also cancels waiting packages with holders notified. Completed packages remain available to the household as received/held history and are not editable.
- The organizer already has a list of neighbors' names; possession of that list does not constitute consent to publish it or evidence of residency.

### Proposed scope (requires confirmation)

Private chat only; registration with consent/name/flat confirmation, apartment records with floor and plan, recipient alias search, package reporting, direct notifications, outstanding package list, recipient pickup times and note, pickup confirmation, member-level pause and delete/leave, and a controlled invitation/recovery workflow. German default, with English, Russian, Ukrainian, Turkish and Arabic interfaces; all user-facing strings translated with a German fallback, using the English `UI_SPEC.md` copy as source. Multiple active packages and multiple authorized Telegram accounts per household. No payment, courier integration, tracking numbers, parcel photographs, public group, AI, GPS, identity documents or standalone app in MVP. No reminders or auto-expiry in MVP. Multi-building support is a future possibility, not a launch requirement.

## 2. Domain language

- Building: membership and authorization boundary.
- Apartment: physical unit and address within a building; records its floor, address label, and a floor-plan photo. Persisted separately from households so address and plan data is not duplicated. Users see its address label as the flat.
- Floor plan: photograph of the apartment layout, used to help visitors locate the unit; stored as a Telegram file reference (file_id) or database blob because the runtime has no filesystem.
- Household: delivery and authorization unit belonging to one apartment; an apartment may contain several households. May contain several Telegram members, surnames, and delivery aliases. Not necessarily a family. Has no owner role.
- Pickup times: household-declared free-text preferred days and times, shown to the other household once a package connects them.
- Pickup note: optional free-text note from a household for the other household when a package connects them; removed with a dedicated action, not empty text.
- Delivery alias: searchable label (a Telegram member's own name, non-Telegram occupant, surname, or organization) visible to active members of the same building for routing packages; not a legal identity claim. All active household aliases are searchable; each Telegram member's own alias can be renamed but not removed while active.
- Member: Telegram user with active authorization for a household; a household may have several members.
- Consent record: timestamp and policy version recorded when a resident accepts the privacy policy; its Telegram ID link is removed when the account is deleted.
- Invitation: short-lived single-use bearer credential issued by the organizer for an apartment; accepting it creates a new household in that apartment.
- Package: a record that one household is holding a package for another, with a holding household, recipient household, selected recipient alias, status `waiting`, `picked_up`, or `cancelled`, and created time; not proof of actual delivery or ownership.
- Collection: recipient household's acknowledgement that a package was picked up; not a legally binding handover record; stored as status `picked_up`.

## 3. Trust model and limits

Zero trust here means no implicit authorization based on Telegram display names, a public QR code, physical presence, or past membership. Verify authentication, active membership, scope and resource-level permission on every operation. Invitation possession is a limited trust anchor; it does not prove legal identity, current residence or parcel ownership. The initial issuer and physical distributor are trusted to map invitations correctly. A stolen, copied or misdelivered invitation can be redeemed by the wrong person. Telegram (including its Serverless runtime and database) and the bot organizer remain trusted infrastructure; bot chats are not end-to-end encrypted. Open source and token hashing do not eliminate privileged access to Telegram-hosted data. Do not market the system as trustless or anonymous.

Threats to address: invitation guessing/replay/theft, concurrent redemption, unauthorized household takeover, duplicate names, malicious members sending false packages or spam, former residents retaining access, unauthorized cross-household/building access, stale inline buttons, duplicated or replayed updates, leaked bot or CLI tokens or logs, and notification send failures with no durable retry. Prefer proportional mitigations over identity surveillance.

## 4. Proposed user journeys

### 4.1 Bootstrap and apartment invitation

1. Organizer creates opaque apartment records (floor, address_label, optional plan reference) and issues one invitation per new household in an apartment. Accepting an operator invitation creates the household in that apartment; existing members invite additional members into their household. Prefer blank/unpublished household labels until occupants consent. If names are required for distribution, keep them offline where practical.
2. Generate a cryptographically random token (at least 128 bits entropy), store only its cryptographic digest, and encode the original in a Telegram start deep link, e.g. `https://t.me/<bot_username>?start=<opaque_token>`. Use URL-safe encoding compatible with Telegram's payload limits.
3. Print an individual sealed/folded invitation and place it for the correct apartment. Include purpose, operator contact, voluntary participation, privacy notice link, expiry and a short line listing the six available interface languages. Never print real secrets in shared logs or commit them to source control.
4. Resident opens the bot with `/start <token>`. Validate the token digest, expiry, revocation, unconsumed status, household eligibility, and account conflict. Keep the verified invitation context in temporary state linked to the Telegram user ID for up to 30 minutes so onboarding can resume after the consent callback. This state contains the token digest and household/apartment context, not the raw token. The physical invitation includes the privacy notice link before `/start`; the bot also shows the link on the consent screen. If no policy URL is configured, do not save the temporary state and show the unavailable message. Preselect the interface language from Telegram's language code, fall back to German, and let the member change it.
5. Before consent, no member account or consent record exists; the temporary invitation state from step 4 may exist. On agreement, record the consent timestamp and policy version and keep the verified invitation pending for onboarding. Collect the member's name (the screen from `UI_SPEC.md`), then consume the invitation and create the active member and that member's own non-deletable, auto-published alias, adopting an existing non-Telegram alias with the same normalized name inside the target household; a name already used elsewhere in the apartment is rejected and the invitation stays pending. Show the flat confirmation screen prefilled from the invitation's apartment address label in the member's language (`address_labels` when present, otherwise `address_label`); confirming finishes onboarding and shows the main menu. No separate flat field is stored. Keep redemption atomic with a single-statement conditional write or a unique constraint on the membership's consumed invitation, keep the sequence idempotent and recoverable, filter duplicate updates by update identifier, and do not expose household information on invalid tokens.
6. Any active member may add, edit, or remove non-Telegram delivery aliases from the household screen; changes notify the other active members, and the member attests consent for aliases naming non-Telegram occupants or organizations. Normalized alias names are unique across all households in an apartment. Every active household alias is searchable automatically; there is no publication opt-in. Pickup times and note are optional and edited from the pickup screen. Show the main menu. Unregistered households must not be enumerable.

### 4.2 Additional household members

An active household member can generate a 48-hour, single-use delegated invitation for another Telegram occupant of the same household; accepting it joins the inviter's household automatically. This is delegated authorization, not independent physical verification. Notify existing members of additions. Only the organizer may revoke another member, and the bot notifies remaining members of joins and leaves. Each Telegram member's own name is a non-deletable alias; non-Telegram occupants are represented as aliases, not members. Never reuse the bootstrap token. Recovery follows ADR 0010.

### 4.3 Apartment records and pickup information

Organizer provisions the building and each apartment: floor, canonical `address_label`, optional per-language `address_labels` overrides, and an optional floor-plan photo. Re-provisioning may update `address_labels` without modifying immutable key, floor, or `address_label`. Keep floor and plan on the apartment, not on the household, so shared or changing households reuse the same address data. Operator invitations create new households in an apartment, up to 20 per apartment and 500 per building. Upload plans through operator tooling or a bot upload flow and store a downscaled database blob (with an optional file_id cache) rather than a filesystem path or public URL; restrict access to authenticated members of the building.

Each household declares pickup times and an optional pickup note as separate free-text fields in local time (Europe/Berlin by default) and can edit them at any time; an empty field means unset. Surface them only to the recipient household once a package connects the two (holding-household info in the recipient notification); the holder does not see the recipient's pickup info. Never show pickup info in directory lookup and never to unrelated members. Treat values verbatim; never parse them into fabricated structure.

### 4.4 Reporting a package

User chooses “I received a package”, searches all auto-published active aliases in their building, and selects a recipient alias. Search is case-insensitive substring matching anywhere in the label with diacritic folding, requires at least 2 characters, returns at most 5 results, and never lists the searcher's own household. Show the flat only when multiple results share a displayed name; the flat is the apartment's address label in the searcher's language (`address_labels` when present, otherwise `address_label`). Never expose Telegram IDs, usernames, phone numbers or unregistered names. Reject self-reporting and inactive recipient households with the offline fallback (leave a note or speak to the recipient); do not store an unregistered recipient's name or create a shadow account, and never broadcast to several households when matches remain ambiguous.

On selection, persist a package record (holding household, recipient household, selected recipient alias, status `waiting`, created time), then send a private notification directly to the selected member when the alias belongs to a Telegram account, otherwise to every active member of the recipient household. Notification copy and buttons follow `UI_SPEC.md`: “📦 A package for {alias} is waiting at {holder} (flat {flat}).” with “Picked up” and “Packages for me”; when the holding apartment has a stored plan, send the notification as a photo message with the plan image and notification text as its caption, falling back to text with a floor-plan button only if photo delivery fails. The holder is shown by a household-level label, not the reporting member. Show the holding household's pickup times and note in the recipient notification without fabricating values; do not show the recipient's pickup times or note on the `sent` screen. There is no durable notification-job outbox and no retry state: send failures are logged without secrets or personal data, and the package record remains the source of truth. No parcel count, report messages, or report message thread exists.

### 4.5 Pickup acknowledgement and lifecycle

Recipient household members see waiting packages in the “Packages for me” screen and may mark a package `picked_up`; only an active member of the recipient household may do so, and the holding household cannot mark it on their behalf. The notification message is deleted and the callback shows a detailed pickup confirmation toast; if deletion fails, the message is edited to the detailed confirmation with a Menu button. Stale callbacks are revalidated server-side and remain harmless. On the first successful pickup, active unpaused members of the holding household are notified directly. Any active member of the holding household may list waiting packages they hold, reassign one to another active recipient alias, or cancel it with confirmation; reassignment and cancellation use conditional updates, notify the original recipients neutrally, and reassignment sends the new recipient the normal waiting notification. Completed history is immutable and there is no parcel count. Packages do not auto-expire and the MVP sends no reminders; waiting packages stay open. Active household members can open a household-level history screen showing completed (`picked_up`) packages the household received and packages it held for others, 10 per page, using the snapshotted recipient label for held entries. Picked-up packages are kept until the household is deleted. Household deactivation or last-member deletion cancels waiting packages (`cancelled`) and notifies holders.

### 4.6 Pause, departure, recovery and renewal

Pause and delete are member-level. Pausing stops notifications to that member and hides that member's own alias from search; resuming restores both, without affecting other household members or deleting data. Deleting an account leaves the household: remove the member and their alias, notify the remaining active members, and unlink the Telegram ID from the consent record. When the last member leaves, deactivate the household, revoke unused delegated invitations, remove all household aliases, and cancel waiting packages with holders notified. Revocation must invalidate active permissions and unused delegated invitations as appropriate. Never allow a new claim of an occupied household just by typing its name. Recovery: if the household still has a member, that member issues a delegated invitation to the replacement Telegram account; if no member remains, the organizer issues a fresh physical invitation. Conflicting claims are resolved by the organizer offline, existing members are notified, and the bot never transfers a household by name or by an old token. No periodic re-verification in the MVP; a yearly physical renewal was discussed but is not a confirmed requirement.

## 5. Data and lifecycle (conceptual model)

| Entity | Suggested fields |
|---|---|
| Building | id, provisioning_key, status, created_at |
| Apartment | id, building_id, provisioning_key, floor, address_label (canonical UI flat), address_labels nullable per-language JSON overrides, plan_blob nullable (downscaled image), plan_file_id nullable (cache), status, created_at |
| Household | id, building_id, apartment_id, status, optional consented disambiguator |
| PickupPreference | id, household_id, times_text, note_text, updated_at |
| DeliveryAlias | id, household_id, apartment_id, member_id nullable (set for a Telegram member's own non-deletable alias), display_label, normalized_search_label, created_at; normalized label unique per apartment |
| Member | id, telegram_user_id, private_chat_id, household_id, status, language, joined_at, revoked_at, consumed_invitation_id |
| ConsentRecord | id, telegram_user_id nullable (unlinked on account deletion), policy_version, consented_at |
| Invitation | id, household_id, apartment_id, request_id, token_digest, purpose, issuer_member_id nullable, expires_at, consumed_at, revoked_at, created_at |
| Package | id, building_id, holding_household_id, recipient_household_id, recipient_alias_id, status (`waiting`/`picked_up`/`cancelled`), created_at, picked_up_at, cancelled_at |
| PackageNotification | id, package_id, chat_id, message_id, created_at; tracks waiting-notification messages for best-effort deletion |

There is no per-alias visibility field; all active household aliases are searchable. There are no parcel-report, report-message, or notification-job tables.

Use opaque identifiers, uniqueness constraints for credentials, and explicit idempotent state transitions. Telegram Serverless runs SQLite with foreign keys off and rejects `.references()`/`foreignKey()`, so model relationships with plain columns and enforce referential integrity in application code (insert parents before children, delete children before parents, sweep orphans); multi-statement transactions are not documented, so design atomic transitions as single-statement conditional writes with unique constraints or idempotent compensating steps. Store apartment address, floor and plan reference once on the apartment and reference it from households; do not duplicate address data per household. Store plan images as a downscaled database blob (the source of truth) with an optional Telegram file_id cache for resends, serve them only to authorized building members, and never log raw file identifiers beyond authorized viewers. Treat Telegram identifiers as 64-bit-safe values. A Telegram account holds at most one active household membership per building; a household may have several members and no owner. Enforce this explicitly; never infer membership from a Telegram name. All timestamps UTC; display Europe/Berlin time or the chosen locale. Pickup times and note are free text in the building's local time; treat absent values as unset rather than a default, and never parse them into fabricated structure. Search normalization should handle case, spaces and German diacritics without silently merging distinct households.

Retention: keep picked-up or cancelled packages until the holding or recipient household is deleted after the 3-year inactive-household window; waiting packages are kept while open because there is no automatic expiry in the MVP; delete expired, consumed and revoked invitations after 90 days, abandoned pending households with no open invitation, and redacted security logs after 90 days. There are no notification jobs to retain; waiting-notification message references are removed when the package becomes terminal or is swept. Consent records keep timestamp and policy version; account deletion unlinks their Telegram ID. Never log raw update payloads, tokens, aliases, plan references or package contents. No platform backup, export or restore is documented; the pilot accepts the loss risk and keeps no off-platform copy of personal data. A database loss requires re-provisioning apartments and households, reprinting invitations and re-uploading plans. Define deletion semantics for account and household removal, including data belonging to other participants; last-member deletion cancels waiting packages with holders notified. Purge expired credentials and scheduled jobs. Legal/privacy requirements must be assessed for the actual operator and deployment; do not assume GDPR household exemption or that consent is the only possible legal basis.

## 6. Authorization invariants

- Default deny; private-chat updates only; trust Telegram user identity only because updates arrive through the platform's authenticated handler invocation, never from user-supplied data.
- On every command and callback, load active membership and verify building, household and resource scope server-side. Callback payloads are untrusted identifiers, not permissions.
- Only active members may search active aliases in their own building and create packages from their household. Search excludes the caller's own household, requires at least 2 characters, and caps results at 5.
- Only relevant active household members may read a package. Any active recipient household member may mark a waiting package picked up; the holder household cannot do so. A household's received and held history is readable only by its active members. Only active holding-household members may list, reassign, or cancel waiting packages they hold.
- No member may browse another household's unrelated history or membership details.
- Each Telegram member's own alias is non-deletable while the member is active; only non-Telegram aliases can be removed from the household screen, and normalized alias names are unique per apartment. There are no report messages or report message threads.
- An operator apartment invitation creates a new household when redeemed; a delegated invitation joins the inviter's household. The organizer may revoke by apartment, alias, and optional Telegram user ID, including removing a non-Telegram alias without a Telegram account.
- Apartment address, floor and plan are readable only by active members of the building; a holding apartment's floor plan is sent inline only to the recipient household's package notification or opened as a replacing plan screen from its fallback or `Packages for me` callback, and plan references never leak into logs.
- Pickup times and note are readable only by the recipient household in an existing package relationship: holding-household info in the recipient notification; the holder does not see the recipient's pickup info, and unrelated or departed members get none.
- Invitations are scoped, single use, expiring, revocable and consumed exactly once via a single-statement conditional write or unique constraint. Rate-limit redemption and directory/package operations. Avoid enumeration through error messages.
- Notifications are sent directly to the selected member for a member-backed alias, otherwise to every active recipient household member, after the package is persisted, with no durable notification-job outbox or retry state. Re-check active membership before creating the package and before sending. Send failures are logged without secrets or personal data and do not roll back a valid package.
- Administrative capabilities should be minimal, authenticated, auditable, and available through the organizer-only `/admin` Telegram path and idempotent CLI tasks via `tgcloud run`. No arbitrary impersonation feature and no resident-visible admin surface. Document residual access of infrastructure operators.

## 7. Engineering decisions and constraints

Deployment model (confirmed): Telegram Serverless (tgcloud) on Telegram's infrastructure. The bot is a set of plain JavaScript modules under `tgcloud/` — `handlers/` (one file per update type), `tasks/`, `lib/` and `schema.js` — deployed atomically with `npx tgcloud push` and migrated with `npx tgcloud migrate`. The runtime provides the Bot API (`sdk/api`), an SQLite-backed database (`sdk/db`, Drizzle-like DSL), outbound `fetch` and background tasks; it has no npm packages, no filesystem, no timers, and no network beyond `fetch`. Use JavaScript with the platform SDK rather than grammY or a custom webhook server. Validate current quotas, task limits, scheduler behaviour and database transaction/conditional-write support before finalising the design; do not assume free-tier limits suffice. For local development, use `npx tgcloud run` against an isolated test bot and synthetic fixtures.

Lay out Telegram Serverless modules: `handlers/message.js` and `handlers/callback_query.js` for routing, `lib/` for apartment/household/invitation/alias/pickup/package/authorization services, `schema.js` for tables, and `tasks/` for cleanup and idempotent `operator-*` provisioning/recovery scripts. Keep domain logic independent of the Telegram UI and the platform SDK where practical. UI is plain Telegram messages, inline keyboards, and typed replies; all user-facing strings are keyed per screen in one translation table for the six languages, and callback data is parsed in one place per `UI_SPEC.md`. Use input validation, parameterized queries (the SDK's SQL tag), structured redacted logs and explicit errors. The platform authenticates update delivery, so do not build a public webhook endpoint or configure a webhook secret yourself. Deduplicate using update identifiers where needed. Keep inline callback payloads within platform limits. Serve plan photos via `api.sendPhoto` from the stored blob, using a `file_id` cache when valid, never a public URL. Review Telegram Serverless docs: https://core.telegram.org/bots/serverless , Bot API docs: https://core.telegram.org/bots/api and deep linking docs: https://core.telegram.org/bots/features#deep-linking .

Persist a package before sending its notifications. There is no durable notification-job outbox or retry state: send notifications directly in the handler and handle Bot API failures by logging redacted errors without rolling back or duplicating the package; Telegram sending has no exactly-once guarantee: an ambiguous response may cause duplicate messages. Do not promise perfect delivery. A resident must start the bot before private notifications can be sent. Background tasks run at most once with no automatic retries and only a handful of tasks can be enqueued per run; tasks cannot be scheduled more than 24 hours ahead and there is no `setTimeout`. Retain cleanup and idempotent `operator-*` provisioning/recovery tasks; handle flood-control `retry_after` and blocked bot accounts where direct sends occur.

## 8. Proposed acceptance tests

- Valid invitation activates only intended household; expired, revoked, invalid and reused tokens fail safely. Onboarding stores nothing before consent and records consent timestamp/policy version on agreement, then name, member's non-deletable alias, and flat confirmation from the apartment address label in the member's language.
- Two simultaneous redemptions cannot both succeed; duplicate update processing causes no duplicate membership/package.
- Telegram display-name change cannot change authorization. Unverified users cannot enumerate households or report packages.
- A non-Telegram recipient alias notifies all active members of its household in their own chats; a member-backed alias notifies only that member, and paused or revoked members do not receive new notifications.
- All active household aliases are searchable without a publish step; each Telegram member's own alias can be renamed but not removed. Normalized alias names are unique within an apartment. Search requires 2 characters, matches substrings case-insensitively with diacritic folding, returns at most 5, excludes the caller's own household, and shows flat only for duplicate displayed names. Unregistered households remain hidden.
- Apartment address, floor and plan are stored once and shared by its households; creating or changing a household neither duplicates nor orphans address data.
- Only active recipient household members can view the holding apartment plan in package context; unrelated or departed members are denied and plan paths never appear in logs or fixtures.
- Pickup times and note reach the recipient household only after a package exists (holding-household info in the recipient notification; the holder does not see the recipient's info), while unset values show none and no time is fabricated.
- Empty pickup times or note stay unset; free-text values are shown verbatim and are not parsed into fabricated windows; the note is removed only by its remove action.
- Schema changes deploy through `tgcloud push`/`migrate`; the schema declares no foreign keys and parent/child ordering and orphan sweeps are enforced in code.
- There is no notification-job outbox or retry worker; package persistence survives direct send failures, and failures are logged without secrets or personal data.
- Scheduled cleanup uses UTC cron and converts to the building's local time inside the task.
- Apartment plans are stored as a database blob with an optional `file_id` cache, never a filesystem path; unauthorized members cannot retrieve them.
- A member cannot read or mark picked up an unrelated package, including by forging callback IDs. Cross-building access denied if multiple buildings exist.
- One household can report two separate packages; repeated confirmation of the same draft is idempotent; package records have no count or message thread, and only waiting packages can be reassigned or cancelled.
- Pickup acknowledgement changes only the correct waiting package to `picked_up`; repeated/stale callbacks are harmless; the holder household cannot mark it picked up; the notification message is deleted with a detailed confirmation toast, falling back to a detailed menu screen when deletion fails.
- Member pause stops notifications to that member and hides that member's own alias; resume restores both. Last-member deletion deactivates the household, removes aliases, and cancels waiting packages with holders notified; consent records unlink the Telegram ID.
- Blocked recipient or transient Telegram failure is logged without losing the package; no durable retry is promised.
- Expiry cleanup and member departure enforce the agreed retention and authorization policies.
- Real secrets and neighbor data never appear in tests, logs, repository or example environment files.
- German, English, Russian, Ukrainian, Turkish and Arabic text (including Arabic RTL and mixed-direction labels) and keyboard flows work on mobile; typical package report can be completed in under ten seconds during pilot testing.

## 9. Grilling record — resolved

Discovery grilling is complete. Decisions are recorded as ADRs under `docs/adr/` and terminology in `CONTEXT.md`; do not re-open them without cause.

| Topic | Decision | ADR |
|---|---|---|
| Household model | Apartments may contain several households; no mailbox keys; operator invitations create households in an apartment; resident delegated invitations join the inviter's household. | 0001, 0027 |
| Bootstrap | Position-only provisioning; no pre-consent name directory; opaque invitations with an offline mapping. | 0002 |
| Membership | Many accounts per household; one active household per account per building. | 0003 |
| Invitations | 14-day single-use, revocable; replacement is a fresh token. | 0004 |
| Member management | Peer-managed; 48-hour delegated invitations; only the organizer revokes another member. | 0005 |
| Non-Telegram occupants | Represented as delivery aliases, not person records; each Telegram member's own name is a non-deletable alias. | 0006, 0024 |
| Directory visibility | All household aliases searchable; flat shown only for duplicate displayed names; plan contextual; pickup times/note only after a package exists. | 0007, 0024 |
| Unidentified recipients | Offline fallback; no broadcast or best-guess packages. | 0008 |
| Departure | Member-level pause/delete and self-leave; deactivate on last member; cancel waiting packages. | 0009, 0024 |
| Recovery | Peer recovery with physical fallback; organizer resolves conflicts. | 0010 |
| Package lifecycle | Package `waiting`/`picked_up` plus holder cancel/reassign before pickup; no count or report message thread. Household history lists picked-up packages received and held. | 0024, 0032, 0037 (supersedes 0011, 0023) |
| Expiry and reminders | No auto-expiry; no reminders in the MVP. | 0012 |
| Notification status | Direct notification after package persistence; no notification-job outbox or retry states. | 0024 (supersedes 0013) |
| Alias management | Any member manages aliases; all household aliases auto-published; member aliases non-deletable; normalized names unique per apartment. | 0024, 0027 (supersedes 0014) |
| Retention | Picked-up/cancelled packages kept as household history until household deletion; 90-day invitations and logs; waiting packages kept; consent records unlinked on account deletion. | 0015, 0024, 0032 |
| Buildings | Single-building pilot with `building_id` scoping. | 0016 |
| Languages | German default plus English, Russian, Ukrainian, Turkish and Arabic; auto-detect and manual switch; `UI_SPEC.md` English copy is source. | 0017, 0024 |
| Onboarding UI | Token-validated consent, name, flat confirmation from the apartment address label in the member's language, then main menu; no building invite links. | 0024 |
| Operator tooling | Organizer-only `/admin` Telegram path alongside idempotent CLI tasks via `tgcloud run`; no resident-visible admin surface. | 0020, 0035, 0036 |
| Plan images | Database blob as source of truth; `file_id` cache. | 0021 |
| Backups | Accepted loss risk; no off-platform copy of personal data. | 0022 |

Remaining before coding or UI-alignment rework:

- Operator/legal: GDPR basis, privacy-notice wording, terms of use, imprint/contact, deletion requests and hosting-region assessment.
- Product polish: rate-limit numbers; open questions in `UI_SPEC.md` (unpicked packages, send-failure copy, imprint/contact).
- Engineering: architecture and threat model aligned in `docs/architecture.md`; implemented pre-UI onboarding/alias/pickup/report schema needs migration to the aligned model before UI tickets.

## 10. Definition of done (after decisions)

Produce a decision log and agreed domain glossary, architecture and threat model aligned with `UI_SPEC.md`, Telegram Serverless project layout, `schema.js` migrations applied via `tgcloud migrate`, executable bot, automated unit/integration tests plus `tgcloud run` handler checks, `tgcloud push` deployment and redeploy-based rollback instructions, operator apartment/plan provisioning and invitation/revocation guide, privacy-facing consent/onboarding text, and a concise resident guide (including setting pickup times/note, managing household aliases, pausing, and deleting/leaving). Include placeholder-only configuration; keep `.tgcloud/` credentials git-ignored. Pilot with synthetic households first, then a small voluntary real-building cohort. Do not distribute invitations or upload real neighbor data as part of coding or automated testing.
