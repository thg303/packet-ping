# PaketPing

A private Telegram bot for residents of one apartment building to notify each other about parcels without exchanging contact details. `UI_SPEC.md` is the source of truth for the bot's UI; `docs/adr/0024-ui-spec-alignment.md` records how it combines with this domain model.

## Language

### Physical structure

**Building**:
The authorization boundary for the pilot; a building contains apartments.
_Avoid_: complex, property, site

**Apartment**:
A physical dwelling and address within a building, shared by the households that occupy it; stores the floor, address label, and floor plan.
_Avoid_: unit, household

**Flat**:
The user-facing flat label shown in the UI; it is the apartment's `address_label` or its per-language `address_labels` entry for the viewer, not a separate entity or a field on the household.
_Avoid_: duplicate flat record

**Household**:
The delivery and authorization unit, belonging to one apartment; an apartment may contain several households. May contain several Telegram members, surnames, and delivery aliases.
_Avoid_: family, apartment, mailbox

**Floor plan**:
A photo of an apartment's layout, used by visitors to locate the unit.
_Avoid_: map, diagram

### Membership and access

**Organizer**:
The trusted person who provisions buildings and apartments, prints invitations for new households, and places them for residents. The organizer is also the bot owner: the Telegram account configured with `organizerTelegramUserId`, the only account allowed to use the hidden `/admin` area and to send a plan photo to the bot to obtain a Telegram file ID for plan uploads. Not necessarily a member.
_Avoid_: admin, operator, bot owner

**Delivery alias**:
A searchable label — a Telegram member's own name, a non-Telegram occupant, surname, or organization name — shown to active members of the same building for routing parcels; not a legal identity claim. Every active household alias is searchable; each Telegram member's own alias can be renamed but not removed while the member is active.
_Avoid_: real name, username, display name, account name, person record

**Member**:
A Telegram user with active authorization for exactly one household within a building; a household may have several Telegram members and has no owner role.
_Avoid_: user, resident, account

**Consent record**:
The timestamp and policy version recorded when a resident accepts the privacy policy; its link to a Telegram ID is removed when the account is deleted.
_Avoid_: shadow directory

**Invitation**:
A short-lived, single-use bearer credential issued by the organizer for an apartment; accepting it creates a new household in that apartment.
_Avoid_: code, link, token

**Delegated invitation**:
A short-lived, single-use invitation created by an active household member for another Telegram occupant of the same household; accepting it adds the member to the inviter's household automatically.
_Avoid_: member invite, referral

### Packages and pickup

**Package**:
A record that one household is holding a package for another household, with a holding household, recipient household, selected recipient alias, status `waiting`, `picked_up`, or `cancelled` (holder cancel or household deactivation), and created time. Waiting packages can be reassigned or cancelled by the holding household.
_Avoid_: parcel report, delivery, order

**Holding household**:
The household whose active member creates a package record for another household; shown to the recipient by a household-level label, not the reporting member.
_Avoid_: sender, holder

**Recipient household**:
The household a package is reported for, whose active members receive the notification and can mark it picked up.
_Avoid_: receiver, target household

**Collection**:
The recipient household's acknowledgement that a package was picked up; stored as status `picked_up`.
_Avoid_: pickup, handover, receipt

**Pickup times**:
A household's free-text preferred days and times, shown to the other household once a package connects them.
_Avoid_: schedule, hours

**Pickup note**:
An optional free-text note from a household for the other household when a package connects them; removed with the dedicated remove action, not empty text.
_Avoid_: instructions, schedule
