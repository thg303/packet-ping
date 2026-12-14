# PaketPing

A private Telegram bot for residents of one apartment building to notify each other about parcels without exchanging contact details.

## Language

### Physical structure

**Building**:
The authorization boundary for the pilot; a building contains apartments.
_Avoid_: complex, property, site

**Apartment**:
A physical dwelling and address within a building, shared by the households that use its mailboxes.
_Avoid_: flat, unit, household

**Mailbox**:
The physical delivery point for exactly one household; an apartment may have several mailboxes.
_Avoid_: address, letterbox

**Household**:
The delivery and authorization unit, associated with exactly one mailbox in one apartment; may contain multiple people or surnames.
_Avoid_: family, flat, apartment

**Floor plan**:
A photo of an apartment's layout, used by visitors to locate the unit.
_Avoid_: map, diagram

### Membership and access

**Organizer**:
The trusted person who provisions apartments and households, prints invitations and places them in physical mailboxes; not necessarily a member.
_Avoid_: admin, operator, owner

**Delivery alias**:
A consented label — a person, surname or organization name — shown to other active members for routing parcels; not a legal identity claim.
_Avoid_: real name, username, display name, account name

**Member**:
A Telegram user with active authorization for exactly one household within a building; a household may have several members.
_Avoid_: user, resident, account

**Invitation**:
A short-lived, single-use bearer credential delivered physically to a mailbox.
_Avoid_: code, link, token

**Delegated invitation**:
A short-lived, single-use invitation created by an active household member for another occupant of the same household; delegated authorization, not independent mailbox verification.
_Avoid_: member invite, referral

### Parcels

**Parcel report**:
A claim that one household is holding a parcel for another household.
_Avoid_: delivery, package, order

**Holding household**:
The household whose member reports holding a parcel for another household.
_Avoid_: sender, holder

**Recipient household**:
The household a parcel is reported for, which can acknowledge its collection.
_Avoid_: receiver, target household

**Collection**:
The recipient household's acknowledgement that a parcel was picked up.
_Avoid_: pickup, handover, receipt

**Pickup availability**:
A recipient household's free-text declaration of preferred days and times for handing over parcels.
_Avoid_: schedule, hours

**Report message**:
A free-text message from either household in the thread attached to a parcel report, relayed by the bot without exposing member identity.
_Avoid_: chat, DM, comment
