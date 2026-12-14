# PaketPing — Product and Engineering Brief

Status: discovery draft, not an approved implementation contract.

## Instructions for the receiving AI agent

Use this document as the starting context for a grilling/discovery session (including a Grill Me with Docs workflow). Inspect the existing repository and its documentation if available. Ask one consequential question at a time, explain your recommended answer and trade-offs, and follow dependencies between decisions. Do not silently convert proposals into requirements. Record agreed terminology, decisions and invariants in the repository's documentation conventions; identify contradictions. Do not begin implementation until the core product, trust model, data lifecycle and deployment decisions are agreed. Never ask again for decisions explicitly settled below. If a library or platform capability is uncertain, consult its official documentation. Use synthetic data only in examples and tests.

## 1. Product intent

A private Telegram bot for residents of an apartment building. When a resident accepts a parcel addressed to another resident, they can notify the recipient quickly without exchanging phone numbers or joining a public group. The recipient can acknowledge collection. Initial pilot: one apartment building in Germany. Aim for a reporting flow that takes under ten seconds for a typical registered resident; validate this with actual use rather than treating it as a guaranteed SLA.

### Confirmed decisions

- Telegram bot is the initial interface.
- Physical mailbox invitations are the initial verification method.
- Membership is organized around households/mailboxes, not individual legal identities.
- A resident reports a parcel on behalf of their household to another household; the intended recipient receives a private notification.
- The organizer already has a list of neighbors' names; possession of that list does not constitute consent to publish it or evidence of residency.

### Proposed scope (requires confirmation)

Private chat only; registration, recipient lookup, parcel reporting, notifications, outstanding parcel list, collection confirmation, account removal and a controlled invitation/recovery workflow. German and English interface, with German as the suggested default. Multiple active parcels and multiple authorized Telegram accounts per household. No payment, courier integration, tracking numbers, parcel photographs, public group, AI, GPS, identity documents or standalone app in MVP. Reminders are optional. Multi-building support is a future possibility, not a launch requirement.

## 2. Domain language

- Building: membership and authorization boundary.
- Household: mailbox-associated delivery destination; may contain multiple people or surnames. Not necessarily a family or apartment number.
- Delivery alias: consented name visible to other active members for routing parcels; not a legal identity claim.
- Member: Telegram user with active authorization for a household.
- Invitation: short-lived single-use bearer credential delivered physically to a mailbox.
- Parcel report: a claim that one household is holding a parcel for another; not proof of actual delivery or ownership.
- Collection: recipient's acknowledgement that a parcel was picked up; not a legally binding handover record.

## 3. Trust model and limits

Zero trust here means no implicit authorization based on Telegram display names, a public QR code, physical presence, or past membership. Verify authentication, active membership, scope and resource-level permission on every operation. Mailbox possession is a limited physical trust anchor; it does not prove legal identity, current residence or parcel ownership. The initial issuer and physical distributor are trusted to map invitations correctly. A stolen, copied or misdelivered invitation can be redeemed by the wrong person. Telegram and the backend operator remain trusted infrastructure; bot chats are not end-to-end encrypted. Open source and token hashing do not eliminate privileged operator access. Do not market the system as trustless or anonymous.

Threats to address: invitation guessing/replay/theft, concurrent redemption, unauthorized household takeover, duplicate names, malicious members sending false reports or spam, former residents retaining access, unauthorized cross-household/building access, stale inline buttons, forged/replayed webhooks, leaked bot tokens or logs, and partial notification failures. Prefer proportional mitigations over identity surveillance.

## 4. Proposed user journeys

### 4.1 Bootstrap and mailbox invitation

1. Organizer creates opaque household records and issues one invitation per mailbox. Prefer blank/unpublished household labels until occupants consent. If names are required for distribution, keep them offline where practical.
2. Generate a cryptographically random token (at least 128 bits entropy), store only its cryptographic digest, and encode the original in a Telegram start deep link, e.g. `https://t.me/<bot_username>?start=<opaque_token>`. Use URL-safe encoding compatible with Telegram's payload limits.
3. Print an individual sealed/folded invitation and place it in the correct mailbox. Include purpose, operator contact, voluntary participation, privacy notice link and expiry. Never print real secrets in shared logs or commit them to source control.
4. Resident starts bot in private chat and redeems invitation. Explain purpose and data handling before activating membership and publishing aliases. Provide cancel path.
5. In one atomic database operation, validate token digest, expiry, revocation, unconsumed status, household eligibility and account conflict; consume invitation and create membership. Make duplicate updates idempotent. Do not expose household information on invalid tokens.
6. Resident chooses a delivery alias (or confirms a preconfigured alias) and explicitly opts into directory visibility. Show confirmation and bot menu. Unregistered households must not be enumerable.

### 4.2 Additional household members

Suggested policy: an active household member can generate a separate, short-lived, single-use invitation for another occupant; this is delegated authorization, not independent mailbox verification. Notify existing members of additions. Decide who may invite/remove whom, how to handle shared apartments and whether fresh physical invitations are preferable. Never reuse the bootstrap token. Establish a safe recovery policy before supporting account removal or transfer.

### 4.3 Reporting a parcel

User chooses “I received a parcel”, searches/selects an opted-in household alias, confirms recipient and optionally parcel count. Show only minimal directory information needed to distinguish matching names (a consented floor/door label if needed). Never expose Telegram IDs, usernames, phone numbers or unregistered names. Reject self-reporting unless a specific use case is agreed. Persist a report before sending a private notification to authorized recipient members. Suggested notification: “A parcel for your household is with [holding household alias].” Include report date/time and collection action. No claim that a courier delivered it unless user reports that fact. For unregistered recipients, offer a generic offline suggestion (leave a note or speak to the recipient); do not store their name or create a shadow account.

### 4.4 Collection and cancellation

Recipient sees outstanding reports and can acknowledge collection. Holding household receives acknowledgement. Sender can cancel an erroneous open report with recipient notified. Proposed terminal states: collected, cancelled; decide if expiration is also a state. Confirm consequential actions and make duplicate clicks harmless. An old callback must not mutate a closed or unauthorized record. Decide whether sender may mark collected, whether partial collection is required and whether disputes need a workflow.

### 4.5 Departure, recovery and renewal

Member may leave and stop notifications immediately. Remove alias from directory when household no longer participates. Revocation must invalidate active permissions and unused delegated invitations as appropriate. Never allow a new claim of an occupied household just by typing its name. Suggested recovery: fresh physically delivered invitation with a defined process for conflicting claims, notifying existing members and avoiding silent takeover. Decide how organizer learns of move-outs, whether to periodically reverify mailbox access, and what happens to outstanding reports when membership changes. A yearly physical renewal was discussed but is not a confirmed requirement.

## 5. Data and lifecycle (conceptual model)

| Entity | Suggested fields |
|---|---|
| Building | id, status, created_at |
| Household | id, building_id, status, optional consented disambiguator |
| DeliveryAlias | id, household_id, display_label, normalized_search_label, visibility |
| Member | id, telegram_user_id, private_chat_id, household_id, status, language, joined_at, revoked_at |
| Invitation | id, household_id, token_digest, purpose, issuer_member_id nullable, expires_at, consumed_at, revoked_at |
| ParcelReport | id, building_id, holding_household_id, recipient_household_id, created_by_member_id, count, state, created_at, resolved_at |
| NotificationJob | id, report_id, event_type, target_member_id, state, attempts, next_attempt_at, deduplication_key |

Use opaque identifiers, foreign keys, uniqueness constraints for credentials and deduplication keys, and transactional state transitions. Treat Telegram identifiers as 64-bit-safe values. Decide whether a Telegram account can belong to multiple buildings/households. If single membership, enforce it explicitly; never infer membership from a Telegram name. All timestamps UTC; display Europe/Berlin time or the chosen locale. Search normalization should handle case, spaces and German diacritics without silently merging distinct households.

Suggested retention: delete resolved parcel data after seven days; define explicit expiry for unresolved reports, invitations, notification jobs, security logs and backups. Minimize logs and never log raw webhook bodies, tokens, aliases or parcel contents unnecessarily. Define deletion semantics for account and household removal, including data belonging to other participants. Purge expired credentials and scheduled jobs. Legal/privacy requirements must be assessed for the actual operator and deployment; do not assume GDPR household exemption or that consent is the only possible legal basis.

## 6. Authorization invariants

- Default deny; private-chat updates only; trust Telegram user identity only after authenticating the webhook or trusted polling channel.
- On every command and callback, load active membership and verify building, household and resource scope server-side. Callback payloads are untrusted identifiers, not permissions.
- Only active members may search active, opted-in aliases in their own building and create reports from their household.
- Only relevant active household members may read a report. Recipient can acknowledge; holder can cancel open reports under the proposed policy.
- No member may browse another household's unrelated history or membership details.
- Invitations are scoped, single use, expiring, revocable and consumed atomically. Rate-limit redemption and directory/report operations. Avoid enumeration through error messages.
- Notification workers re-check recipient membership and report state before sending; queued jobs must not disclose information to departed members.
- Administrative capabilities should be minimal, authenticated, auditable and separate from regular bot commands. No arbitrary impersonation feature. Document residual access of infrastructure operators.

## 7. Engineering proposals

Suggested stack (not yet selected): TypeScript, grammY, Cloudflare Workers, D1 (SQLite-compatible), scheduled triggers; alternatives include a small conventional Node service with SQLite/PostgreSQL. Validate current framework/runtime compatibility, database transaction and atomic conditional-write capabilities, quotas and costs before choosing. Do not assume a free tier will always suffice. For local development, provide an isolated test bot and synthetic fixtures.

Suggested modules: Telegram transport, command/callback handlers, household and invitation service, parcel domain service, authorization policy, repository/migrations, notification delivery, expiry/cleanup and separate operator tooling. Keep domain logic independent of Telegram UI and hosting. Use typed configuration, secret management, input validation, parameterized SQL, structured redacted logs and explicit errors. Authenticate webhook using Telegram's configured secret token header; use HTTPS. Deduplicate incoming updates where needed. Keep inline callback payloads within platform limits. Review official Telegram Bot API docs: https://core.telegram.org/bots/api and deep linking docs: https://core.telegram.org/bots/features#deep-linking .

Persist report and notification work atomically or provide an equivalent recoverable design. Retry transient failures with bounded backoff; handle rate limits and blocked bot accounts. Telegram sending has no general exactly-once guarantee: an ambiguous response may cause duplicate messages. Do not promise perfect delivery; display truthful status to sender. Never roll back a valid report simply because one recipient's notification fails. A resident must start the bot before private notifications can be sent.

## 8. Proposed acceptance tests

- Valid invitation activates only intended household; expired, revoked, invalid and reused tokens fail safely.
- Two simultaneous redemptions cannot both succeed; duplicate webhook processing causes no duplicate membership/report.
- Telegram display-name change cannot change authorization. Unverified users cannot enumerate households or report parcels.
- A household with two active members receives notifications; revoked members do not receive new notifications.
- Duplicate aliases are distinguishable without unauthorized disclosure; unregistered households remain hidden.
- A member cannot read, cancel or acknowledge unrelated reports, including by forging callback IDs. Cross-building access denied if multiple buildings exist.
- One user can report two separate parcels; repeated confirmation of the same draft is idempotent.
- Collection closes the correct report; repeated/stale callbacks are harmless; cancellation notifies recipient.
- Blocked recipient or transient Telegram failure does not lose report; retry behavior is bounded and status is accurate.
- Expiry cleanup and member departure enforce the agreed retention and authorization policies.
- Real secrets and neighbor data never appear in tests, logs, repository or example environment files.
- German/English text (if selected) and keyboard flows work on mobile; typical report can be completed in under ten seconds during pilot testing.

## 9. Grilling queue — resolve before coding

The agent should prioritize trust and data decisions before UI or stack preferences. Suggested order:

1. What exactly is a household: one mailbox, one surname, or one physical apartment? How to handle shared mailboxes, multiple surnames and duplicate labels? Recommendation: mailbox-associated household with multiple consented aliases.
2. Who creates and distributes first invitations, and can the organizer operate without uploading a name list? Recommendation: opaque household IDs and offline distribution mapping.
3. How do invitations expire, get replaced, and handle theft or conflicting claims? Recommendation: short expiry (e.g. 14 days for physical delivery), one-use tokens and a documented recovery process; no silent takeover.
4. Who can add/remove members and how do existing members learn of changes? Is a household owner role required? Recommendation: avoid broad privileges until recovery and shared-apartment semantics are decided.
5. How is consent/visibility collected and how do residents distinguish identical names? What contact information, if any, is useful for pickup?
6. How do move-outs and account recovery work? Does reverification require a fresh mailbox token? What if old and new occupants conflict?
7. Can a household report multiple packages at once? Is collection per report or per parcel? Who can mark collected, cancel, or dispute?
8. What does the bot do when the recipient is not registered, has blocked it, or notifications fail? Recommendation: no unregistered-person records; truthful fallback messaging.
9. Are reminders needed for MVP? Which timing, quiet hours, opt-outs and spam limits?
10. What data retention, operator contact, privacy notice, consent records, hosting region and backup rules are appropriate? Seek legal clarification if necessary.
11. Is a single building enough, or should the data model support multiple isolated buildings from day one? Can one account have several memberships?
12. Which languages, default locale, accessibility requirements and Telegram interface conventions?
13. Which stack, hosting, budget, operator workflow, monitoring and deployment process? How are invitation printouts generated securely?
14. What pilot success criteria, tests and rollout strategy are required?

## 10. Definition of done (after decisions)

Produce a decision log and agreed domain glossary, architecture and threat model, schema migrations, executable bot, automated unit/integration tests, deployment and rollback instructions, operator invitation/revocation guide, privacy-facing onboarding text, and a concise resident guide. Include `.env.example` with placeholders only. Pilot with synthetic households first, then a small voluntary real-building cohort. Do not distribute invitations or upload real neighbor data as part of coding or automated testing.
