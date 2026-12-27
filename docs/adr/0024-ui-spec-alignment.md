# UI_SPEC alignment: hybrid product and UI decisions

`UI_SPEC.md` is the source of truth for the bot's plain-Telegram UI, strings, callback data, validation, and navigation. Where it conflicted with the existing product model, we resolved the conflict in favour of the following hybrid decisions. This ADR supersedes or amends only the decisions listed below; every other ADR remains in force.

## Household and directory

- Keep multiple active Telegram members per household, one active household per Telegram account per building, and no owner role (therefore ADR 0003 and ADR 0005 stand).
- Non-Telegram occupants and organizations remain delivery aliases, not person records (ADR 0006 stands). Each Telegram member's own name becomes a delivery alias that can be renamed but cannot be removed while the member is active.
- All household aliases are searchable automatically. The per-alias publish/unpublish opt-in is removed, superseding ADR 0014 and amending ADR 0007. Search still returns only aliases in the caller's building, never the caller's own household, capped at 5 results with at least 2 characters, case-insensitive substring matching with diacritic folding. The flat is shown only to disambiguate duplicate displayed names and is the apartment's `address_label`.

## Onboarding and physical structure

- Keep operator-provisioned buildings, apartments (floor, `address_label`, floor plan), apartment scoped invitations, and households (ADR 0001, ADR 0016, ADR 0020, ADR 0021, ADR 0027 stand; ADR 0027 removes mailbox keys and mailbox-keyed provisioning).
- Keep 14-day single-use token redemption (ADR 0002 and ADR 0004 stand), but add the UI flow after `/start <token>`: consent before any storage, then name, then confirmation of the prefilled apartment flat, then main menu. On agreement store the consent timestamp and policy version; unlink the Telegram ID from the consent record on account deletion. No separate flat field is stored; the flat shown in the UI is the apartment's `address_label`. Building invite links are not used in the pilot.
- Keep all six interface languages from ADR 0017 with German default and fallback. `UI_SPEC.md` supplies the English source copy; every screen, button, message, and error is keyed in the shared strings file for all six languages.

## Packages

- Replace parcel reports and their relayed message thread with the simple package model from `UI_SPEC.md` (supersedes ADR 0011 and ADR 0023): a package has a holding household, a recipient household, the selected recipient alias, status `waiting` or `picked_up`, and a created time. No parcel count, share/reject/cancel actions, or message thread exist. Household deactivation or last-member deletion cancels waiting packages with holders notified (internal terminal status `cancelled`).
- Any active member of the recipient household can mark a waiting package picked up; the holder household cannot do so. A selected recipient is resolved through its alias; the holder is shown as a household-level label, not the reporting member. The selected member receives the notification when the alias belongs to a Telegram account; for a non-Telegram alias every active member of the recipient household receives it in their own chat (amended by ADR-0031).
- Notifications are sent directly in the handler after the package record is persisted, with no durable notification-job outbox, retry states, or notification worker (supersedes ADR 0013). Send failures are logged without credentials or personal data; the package record remains the source of truth.
- ADR 0012's no-auto-expiry and no-reminders rule now applies to waiting packages.

## Account lifecycle and retention

- Pause and delete are member-level actions, amending ADR 0009: pausing stops notifications to that member and hides that member's own alias from search; resuming restores both. Deleting leaves the household per ADR 0009, removes the member's alias, and notifies remaining members; when the last member leaves, the household deactivates, household aliases are removed, and waiting packages are cancelled with holders notified.
- Retention (amending ADR 0015): picked-up or cancelled packages are deleted after 30 days; waiting packages are kept while unresolved. Invitations and redacted security logs are deleted after 90 days. Notification-job retention is removed with notification jobs. Consent records keep timestamp and policy version; account deletion removes their link to the Telegram ID.

## Pickup information

- Pickup preferences store two free-text fields: pickup times and an optional pickup note. Only the holding household's pickup info is shown to the recipient in the package notification; the holder does not see the recipient's pickup info (amended by ADR-0029). Pickup info is never in directory search. The pickup screen edits times and note separately and can remove the note.
