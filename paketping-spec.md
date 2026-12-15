# PaketPing — Product and Engineering Brief

Status: discovery grilling complete; decisions are recorded in `CONTEXT.md` and `docs/adr/`. Not yet an approved implementation contract.

## Instructions for the receiving AI agent

Use this document as the starting context for a grilling/discovery session (including a Grill Me with Docs workflow). Inspect the existing repository and its documentation if available. Ask one consequential question at a time, explain your recommended answer and trade-offs, and follow dependencies between decisions. Do not silently convert proposals into requirements. Record agreed terminology, decisions and invariants in the repository's documentation conventions; identify contradictions. Do not begin implementation until the core product, trust model, data lifecycle and deployment decisions are agreed. Never ask again for decisions explicitly settled below. If a library or platform capability is uncertain, consult its official documentation. Use synthetic data only in examples and tests.

## 1. Product intent

A private Telegram bot for residents of an apartment building. When a resident accepts a parcel addressed to another resident, they can notify the recipient quickly without exchanging phone numbers or joining a public group. The recipient can acknowledge collection. Initial pilot: one apartment building in Germany. Aim for a reporting flow that takes under ten seconds for a typical registered resident; validate this with actual use rather than treating it as a guaranteed SLA.

Pilot success criteria (4–6 weeks): at least 30% of mailboxes activated, at least 20 parcel reports, at least 70% of reports resolved within 7 days, median report-to-notification under 10 seconds, zero cross-household authorization incidents, and the organizer able to issue and recover households without developer help.

### Confirmed decisions

- Telegram bot is the initial interface, implemented on Telegram Serverless (tgcloud) and deployed with the `tgcloud` CLI; no separate hosting or polling process.
- Apartment address data is stored separately from households; an apartment records its floor and a floor-plan photo.
- Recipients can declare free-text pickup availability, surfaced to the holding household.
- Physical mailbox invitations are the initial verification method.
- Membership is organized around households/mailboxes, not individual legal identities.
- A resident reports a parcel on behalf of their household to another household; the intended recipient receives a private notification.
- The organizer already has a list of neighbors' names; possession of that list does not constitute consent to publish it or evidence of residency.

### Proposed scope (requires confirmation)

Private chat only; registration, apartment records with floor and plan, recipient lookup, parcel reporting, report messaging, notifications, outstanding parcel list, recipient pickup availability, collection confirmation, account removal and a controlled invitation/recovery workflow. German default, with English, Russian, Ukrainian, Turkish and Arabic interfaces; all user-facing strings translated with a German fallback. Multiple active parcels and multiple authorized Telegram accounts per household. No payment, courier integration, tracking numbers, parcel photographs, public group, AI, GPS, identity documents or standalone app in MVP. No reminders in MVP. Multi-building support is a future possibility, not a launch requirement.

## 2. Domain language

- Building: membership and authorization boundary.
- Apartment: physical unit and address within a building; records its floor and a floor-plan photo. Persisted separately from households so address and plan data is not duplicated.
- Floor plan: photograph of the apartment layout, used to help visitors locate the unit; stored as a Telegram file reference (file_id) or database blob because the runtime has no filesystem.
- Household: mailbox-associated delivery destination tied to an apartment; may contain multiple people or surnames. Not necessarily a family and not the same thing as the apartment.
- Pickup availability: recipient-declared free-text preferred days and times for handing over parcels.
- Delivery alias: consented label (person, surname, organization or non-Telegram occupant) visible to other active members for routing parcels; not a legal identity claim.
- Member: Telegram user with active authorization for a household.
- Invitation: short-lived single-use bearer credential delivered physically to a mailbox.
- Parcel report: a claim that one household is holding a parcel for another; not proof of actual delivery or ownership.
- Collection: recipient's acknowledgement that a parcel was picked up; not a legally binding handover record.
- Report message: free-text message from either household in the thread attached to a parcel report, relayed by the bot without exposing member identity; attributed to the household, not a person.

## 3. Trust model and limits

Zero trust here means no implicit authorization based on Telegram display names, a public QR code, physical presence, or past membership. Verify authentication, active membership, scope and resource-level permission on every operation. Mailbox possession is a limited physical trust anchor; it does not prove legal identity, current residence or parcel ownership. The initial issuer and physical distributor are trusted to map invitations correctly. A stolen, copied or misdelivered invitation can be redeemed by the wrong person. Telegram (including its Serverless runtime and database) and the bot organizer remain trusted infrastructure; bot chats are not end-to-end encrypted. Open source and token hashing do not eliminate privileged access to Telegram-hosted data. Do not market the system as trustless or anonymous.

Threats to address: invitation guessing/replay/theft, concurrent redemption, unauthorized household takeover, duplicate names, malicious members sending false reports or spam, former residents retaining access, unauthorized cross-household/building access, stale inline buttons, duplicated or replayed updates, leaked bot or CLI tokens or logs, and partial notification failures. Prefer proportional mitigations over identity surveillance.

## 4. Proposed user journeys

### 4.1 Bootstrap and mailbox invitation

1. Organizer creates opaque apartment records (floor, address/label, optional plan reference), then household records referencing them, and issues one invitation per mailbox. Prefer blank/unpublished household labels until occupants consent. If names are required for distribution, keep them offline where practical.
2. Generate a cryptographically random token (at least 128 bits entropy), store only its cryptographic digest, and encode the original in a Telegram start deep link, e.g. `https://t.me/<bot_username>?start=<opaque_token>`. Use URL-safe encoding compatible with Telegram's payload limits.
3. Print an individual sealed/folded invitation and place it in the correct mailbox. Include purpose, operator contact, voluntary participation, privacy notice link, expiry and a short line listing the six available interface languages. Never print real secrets in shared logs or commit them to source control.
4. Resident starts bot in private chat and redeems invitation. Preselect the interface language from Telegram's language code, fall back to German, and let the member change it. Explain purpose and data handling before activating membership and publishing aliases. Provide cancel path.
5. Validate token digest, expiry, revocation, unconsumed status, household eligibility and account conflict, then consume the invitation and create membership. Multi-statement transactions are not documented, so make this atomic with a single-statement conditional write or a unique constraint on the membership's consumed invitation, and keep the sequence idempotent and recoverable. Make duplicate updates idempotent. Do not expose household information on invalid tokens.
6. Resident chooses a delivery alias (or confirms a preconfigured alias), optionally sets free-text pickup availability, and explicitly opts into directory visibility. Any active member may add, edit or remove aliases and toggle each alias's publication; changes notify the other members, and the member attests consent for non-Telegram occupants. Show confirmation and bot menu. Unregistered households must not be enumerable.

### 4.2 Additional household members

Suggested policy: an active household member can generate a separate, short-lived, single-use invitation for another occupant; this is delegated authorization, not independent mailbox verification. Notify existing members of additions. Decide who may invite/remove whom, how to handle shared apartments and whether fresh physical invitations are preferable. Never reuse the bootstrap token. Establish a safe recovery policy before supporting account removal or transfer.

### 4.3 Apartment records and pickup availability

Organizer provisions each apartment before its households: building, floor, address/label and an optional floor-plan photo. Keep floor and plan on the apartment, not on the household, so shared or changing households reuse the same address data. Upload plans through operator tooling or a bot upload flow and store a downscaled database blob (with an optional file_id cache) rather than a filesystem path or public URL; restrict access to authenticated members of the building.

The recipient household declares preferred pickup days and times as free text in local time (Europe/Berlin by default) and can edit them at any time; an empty preference means "no stated preference". Surface the availability to the holding household when a parcel for that recipient is reported or outstanding. Show availability only within an existing report, never in directory lookup, and never expose it to unrelated members.

### 4.4 Reporting a parcel

User chooses “I received a parcel”, searches/selects an opted-in household alias, confirms recipient and optionally parcel count. Show only minimal directory information needed to distinguish matching names (a consented floor/door label if needed). Never expose Telegram IDs, usernames, phone numbers or unregistered names. Reject self-reporting unless a specific use case is agreed. Persist a report before sending a private notification to authorized recipient members. Suggested notification: “A parcel for your household is with [holding household alias].” Include report date/time, the apartment's floor/label where needed to locate the handover, the recipient's stated pickup availability if any, and a collection action. Never fabricate a preferred time when the recipient declared none. If no active recipient member can be reached, tell the holder the notification was not delivered and keep the report open; never reveal member counts or identities. Re-check active membership before creating the report; if the household is inactive, do not create it and use the offline fallback. No claim that a courier delivered it unless user reports that fact. For unregistered recipients, offer a generic offline suggestion (leave a note or speak to the recipient); do not store their name or create a shadow account. Apply the same offline fallback when registered aliases remain ambiguous after floor/label; never broadcast a report to several households.

Once a report exists, either household can exchange report messages in a thread attached to it. Any active member of either household may send any number of free-text messages while the report is open; the bot relays each message to the other household's active members without exposing Telegram identifiers, usernames or member-level identity, and attributes it to the household rather than a person. Messages inherit the report's authorization, are never available outside it, and are delivered through the same notification job path with bounded retries. The holder's initial notification opens the thread; the recipient replies in it.

### 4.5 Collection and cancellation

Recipient sees outstanding reports and can acknowledge collection or reject a report as "not mine". Holding household receives acknowledgement or rejection. Holder can cancel an erroneous open report with recipient notified. Terminal states: collected, cancelled, rejected; no partial collection (one report per handover, optional count). Only recipient members mark collected; only holder members cancel. Reports do not auto-expire and the MVP sends no reminders; unresolved reports stay open until resolved. Confirm consequential actions and make duplicate clicks harmless. An old callback must not mutate a closed or unauthorized record. On collection, cancellation or rejection the report thread becomes read-only and is deleted with the report under the resolved-data retention.

### 4.6 Departure, recovery and renewal

Member may leave and stop notifications immediately. Remove alias from directory when household no longer participates. When the last member leaves, deactivate the household, revoke unused delegated invitations, and cancel open reports with holders notified; offer the leaving member removal of aliases they added and notify the other members. Revocation must invalidate active permissions and unused delegated invitations as appropriate. Never allow a new claim of an occupied household just by typing its name. Recovery: if the household still has a member, that member issues a delegated invitation to the replacement Telegram account; if no member remains, the organizer issues a fresh physical invitation. Conflicting claims are resolved by the organizer offline, existing members are notified, and the bot never transfers a household by name or by an old token. No periodic re-verification in the MVP; a yearly physical renewal was discussed but is not a confirmed requirement.

## 5. Data and lifecycle (conceptual model)

| Entity | Suggested fields |
|---|---|
| Building | id, status, created_at |
| Apartment | id, building_id, floor, address_label, plan_blob nullable (downscaled image), plan_file_id nullable (cache), status, created_at |
| Household | id, apartment_id, building_id, status, optional consented disambiguator |
| PickupPreference | id, household_id, availability_text, updated_at |
| DeliveryAlias | id, household_id, display_label, normalized_search_label, visibility |
| Member | id, telegram_user_id, private_chat_id, household_id, status, language, joined_at, revoked_at |
| Invitation | id, household_id, token_digest, purpose, issuer_member_id nullable, expires_at, consumed_at, revoked_at |
| ParcelReport | id, building_id, holding_household_id, recipient_household_id, created_by_member_id, count, state, created_at, resolved_at |
| ReportMessage | id, report_id, author_household_id, body, created_at |
| NotificationJob | id, report_id, event_type, target_member_id, state, attempts, next_attempt_at, deduplication_key |

Use opaque identifiers, uniqueness constraints for credentials and deduplication keys, and explicit idempotent state transitions. Telegram Serverless runs SQLite with foreign keys off and rejects `.references()`/`foreignKey()`, so model relationships with plain columns and enforce referential integrity in application code (insert parents before children, delete children before parents, sweep orphans); multi-statement transactions are not documented, so design atomic transitions as single-statement conditional writes with unique constraints or idempotent compensating steps. Store apartment address, floor and plan reference once on the apartment and reference it from households; do not duplicate address data per household. Store plan images as a downscaled database blob (the source of truth) with an optional Telegram file_id cache for resends, serve them only to authorized building members, and never log raw file identifiers beyond authorized viewers. Treat Telegram identifiers as 64-bit-safe values. A Telegram account holds at most one active household membership per building; a household may have several members. Enforce this explicitly; never infer membership from a Telegram name. All timestamps UTC; display Europe/Berlin time or the chosen locale. Pickup preferences are free text in the building's local time; treat an absent preference as unset rather than a default, and never parse it into fabricated structure. Search normalization should handle case, spaces and German diacritics without silently merging distinct households.

Retention: delete resolved parcel data, including its report messages, after 30 days; unresolved reports are kept while open until resolved, with no automatic expiry in the MVP; delete expired, consumed and revoked invitations after 90 days and redacted security logs after 90 days; delete notification jobs 7 days after resolution. Never log raw update payloads, tokens, aliases, plan references or parcel contents. No platform backup, export or restore is documented; the pilot accepts the loss risk and keeps no off-platform copy of personal data. A database loss requires re-provisioning households, reprinting invitations and re-uploading plans. Define deletion semantics for account and household removal, including data belonging to other participants. Purge expired credentials and scheduled jobs. Legal/privacy requirements must be assessed for the actual operator and deployment; do not assume GDPR household exemption or that consent is the only possible legal basis.

## 6. Authorization invariants

- Default deny; private-chat updates only; trust Telegram user identity only because updates arrive through the platform's authenticated handler invocation, never from user-supplied data.
- On every command and callback, load active membership and verify building, household and resource scope server-side. Callback payloads are untrusted identifiers, not permissions.
- Only active members may search active, opted-in aliases in their own building and create reports from their household.
- Only relevant active household members may read a report. Recipient can acknowledge; holder can cancel open reports under the proposed policy.
- No member may browse another household's unrelated history or membership details.
- Report messages are readable and writable only by active members of the holding or recipient household while the report is open, and read-only after resolution. Relayed messages never reveal Telegram identifiers, usernames or member-level identity, and the bot never exposes which member sent one.
- Apartment address, floor and plan are readable only by active members of the building; plan references never leak into notifications or logs beyond authorized viewers.
- Pickup availability is readable only by members allowed to see that household under the agreed visibility policy; unrelated or departed members get none.
- Invitations are scoped, single use, expiring, revocable and consumed exactly once via a single-statement conditional write or unique constraint. Rate-limit redemption and directory/report operations. Avoid enumeration through error messages.
- Notification workers re-check recipient membership and report state before sending; queued jobs must not disclose information to departed members.
- Administrative capabilities should be minimal, authenticated, auditable, separate from regular bot commands, and run as idempotent CLI tasks via `tgcloud run`. No arbitrary impersonation feature. Document residual access of infrastructure operators.

## 7. Engineering decisions and constraints

Deployment model (confirmed): Telegram Serverless (tgcloud) on Telegram's infrastructure. The bot is a set of plain JavaScript modules under `tgcloud/` — `handlers/` (one file per update type), `tasks/`, `lib/` and `schema.js` — deployed atomically with `npx tgcloud push` and migrated with `npx tgcloud migrate`. The runtime provides the Bot API (`sdk/api`), an SQLite-backed database (`sdk/db`, Drizzle-like DSL), outbound `fetch` and background tasks; it has no npm packages, no filesystem, no timers, and no network beyond `fetch`. Use JavaScript with the platform SDK rather than grammY or a custom webhook server. Validate current quotas, task limits, scheduler behaviour and database transaction/conditional-write support before finalising the design; do not assume free-tier limits suffice. For local development, use `npx tgcloud run` against an isolated test bot and synthetic fixtures.

Lay out Telegram Serverless modules: `handlers/message.js` and `handlers/callback_query.js` for routing, `lib/` for apartment/household/invitation/pickup/parcel/authorization services and notification logic, `schema.js` for tables, and `tasks/` for retries, reminders, cleanup and idempotent `operator-*` provisioning/recovery scripts. Keep domain logic independent of the Telegram UI and the platform SDK where practical. Use input validation, parameterized queries (the SDK's SQL tag), structured redacted logs and explicit errors. The platform authenticates update delivery, so do not build a public webhook endpoint or configure a webhook secret yourself. Deduplicate using update identifiers where needed. Keep inline callback payloads within platform limits. Serve plan photos via `api.sendPhoto` from the stored blob, using a `file_id` cache when valid, never a public URL. Review Telegram Serverless docs: https://core.telegram.org/bots/serverless , Bot API docs: https://core.telegram.org/bots/api and deep linking docs: https://core.telegram.org/bots/features#deep-linking .

Persist report and notification work before sending so a crash cannot lose it; use explicit notification job states or an equivalent recoverable design, and confirm whether multi-statement transactions are available. Background tasks run at most once with no automatic retries, so implement bounded retries by re-enqueueing the task with an attempt count and delay; tasks cannot be scheduled more than 24 hours ahead, there is no `setTimeout`, and only a handful of tasks can be enqueued per run, so batch notifications and self-enqueue for the next batch. Handle flood-control `retry_after` and blocked bot accounts. Telegram sending has no exactly-once guarantee: an ambiguous response may cause duplicate messages. Do not promise perfect delivery; display truthful status to the sender. Never roll back a valid report because one recipient's notification fails. A resident must start the bot before private notifications can be sent.

## 8. Proposed acceptance tests

- Valid invitation activates only intended household; expired, revoked, invalid and reused tokens fail safely.
- Two simultaneous redemptions cannot both succeed; duplicate update processing causes no duplicate membership/report.
- Telegram display-name change cannot change authorization. Unverified users cannot enumerate households or report parcels.
- A household with two active members receives notifications; revoked members do not receive new notifications.
- Duplicate aliases are distinguishable without unauthorized disclosure; unregistered households remain hidden.
- Apartment address, floor and plan are stored once and shared by its households; creating or changing a household neither duplicates nor orphans address data.
- Only active building members can view an apartment plan; unrelated or departed members are denied and plan paths never appear in logs, notifications or fixtures.
- A recipient's stated pickup availability reaches the holding household, while a recipient with no preference shows none and no time is fabricated.
- An empty availability stays unset; free-text availability is shown verbatim in the report and is not parsed into fabricated windows.
- Schema changes deploy through `tgcloud push`/`migrate`; the schema declares no foreign keys and parent/child ordering and orphan sweeps are enforced in code.
- Notification retries are bounded, use task re-enqueueing, never exceed the 24-hour task horizon, and never depend on `setTimeout`.
- Scheduled cleanup and reminders use UTC cron and convert to the building's local time inside the task.
- Apartment plans are stored as a database blob with an optional `file_id` cache, never a filesystem path; unauthorized members cannot retrieve them.
- A member cannot read, cancel or acknowledge unrelated reports, including by forging callback IDs. Cross-building access denied if multiple buildings exist.
- One user can report two separate parcels; repeated confirmation of the same draft is idempotent.
- Collection closes the correct report; repeated/stale callbacks are harmless; cancellation notifies recipient.
- Either household can send multiple report messages on an open report; the other household receives them without usernames or member identity; unrelated and departed members can neither read nor send; messages on a closed report are rejected and the thread is read-only; messages are purged with the report under retention.
- Blocked recipient or transient Telegram failure does not lose report; retry behavior is bounded and status is accurate.
- Expiry cleanup and member departure enforce the agreed retention and authorization policies.
- Real secrets and neighbor data never appear in tests, logs, repository or example environment files.
- German, English, Russian, Ukrainian, Turkish and Arabic text (including Arabic RTL and mixed-direction labels) and keyboard flows work on mobile; typical report can be completed in under ten seconds during pilot testing.

## 9. Grilling record — resolved

Discovery grilling is complete. Decisions are recorded as ADRs under `docs/adr/` and terminology in `CONTEXT.md`; do not re-open them without cause.

| Topic | Decision | ADR |
|---|---|---|
| Household model | One household per mailbox; an apartment may have several; no household spans mailboxes. | 0001 |
| Bootstrap | Position-only provisioning; no pre-consent name directory; opaque invitations with an offline mapping. | 0002 |
| Membership | Many accounts per household; one active household per account per building. | 0003 |
| Invitations | 14-day single-use, revocable; replacement is a fresh token. | 0004 |
| Member management | Peer-managed; 48-hour delegated invitations; only the organizer revokes another member. | 0005 |
| Non-Telegram occupants | Represented as delivery aliases, not person records. | 0006 |
| Directory visibility | Aliases only; floor/label contextual; plan and availability only after a report. | 0007 |
| Unidentified recipients | Offline fallback; no broadcast or best-guess reports. | 0008 |
| Departure | Self-leave; deactivate on last member; cancel open reports. | 0009 |
| Recovery | Peer recovery with physical fallback; organizer resolves conflicts. | 0010 |
| Parcel lifecycle | One report per handover with a count; collect/cancel/reject; no partial collection. | 0011 |
| Report messaging | Bot-relayed free-text thread per report; unlimited messages; household-attributed; read-only after resolution until retention deletion. | 0023 |
| Expiry and reminders | No auto-expiry; no reminders in the MVP. | 0012 |
| Notification status | Household-level truthful status without member details. | 0013 |
| Alias management | Any member manages aliases; per-alias publication. | 0014 |
| Retention | 30-day resolved reports; 90-day invitations and logs; 7-day notification jobs. | 0015 |
| Buildings | Single-building pilot with `building_id` scoping. | 0016 |
| Languages | German default plus English, Russian, Ukrainian, Turkish and Arabic; auto-detect and manual switch. | 0017 |
| Operator tooling | Idempotent CLI tasks via `tgcloud run`; no admin surface in the resident bot. | 0020 |
| Plan images | Database blob as source of truth; `file_id` cache. | 0021 |
| Backups | Accepted loss risk; no off-platform copy of personal data. | 0022 |

Remaining before coding:

- Operator/legal: GDPR basis, privacy-notice wording, deletion requests and hosting-region assessment.
- Product polish: exact notification copy, rate-limit numbers and the building's mailbox count (to convert pilot percentages to absolutes).
- Engineering: architecture and threat model recorded in `docs/architecture.md`; next is `to-tickets`, then implementation.

## 10. Definition of done (after decisions)

Produce a decision log and agreed domain glossary, architecture and threat model, Telegram Serverless project layout, `schema.js` migrations applied via `tgcloud migrate`, executable bot, automated unit/integration tests plus `tgcloud run` handler checks, `tgcloud push` deployment and redeploy-based rollback instructions, operator apartment/plan provisioning and invitation/revocation guide, privacy-facing onboarding text, and a concise resident guide (including setting pickup availability). Include placeholder-only configuration; keep `.tgcloud/` credentials git-ignored. Pilot with synthetic households first, then a small voluntary real-building cohort. Do not distribute invitations or upload real neighbor data as part of coding or automated testing.
