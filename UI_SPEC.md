# Neighbour Package Bot: UI specification

Status: draft v0.2 (pilot, Berlin). Aligned with the existing domain model and hybrid decisions in `docs/adr/0024-ui-spec-alignment.md`.

This file is the source of truth for the bot's UI. Code must match it. When you change the UI, update this file in the same change.

## 1. Overview

A Telegram bot for neighbours in one building. When a neighbour receives a package for someone else, they find that person in the bot, and the bot notifies them. The recipient then picks the package up and marks it as picked up.

- One Telegram account equals one member. A household may have several Telegram members, and has no owner role; each account holds at most one active household per building.
- An apartment may contain several households. The organizer provisions apartments and issues single-use invitations per new household; accepted operator invitations create a new household in that apartment. Existing members invite additional Telegram members into their own household.
- Non-Telegram occupants (spouse, children, parents) and organizations are represented as delivery aliases under the household. Each Telegram member's own name is also a delivery alias that can be renamed but not removed while the member is active. Normalized alias names are unique within an apartment.
- All active household aliases are searchable automatically. A notification for a member-backed alias goes to that member's chat; for a non-Telegram alias it goes to every active household member's own chat.
- Neighbours find each other by typing a name. There is no list of all residents.
- The UI is plain Telegram: messages, inline keyboards, and typed replies. No Mini Apps, no web views, no HTML widgets.

## 2. Conventions

**Language:** Six interface languages: German (default and fallback), English, Russian, Ukrainian, Turkish, and Arabic. All user-facing strings live in one strings file, keyed by screen id, so every screen is translated consistently. The English copy below is the source copy; preserve meaning, placeholders, emoji, and callback_data in translations. Detect language from Telegram and let the member change it with `/language`. Apartment flat labels are operator-provided data: `address_label` is the canonical fallback and printed-invitation label, while optional per-language `address_labels` entries override it for a member's language. Missing entries fall back to `address_label`.

**Parse mode:** HTML for message text and photo captions. Only static copy may contain tags (`<b>` for headings, labels, and key values; `<i>` for standalone helper or warning footers). Every interpolated user or operator value must be escaped once before insertion, so names and notes are never interpreted as HTML or Markdown. Inline keyboard labels and callback toasts remain plain text.

**Formatting:** First lines or headings are bold, field labels are bold, and list rows use a `• ` prefix. Keep markers sparse: one-line confirmations and errors stay plain, and no Markdown is used.

**Messages:**
- A tap on an inline button edits the existing message (text and keyboard) instead of sending a new one. Telegram cannot convert a photo message into text, so replacing a photo screen with a text screen deletes the photo and sends the text screen as a new message.
- A typed reply cannot be edited, so the bot sends the next screen as a new message. Remove the keyboard from the previous prompt message when the reply is accepted, so no stale buttons remain.
- Always call `answerCallbackQuery` immediately for every callback, even when nothing changes.

**callback_data:** `area:action` or `area:action:id`, at most 64 bytes. IDs are internal numeric IDs of aliases, members, or packages, never names, flats, or list positions. Reference in section 8.

**Authorization:** check on the server that the user may act on the item in every callback (for example, only an active member of the recipient household may use `pkg:picked:<id>`). Never trust callback_data alone.

**Emoji:** buttons use the labels below, including emoji. Do not paraphrase labels or texts; translate them faithfully in other languages.

**Telegram limits:** message text up to 4096 characters, callback_data up to 64 bytes, search results capped at 5.

**Placeholders** are written `{like_this}`. Optional parts are marked "if set".

## 3. Commands

| Command | Description | Behaviour |
|---|---|---|
| `/start` | Entry point | Existing member: show `main_menu`. New user with a valid invitation deep link (`/start <token>`): validate the token without storing anything, then show `consent`. A missing, invalid, expired, revoked, or used token shows the same neutral message, "This invitation link is invalid or no longer available.", and never reveals household data. |
| `/menu` | Show the main menu | Show `main_menu` as a new message. Also clears any pending text input. |
| `/cancel` | Cancel text input | Clears any pending text input and shows `main_menu`. |
| `/language` | Change language | `/language` or `/language <code>` shows the language options; a valid supported code changes the member's language. |
| `/help` | Help and support | Active members see the `help` screen with their previous requests listed. If support is configured, it offers the `support_prompt` flow; otherwise it shows the unavailable notice. |

The former `/aliases`, `/alias`, `/pickup`, and `/invite` text commands are retired; use the `household` and `pickup` screens. Publish/unpublish is removed because all aliases are automatically searchable.

### Organizer-only support group binding

In a private group or supergroup containing only the organizer and the bot, the organizer sends `/support_group`. The bot checks that the sender is `organizer_telegram_user_id`, that the organizer is still an active member, and that `getChatMemberCount` is exactly 2 (organizer + bot, with the bot as group admin so Telegram counts it). It then stores the group chat ID and replies `Support group linked.` Otherwise it refuses and stores nothing. No invite link is created, stored, or shared. Before posting a ticket or relayed reply, the bot re-checks that the group has exactly 2 members and the organizer is still active; if not, it pauses delivery and notifies the organizer privately with the current member count. In a forum supergroup each new ticket is created as its own topic and posted there; if topic creation fails, the ticket fails closed and the organizer is notified privately. The organizer can send `/support_group_info` in the group to receive a private diagnostic with the count, forum status, bot identity, and administrator names; Telegram's Bot API cannot list regular non-admin members by name. Only the organizer's replies in that group are relayed; replies from anyone else are ignored.

### Organizer-only photo upload

When the configured organizer (`operator_settings.organizer_telegram_user_id`) sends a Telegram photo in a private chat, the bot replies with the selected size's `fileId` as plain copyable text. Selection uses the same rule as `operatorPlan` (largest width at most 1280 px, otherwise smallest available). The upload does not store a plan or change member state. Photo messages from anyone else, groups, an unset organizer setting, documents, and malformed photo arrays are ignored; logs never include the `fileId`.

## 4. Text input states

Some screens wait for a typed reply. The bot keeps one `awaiting` state per user.

| State | Set by screen | Accepts | Next |
|---|---|---|---|
| `name` | `name` | name | `flat_confirm` |
| `onboarding_name` | `flat_confirm` Back | name | `flat_confirm` |
| `search` | `received` | search text | `results` |
| `hh_add` | `household_add` | name | `household` |
| `hh_edit:<alias_id>` | `household_edit` | name | `household` |
| `times_edit` | `pickup_times_edit` | times text | `pickup` |
| `note_edit` | `pickup_note_edit` | note text | `pickup` |
| `support_new` | `support_prompt` | text or one photo, optional caption, up to 600 characters | `support_sent` |
| `support_reply:<thread_id>` | private reply prompt | text or one photo, optional caption, up to 600 characters | `support_reply_sent` |

- Any button tap, `/menu`, or `/cancel` clears the state.
- Text that arrives with no pending state gets this reply: "I didn't get that. Use the menu." with one button, `🏠 Menu` (`menu:main`).
- Invalid input keeps the state and sends the error message from section 9.

## 5. Screens

### consent

**Trigger:** `/start <token>` from a user with no account, after the invitation token has been validated.

**Text:**
> Welcome! This bot tells your neighbours when a package for them has arrived.
>
> It stores your name, your flat, and your Telegram ID. Neighbours can find you by name. Read the privacy policy before you continue.

**Keyboard:**

| Row | Label | Action | Leads to |
|---|---|---|---|
| 1 | 🔒 Privacy policy | URL button (opens the hosted policy, no callback_data) | external |
| 2 | ✅ I agree | `consent:yes` | `name` |

**Behaviour:** validate the invitation and keep its verified context in temporary state for up to 30 minutes so the agreement callback can resume onboarding. This state is linked to the Telegram user ID and includes the token digest and household/apartment context. No member account or consent record is created until the user taps "I agree". The physical invitation also carries the privacy notice link so it can be read before `/start`. If no policy URL is configured, do not save temporary state; show "Joining is temporarily unavailable. Please try again later." Then show `name` after agreement.

### name

**Trigger:** `consent:yes`.

**Text:**
> What's your name?
> Neighbours find you by it, so a first name is enough. You can change it later.

**Keyboard:** none. Sets state `name`.

**Behaviour:** on a valid name, atomically consume the pending invitation, create the active Telegram member, and create that member's own delivery alias with the given name. If the target household already has a non-Telegram alias with the same normalized name, adopt that alias as the member's own instead of creating a duplicate. If the normalized name is used by any other alias in the apartment, reject the name with the duplicate-name error and keep the invitation pending for a retry. The member's alias is auto-published and non-deletable while the member is active. Then show `flat_confirm` as a new message.

### flat_confirm

**Trigger:** valid name in `name`.

**Photo:** when the apartment has a floor plan, send it as a photo message with the text below as its caption. When no plan is stored, send the text as a normal message.

**Text:**

> Is this your flat?
> {flat}
>
> Your neighbours will see this floor plan to find your flat when they pick up a package from you.
>
> If this is wrong, contact the organizer:
> {organizer_contact}

`{flat}` is the apartment's address label in the member's language: its `address_labels` entry for that language when present, otherwise the `address_label` carried by the invitation. No separate flat field is stored. Omit the floor-plan paragraph when no plan is stored. When an organizer Telegram username is configured, `{organizer_contact}` is that username prefixed with `@`; otherwise it is the contact stored in `operator_settings`. If neither is set, show `If this is wrong, contact the organizer.` without the contact line.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | ✅ Yes, that's my flat | `onboarding:flat:confirm` | `main_menu` |
| 2 | ⬅️ Back | `onboarding:name:back` | `name` |

**Behaviour:** confirming finishes onboarding without changing the apartment record. A text confirmation is edited to `main_menu`; a photo confirmation deletes the plan photo and sends `main_menu` as a fresh text message. If plan photo delivery fails, fall back to the text confirmation without the floor-plan paragraph. Back returns to the `name` prompt so the member can change their own name: a valid new name updates the member's alias, notifies the other active household members, and shows `flat_confirm` again; an invalid or duplicate name keeps the prompt for retry. A photo confirmation is replaced with a fresh text `name` screen.

### main_menu

**Trigger:** `/start` or `/menu` for existing members, `onboarding:flat:confirm`, or `menu:main`.

**Text:**
> Hi <b>{name}</b>!
> <i>{flat}</i>
>
> What would you like to do?

`{flat}` is the apartment's address label in the member's language: its `address_labels` entry for that language when present, otherwise the `address_label` fallback. When no address label is available, omit the italic line and show the unformatted greeting.

**Keyboard** (two columns, three rows, then a full-width help row):

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | 📦 I received a package | `pkg:new` | `received` |
| 1 | 📬 My packages | `pkg:home` | `packages_hub` |
| 2 | 🏠 My household | `hh:open` | `household` |
| 2 | 🕒 Pickup times | `times:open` | `pickup` |
| 3 | ⚙️ Account | `acct:open` | `account` |
| 3 | 🔒 Privacy and legal | `legal:open` | `legal` |
| 4 | 🆘 Help | `support:open` | `help` |

### packages_hub

**Trigger:** `pkg:home`.

**Text:**
> <b>My packages</b>

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | 📬 Packages for me | `pkg:mine` | `mine` |
| 1 | 📤 Held by me | `pkg:held:1` | `held` |
| 2 | 📜 History | `hist:open` | `history` |
| 3 | ⬅️ Back | `menu:main` | `main_menu` |

### received

**Trigger:** `pkg:new`.

**Text:**
> Who is the package for?
> Type part of their name.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | ⬅️ Back | `menu:main` | `main_menu` |

Sets state `search`.

### results

**Trigger:** valid text while in state `search`.

**Text (matches found):**
> Pick the person:

**Text (no matches):**
> No match for "{query}". Check the spelling and try again.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| one row per match, up to 5 | `{name}` or `{name} · flat {flat}` | `pkg:for:<alias_id>` | `sent` |
| next | 🔍 Search again | `pkg:new` | `received` |
| last | ⬅️ Back | `menu:main` | `main_menu` |

In edit-recipient mode the match buttons use `pkg:reassign:<alias_id>`, Search again uses `pkg:edit:<package_id>`, and Back uses `pkg:held:1`.

**Search rules:**
- Search all active delivery aliases of active households in the caller's building. Aliases are published automatically; there is no publish opt-in. Matches include Telegram members' own aliases and non-Telegram occupant or organization aliases.
- Case-insensitive substring match anywhere in the alias label. Also ignore diacritics, so "Muller" finds "Müller" and "pani" finds "Al John Panic".
- Never list the searcher's own household.
- Show at most 5 results, and require at least 2 typed characters, so the whole building cannot be listed.
- Show `· flat {flat}` only when two or more results have the same displayed name. Otherwise show the name alone. `{flat}` is the apartment's address label in the searcher's language: `address_labels` when present, otherwise `address_label`.

### sent

**Trigger:** `pkg:for:<alias_id>`.

**Text:**
> {name} was notified that a package is waiting.

Use `{name} (flat {flat})` in the first line when the name was a duplicate in the results, with `{flat}` in the caller's language from `address_labels` or the `address_label` fallback. The sent screen does not show the recipient household's pickup times or note.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | ⬅️ Back to menu | `menu:main` | `main_menu` |

**Behaviour:** create a package record (holding household, recipient household, selected recipient alias, status `waiting`, created time) and send the notification in section 6: to the selected member if the alias belongs to a Telegram account, otherwise to every active member of the recipient household. The package record is persisted before sending. There is no notification-job outbox; send failures are logged without secrets. Never create a package for the caller's own household or an inactive recipient household. The floor plan is the holding apartment's plan: when that apartment has a plan, the notification is sent as a photo message with the plan image and the notification text as its caption. No separate plan message is sent and the notification does not include a plan button unless photo delivery falls back to text. The plan never appears in search results or logs. The holder cannot view the recipient apartment's plan.


### held

**Trigger:** `pkg:held:<page>`.

**Text (packages):**
> <b>Packages you're holding:</b>
>
> {for each package, newest first: "• For {recipient_label} · received {weekday} {HH:MM}"}

**Text (none):**
> No waiting packages.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| per package | ✏️ Change recipient | `pkg:edit:<package_id>` | `received` (edit mode) |
| per package | 🗑 Cancel package | `pkg:cancel:<package_id>` | `cancel_confirm` |
| next | ⬅️ Previous (page 2+) / Next ➡️ | `pkg:held:<page±1>` | `held` |
| last | ⬅️ Back | `pkg:home` | `packages_hub` |

**Behaviour:** show `waiting` packages where the caller's household is the holding household, newest `created_at` first, 10 per page. Any active member may manage them; callback data is revalidated server-side.

### edit_recipient

**Trigger:** `pkg:edit:<package_id>`.

Reuses the `received` search prompt and `results` screen in edit-recipient mode (match callbacks `pkg:reassign:<alias_id>`). On selection, revalidate that the package is still `waiting` and held by the caller's household, then update recipient household, alias, and label snapshot atomically. Send the new recipient the normal package waiting notification, and send the original recipients a tracked "A package listed for you is no longer waiting." notice (never revealing the new recipient). Selecting the same alias changes nothing and sends no notices. A race with pickup shows the refreshed held list.

### cancel_confirm

**Trigger:** `pkg:cancel:<package_id>`.

**Text:**
> <b>Cancel the waiting package for {recipient_label}?</b>

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | 🗑 Yes, cancel package | `pkg:cancelok:<package_id>` | `held` (on completion) |
| 2 | ⬅️ Back | `pkg:held:1` | `held` |

**Behaviour:** on confirm, atomically set `status='cancelled'` and `cancelled_at` only while still `waiting`, notify the original recipients with the tracked "A package listed for you is no longer waiting." notice, and show "Package cancelled." with Back to the held list and Menu. Stale callbacks refresh the held list without notifying.

### mine

**Trigger:** `pkg:mine`.

**Text (packages waiting):**
> <b>📬 Packages waiting for you:</b>
>
> {for each package, separated by a blank line:
> 📦 <b>Held by {holder_name}</b> (flat {holder_flat})
> 🕒 Received {weekday} {HH:MM}}

**Text (none):**
> No packages are waiting for you.

`{holder_name}` is the holding household's primary alias (the earliest-created active alias; never the reporting member's identity), or the holding apartment's address label when no alias remains. `{holder_flat}` is the holding household's apartment address label in the viewer's language: `address_labels` when present, otherwise `address_label`. Time is shown in Europe/Berlin.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| one row per package whose holding apartment has a plan | 🏠 Floor plan · {holder_name} | `pkg:plan:<package_id>` | `plan` |
| one row per package | ✅ Picked up from {holder_name} | `pkg:picked:<package_id>` | `mine` (refreshed) |
| last | ⬅️ Back | `pkg:home` | `packages_hub` |

**Behaviour:** any active member of the recipient household can mark a waiting package as `picked_up`; stale or repeated callbacks are harmless. The holder household cannot mark it picked up. On the first successful pickup, every active unpaused member of the holding household is notified per section 6. A package's notification message is deleted and the callback shows a detailed pickup confirmation toast (section 6). The floor plan row is shown only when the holding apartment has a plan; tapping it opens `plan` using the same authorized `pkg:plan:<package_id>` flow as the notification fallback.

### plan

**Trigger:** `pkg:plan:<package_id>` from `mine` or a fallback package notification.

**Photo:** the holding apartment's floor plan image, with the holding apartment's address label in the viewer's language (`address_labels` when present, otherwise `address_label`) as the caption.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | ⬅️ Back | `pkg:planback` | `mine` |

**Behaviour:** only an active member of the recipient household can open the plan. Opening it replaces the message that carried the button: send the captioned photo with the Back button, then delete the old message, so the chat does not gain an extra stacked screen that pushes earlier screens upward. If sending the photo fails, the old screen stays. The plan photo is not part of package history. Pressing Back deletes the plan photo and sends a fresh `mine` screen; if deleting the plan photo fails, `mine` is still sent.

### history

**Trigger:** `hist:open`.

**Text:**
> What would you like to see?

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | 📥 Received | `hist:received:1` | `history_received` |
| 1 | 📦 Held for others | `hist:held:1` | `history_held` |
| 2 | ⬅️ Back | `pkg:home` | `packages_hub` |

History is household-level: any active member of the household sees the same lists. It shows completed (`picked_up`) packages only; waiting packages stay in `Packages for me` and `Held by me`, and cancelled packages are not shown.

### history_received

**Trigger:** `hist:received:<page>`.

**Text (packages):**
> <b>Packages you received:</b>
>
> {for each package, newest first: "• Held by {holder_name} (flat {holder_flat}) · picked up {date} {HH:MM}"}

**Text (none):**
> No picked-up packages you received yet.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | ⬅️ Previous (only on page 2 and later) | `hist:received:<page-1>` | `history_received` |
| 1 | Next ➡️ (only when a further page exists) | `hist:received:<page+1>` | `history_received` |
| last | ⬅️ Back | `hist:open` | `history` |

**Behaviour:** show `picked_up` packages where the caller's household is the recipient household, newest `picked_up_at` first, 10 per page. `{holder_name}` is the holding household's primary alias, or the holding apartment's address label when no alias remains (for example an inactive household). `{holder_flat}` and a label fallback use the viewer's language (`address_labels` when present, otherwise `address_label`). `{date}` is `DD.MM.YYYY` in Europe/Berlin and `{HH:MM}` is the 24-hour pickup time in Europe/Berlin.

### history_held

**Trigger:** `hist:held:<page>`.

**Text (packages):**
> <b>Packages you held for others:</b>
>
> {for each package, newest first: "• For {recipient_label} · picked up {date} {HH:MM}"}

**Text (none):**
> No picked-up packages you held for others yet.

**Keyboard:** same Previous/Next/Back layout as `history_received`, with `hist:held:<page>` callbacks.

**Behaviour:** show `picked_up` packages where the caller's household is the holding household, newest `picked_up_at` first, 10 per page. `{recipient_label}` is the package's snapshotted `recipient_label`, so later alias renames or removals do not rewrite history.

### household

**Trigger:** `hh:open`, or after any household change.

**Text:**
> <b>Your household:</b>
>
> {aliases, one "• " line per alias; the caller's own alias as "{name} (you)", another Telegram member's alias as "{name} 📱", and non-Telegram aliases as "{name}"}
>
> <i>Neighbours can find everyone listed here by name. Every active member receives notifications in their own chat.</i>

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | ➕ Add person | `hh:add` | `household_add` |
| 1 | ✏️ Edit name | `hh:edit` | `household_rename` |
| 2 | ➖ Remove person | `hh:remove` | `household_remove` |
| 3 | ⬅️ Back | `menu:main` | `main_menu` |

Alias changes notify the other active household members. All aliases are searchable immediately.

### household_add

**Trigger:** `hh:add`.

**Text:**
> Who lives with you?
> Enter the name of a non-Telegram occupant, or invite a Telegram member with a link.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | 🔗 Invite with a link | `hh:invite` | delegated invitation |
| 2 | ⬅️ Cancel | `hh:open` | `household` |

Sets state `hh_add`. On a valid name, add a delivery alias for the non-Telegram occupant or organization (not a Telegram member), auto-published, and show `household` as a new message. A normalized name already used anywhere in the apartment is rejected and the `hh_add` state stays active. Tapping the invite button clears the pending `hh_add` state and shows the delegated-invitation link; accepting that link adds the Telegram member to the inviter's household automatically.

### household_rename

**Trigger:** `hh:edit`.

**Text:**
> Whose name do you want to change?

**Keyboard:** one row per household alias, label `{name}` (the caller's own alias as `{name} (you)`, another Telegram member's alias as `{name} 📱`), callback `hh:edit:<alias_id>`, leads to `household_edit`. Last row: ⬅️ Back (`hh:open`).

### household_edit

**Trigger:** `hh:edit:<alias_id>`.

**Text:**
> Enter the new name for {current_name}.

**Keyboard:** ⬅️ Cancel (`hh:open`). Sets state `hh_edit:<alias_id>`. On a valid name, update it and show `household` as a new message. If the alias belongs to the calling member, also update the name shown in `main_menu` and in search. A normalized name already used by another alias in the apartment is rejected and the `hh_edit` state stays active. Any household alias can be renamed but never emptied (see validation).

### household_remove

**Trigger:** `hh:remove`.

**Text (removable aliases exist):**
> Who should be removed?
> Telegram members' own names can't be removed; those members leave from Account.

**Text (no removable aliases):**
> No other names can be removed. Telegram members' names are removed by leaving from Account.

**Keyboard:** one row per removable alias (non-Telegram occupant or organization; never an alias backed by a Telegram member), label `{name}`, callback `hh:rm:<alias_id>`. Removal is immediate, with no confirmation, and then shows `household`. Last row: ⬅️ Back (`hh:open`).

**Rule:** aliases belonging to Telegram members are never listed here, and the server rejects `hh:rm` for them.

### pickup

**Trigger:** `times:open`, or after any change on this screen.

**Text:**
> <b>Your pickup info:</b>
>
> <b>Best times:</b>
> {times, or "Not set yet." if empty}
>
> <b>Note:</b>
> {note, or "No note yet." if empty}
>
> <i>Neighbours holding a package for you see this.</i>

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | 🕒 Edit times | `times:edit` | `pickup_times_edit` |
| 1 | 💬 Edit note | `times:note` | `pickup_note_edit` |
| 2 | 🗑 Remove note (only if a note is set) | `times:note:rm` | `pickup` (refreshed) |
| 3 | ⬅️ Back | `menu:main` | `main_menu` |

Times and note are free text for the pilot. Changes apply to the household's pickup info. When a package connects two households, only the holding household's pickup info is shown to the recipient in the package notification; the holder does not see the recipient's pickup info.

### pickup_times_edit

**Trigger:** `times:edit`.

**Text:**
> When can you pick up packages?
> Current: {times}

Leave out the "Current" line if no times are set.

**Keyboard:** ⬅️ Cancel (`times:open`). Sets state `times_edit`. On valid text, save and show `pickup` as a new message.

### pickup_note_edit

**Trigger:** `times:note`.

**Text:**
> Write a note for whoever holds your package.
> Current: {note}
>
> Neighbours holding your package can see it. Don't include anything sensitive, like when you're away.

Use "Example: Please ring twice." in place of the "Current" line if no note is set.

**Keyboard:** ⬅️ Cancel (`times:open`). Sets state `note_edit`. On valid text, save and show `pickup` as a new message.

### account

**Trigger:** `acct:open`.

**Text:**
> Account

If notifications are paused, append:
> Notifications are paused.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| 1 | ⏸ Pause notifications (or `▶️ Resume notifications` when paused) | `acct:pause` / `acct:resume` | `account` (refreshed) |
| 1 | 🗑 Delete my data | `acct:delete` | `account_delete_confirm` |
| 2 | ⬅️ Back | `menu:main` | `main_menu` |

**Behaviour:** pause and delete are member-level; other household members are unaffected. Pausing stops notifications to this member and hides this member's own alias from search; resuming restores both. Nothing is deleted. Delete leads to `account_delete_confirm`.

### account_delete_confirm

**Text:**
> Delete your account and leave your household?
> This removes your name alias and your access, and unlinks your Telegram ID from your consent record. If you are the last member, your household is deactivated, its aliases are removed, and waiting packages are cancelled. It can't be undone.

**Keyboard:** `🗑 Yes, delete everything` (`acct:delete:confirm`), then `⬅️ Cancel` (`acct:open`).

**Behaviour:** on confirm, leave the household per ADR 0009: remove the member and their alias, and notify remaining active household members. If this was the last member, deactivate the household, remove all household aliases, revoke unused delegated invitations, and cancel waiting packages with holders notified. Remove the link between the consent record and the Telegram ID. Packages already picked up stay under retention. Then show: "Your data was deleted. Send /start to join again." with no keyboard.

### legal

**Trigger:** `legal:open`.

**Text:**
> Privacy and legal

**Keyboard:**

| Row | Label | Action | Leads to |
|---|---|---|---|
| 1 | 🔒 Privacy policy | URL button | external |
| 1 | 📄 Terms of use | URL button | external |
| 2 | ⬅️ Back | `menu:main` | `main_menu` |

The policy and terms are hosted pages, so these are URL buttons, not callbacks.

### help

**Trigger:** `support:open` or `/help`.

**Text (support configured):**
> Need help? Send your question in this private chat. Only the organizer sees your request.

**Text (not configured):**
> Help is temporarily unavailable. Please try again later.

When the member has previous requests, both variants append a `<b>Your support requests:</b>` heading. Previous requests are listed even when support is temporarily unconfigured.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| per request | `{date} · open\|closed` | `support:view:<thread_id>_1` | `support_thread` |
| paging | previous/next | `support:list:<page>` | `help` |
| configured only | 💬 Ask for help | `support:new` | `support_prompt` |
| last | ⬅️ Back | `menu:main` | `main_menu` |

The request list is paginated 5 per page, newest updated first, with previous/next buttons when needed.

### support_thread

**Trigger:** `support:view:<thread_id>_<page>` from `help`.

**Text:**

> <b>Support request</b> · open|closed
>
> <b>You|Support</b> · {time}
> {text or 📷 Photo plus caption}

Message blocks are chronological and the transcript is paginated 5 messages per page. The photo marker `📷 Photo` appears before its caption when a message was a photo. Legacy threads without stored messages show `No messages are saved for this request.` instead of message blocks.

**Keyboard:**

| Row | Label | callback_data | Leads to |
|---|---|---|---|
| paging | ⬅️ Older / Newer ➡️ | `support:view:<thread_id>_<page>` | `support_thread` |
| open, configured | ↩️ Reply | `support:reply:<thread_id>` | `support_prompt` |
| open | ✅ Close request | `support:close:<thread_id>` | `support_closed` |
| last | ⬅️ Back | `support:open` | `help` |

Closed requests are read-only and are not reopened; a member starts a new request instead.

### support_prompt

**Trigger:** `support:new` or the Reply button on a support reply.

**Text:**
> Write your question. You can also send a photo with or without text.

For a reply, the text is `Write your reply. You can also send a photo with or without text.` Sets the awaiting state. The resident sends text or one photo with optional caption, up to 600 characters. The bot creates an open support ticket, posts the resident's name, flat, text, and optional photo into the organizer-only support group (creating a forum topic for the ticket when the group is a forum), and shows the sent screen. Only the organizer can see the ticket. If support is unavailable, the group is not organizer-and-bot only, or a forum topic cannot be created, the bot shows the unavailable notice and sends nothing to the group.

### support_sent

**Trigger:** after a ticket or follow-up is posted.

**Text:**
> Your request was sent. Replies will appear here.

For a follow-up: `Your reply was sent.` Keyboard: `✅ Close request` (`support:close:<thread_id>`) and `⬅️ Back` (`menu:main`).

### support_reply

**Trigger:** organizer reply in the support group (in a forum, any organizer message in the ticket topic or a Telegram reply to a tracked bot message).

**Text:**
> <b>💬 Support replied:</b>
>
> {message}

For a photo reply the text is used as the caption. Delivered replies are stored in the request transcript. Keyboard: `↩️ Reply` (`support:reply:<thread_id>`) and `✅ Close request` (`support:close:<thread_id>`).

### support_closed

**Trigger:** `support:close:<thread_id>` by the resident or organizer, account deletion, or 7-day inactivity.

**Text:**
> Your support request was closed.

Keyboard: `⬅️ Back` (`menu:main`). Closed tickets ignore further group replies and auto-close after 7 days without activity. Closed ticket metadata and its stored conversation are deleted after 90 days.

## 6. Messages sent to other users

### Package notification

Sent when a neighbour selects an alias in `results`: to the selected member if the alias belongs to a Telegram account, otherwise to every active, unpaused member of the recipient household.

**Photo:** when the holding apartment has a plan, the notification is sent as one photo message with that plan image and the text below as the caption. No separate plan message is sent. If photo delivery fails, fall back to the text message below with a `🏠 View floor plan` button (`pkg:plan:<package_id>`), which opens the `plan` screen and replaces the notification.

**Text:**
> <b>📦 A package for {person_name} is waiting at {holder_name} (flat {holder_flat}).</b>
>
> <b>Best pickup times:</b>
> {holder_times}
>
> <b>Note from {holder_name}:</b>
> {holder_note}

`{person_name}` is the selected recipient alias. `{holder_name}` is the holding household's primary alias, or the holding apartment's address label when no alias remains. `{holder_flat}` is the holding household's apartment address label in the recipient member's language (`address_labels` when present, otherwise `address_label`). Leave out the "Best pickup times" block if the holding household has no times set, and the "Note" block if it has no note set. Times and note come from the holding household's pickup info.

**Keyboard:**

| Row | Label | callback_data |
|---|---|---|
| 1 | ✅ Picked up | `pkg:picked:<package_id>` |
| 1 | 📬 Packages for me | `pkg:mine` |

After "Picked up", delete that message (text or photo) and answer the callback with a plain-text toast: "✅ Picked up package for {person_name} from {holder_name} (flat {holder_flat})." `{holder_name}` and `{holder_flat}` use the recipient member's language and address-label fallback as above. The toast is capped at Telegram's 200-character callback limit. If deletion fails, edit the message to the same text with a single `🏠 Menu` button. When the holder details cannot be resolved, use "✅ Marked as picked up." Pickup from `Packages for me` refreshes that screen and shows the same toast without deleting it. From a photo notification, "Packages for me" opens a fresh text screen. Any active member of the recipient household may mark the package picked up; stale copies in other chats stay harmless and revalidate authorization server-side.

### Delegated invitation

Shown after `hh:invite` from an active member as two messages. First, edit the prompt to the owner-facing instruction, with a back-to-household button:

> Forward the next message to the person you want to add to your household.

Then send a separate forwardable message with no inline keyboard:

> Hi! I'm using PaketPing. When a neighbour takes in a package for you, the bot lets you know — and when you take one in for them, it lets them know too. Join here:
>
> {link}
>
> Works once · expires in 48 hours

If the invitation cannot be created, edit the message to: "Couldn't create an invitation. Please try again."

### Household and package status messages

HTML parse-mode messages with no keyboard, sent to affected active, unpaused members:
- When a member joins a household: "A new member joined your household."
- When a member leaves a household that stays active: "A member left your household."
- When the organizer revokes a member from a household that stays active: "A member was removed from your household."
- When a waiting package is marked picked up: "✅ {person_name} marked the package as picked up." Sent to every active, unpaused member of the holding household; `{person_name}` is the package's selected recipient alias.
- When a waiting package is cancelled because a household was deactivated: "📦 A waiting package was cancelled because a household was deactivated."
- When a holder cancels or reassigns a waiting package: "A package listed for you is no longer waiting." Sent to the original recipients only; never reveals the new recipient.

Each status message is tracked and best-effort deleted on the recipient's next private message or button tap, so it does not stay as a leftover message pushing the bot UI upward. Deletion failures are ignored, and tracking expires after 48 hours. Package waiting notifications are tracked separately and best-effort deleted on pickup, holder cancel or reassign, and household-deactivation cancellation; when holder cancel/reassign cannot delete an old notification, the neutral "A package listed for you is no longer waiting." notice is sent.

Never include the sender, the carrier, tracking numbers, or the contents of a package in any message.

### Support group messages

The configured support group contains only the organizer and the bot. In a forum supergroup the bot creates a topic per ticket named `Support: {name} ({flat})` (truncated to 128 characters) and posts there with `message_thread_id`; plain groups post directly. A new ticket is posted as `Support request from <b>{name}</b> (flat {flat}):` followed by the resident's text, or as a photo with that text as its caption, with a `Close request` button (`support:close:<thread_id>`). A resident follow-up is posted as a reply to the ticket (in the same topic when present) with `Reply from <b>{name}</b> (flat {flat}):` and the text, or as a photo reply. Only the organizer's messages in the ticket topic or Telegram replies to a tracked bot message (text or one photo with optional caption) are relayed privately. Delivered resident and organizer messages (text/caption, optional Telegram photo file ID, role, timestamp) are stored in support_messages for the member transcript and deleted with the thread 90 days after close; image bytes are never stored and logs never contain text or file IDs.

## 7. Navigation

Every sub-screen has a way back to `main_menu` (`menu:main`, or a Cancel button to its parent screen).

```mermaid
flowchart TD
  start(["/start <token>"]) -->|new user, valid token| consent
  start -->|existing user| main_menu
  consent -->|consent:yes| name
  name -->|text| flat_confirm
  flat_confirm -->|onboarding:name:back| name
  flat_confirm -->|onboarding:flat:confirm| main_menu

  main_menu -->|pkg:new| received
  received -->|text| results
  results -->|pkg:for:alias_id| sent
  results -->|pkg:new| received
  results -->|pkg:reassign:alias_id| held
  results -->|pkg:edit:package_id| received

  held -->|pkg:edit:package_id| received
  held -->|pkg:cancel:package_id| cancel_confirm
  cancel_confirm -->|pkg:cancelok:package_id| held

  main_menu -->|pkg:home| packages_hub
  packages_hub -->|pkg:mine| mine
  packages_hub -->|pkg:held:page| held
  packages_hub -->|hist:open| history
  mine -->|pkg:picked:package_id| mine
  mine -->|pkg:plan:package_id| plan
  plan -->|pkg:planback| mine

  history -->|hist:received:page| history_received
  history -->|hist:held:page| history_held
  history_received -->|hist:received:page| history_received
  history_held -->|hist:held:page| history_held

  main_menu -->|hh:open| household
  household -->|hh:add| household_add
  household_add -->|hh:invite| delegated_invitation
  household -->|hh:edit| household_rename
  household_rename -->|hh:edit:alias_id| household_edit
  household -->|hh:remove| household_remove

  main_menu -->|times:open| pickup
  pickup -->|times:edit| pickup_times_edit
  pickup -->|times:note| pickup_note_edit

  main_menu -->|acct:open| account
  account -->|acct:delete| account_delete_confirm
  main_menu -->|legal:open| legal
  main_menu -->|support:open| help
  help -->|support:new| support_prompt
  help -->|support:view:thread_id_page| support_thread
  help -->|support:list:page| help
  support_prompt -->|text/photo| support_sent
  support_thread -->|support:reply:thread_id| support_prompt
  support_thread -->|support:close:thread_id| support_closed
  support_reply -->|support:reply:thread_id| support_prompt
  support_reply -->|support:close:thread_id| support_closed
```

## 8. callback_data reference

| callback_data | Meaning |
|---|---|
| `consent:yes` | User agrees to the privacy policy |
| `onboarding:flat:confirm` | User confirms the invitation's apartment flat |
| `onboarding:name:back` | Return from flat confirmation to the name prompt to change the member's name |
| `menu:main` | Show the main menu |
| `pkg:new` | Start a new "I received a package" search |
| `pkg:home` | Show the My packages hub |
| `pkg:for:<alias_id>` | Notify the household owning this alias |
| `pkg:held:<page>` | Show waiting packages my household is holding |
| `pkg:edit:<package_id>` | Change a waiting package's recipient |
| `pkg:reassign:<alias_id>` | Reassign the waiting package in edit mode to this alias |
| `pkg:cancel:<package_id>` | Ask to cancel a waiting package |
| `pkg:cancelok:<package_id>` | Confirm cancelling a waiting package |
| `pkg:mine` | Show packages waiting for my household |
| `hist:open` | Show the history chooser |
| `hist:received:<page>` | Show received package history page |
| `hist:held:<page>` | Show held-for-others package history page |
| `pkg:picked:<package_id>` | Mark a package as picked up |
| `pkg:plan:<package_id>` | Open the holding apartment floor plan screen for a recipient household member in package context (notification fallback and `Packages for me`) |
| `pkg:planback` | Close the floor plan screen and show `Packages for me` |
| `hh:open` | Show the household |
| `hh:add` | Add a non-Telegram delivery alias or invite a Telegram member |
| `hh:invite` | Issue a 48-hour delegated invitation link |
| `hh:edit` | Choose an alias to rename |
| `hh:edit:<alias_id>` | Rename this alias |
| `hh:remove` | Choose a removable alias to remove |
| `hh:rm:<alias_id>` | Remove this non-Telegram alias (never a member alias) |
| `times:open` | Show pickup times and note |
| `times:edit` | Edit pickup times |
| `times:note` | Edit the note |
| `times:note:rm` | Remove the note |
| `acct:open` | Show the account screen |
| `acct:pause` / `acct:resume` | Pause or resume notifications for this member |
| `acct:delete` | Ask to delete the account |
| `acct:delete:confirm` | Confirm deleting the account and leaving the household |
| `legal:open` | Show privacy and legal |
| `support:open` | Show the help screen |
| `support:new` | Start a support request |
| `support:list:<page>` | Show a page of previous support requests |
| `support:view:<thread_id>_<page>` | Open a page of a support request transcript |
| `support:reply:<thread_id>` | Answer a support reply |
| `support:close:<thread_id>` | Close a support request |

## 9. Validation and error messages

| Input | Rule | Error message |
|---|---|---|
| Name (own, household alias) | Trim whitespace. 1 to 50 characters. Cannot be empty. Normalized name must be unique across all aliases in the apartment (case, spacing, and diacritics ignored). | Empty: "Enter a name". Too long: "Name must be 1 to 50 characters". Duplicate: "That name is already used in this apartment. Please choose another." |
| Search text | Trim whitespace. 2 to 50 characters. | Too short: "Type at least 2 letters". Too long: "Type at most 50 letters" |
| Pickup times | Trim whitespace. 1 to 200 characters. | Empty: "Enter your pickup times". Too long: "Keep it under 200 characters" |
| Note | Trim whitespace. 1 to 200 characters. Remove it with the "Remove note" button, not by sending empty text. | Empty: "Enter a note". Too long: "Keep it under 200 characters" |
| Support message | Text or one photo with optional caption. Trimmed text 0 to 600 characters; photo-only is allowed, empty text-only is not. | "Send a message or photo, up to 600 characters." |

Errors are sent as a new message. The input state stays active so the user can retype. A transient invitation-lock conflict keeps the state and replies "Please try again." A rate-limited search keeps the state and replies "Too many searches. Please try again later."

## 10. Not yet designed, and open questions

1. **Unpicked packages.** No reminders or expiry are defined; waiting packages stay open (ADR 0012 amended).
2. **Notification send failures.** Notifications are sent directly with no durable outbox; the sender screen still shows the standard "was notified" message. Failure copy/logging rules beyond redacted server logs are not designed.
3. **Imprint and contact.** The `legal` screen may need an imprint or contact link, depending on the legal check for the pilot.
4. **Translation.** All new screens, labels, texts, and errors need German, Russian, Ukrainian, Turkish, and Arabic translations; English copy above is the source copy.

Resolved during alignment: flat is confirmed from the invitation's apartment address label, using the member's language with `address_label` fallback (no building invite links); pause/delete are member-level; deleting the last member cancels waiting packages; all household aliases are auto-published; the holder household is notified when a package is marked picked up; `/aliases` and `/pickup` are retired.

## 11. Notes for the coding AI

- Implement each screen as one handler, and keep all texts and button labels in the strings file. Do not hard-code texts in handlers.
- Do not change texts, labels, or callback_data without changing this file first.
- Keep the callback_data scheme in section 8, and parse it in one place.
- Multiple Telegram members may share a household; there is no owner role. Each member's own alias can be renamed but never removed; other members are removed only by leaving/deleting their own account.
- All household aliases are searchable; do not add publish/unpublish or visibility opt-in.
- Package statuses are `waiting`, `picked_up`, and `cancelled` (household deactivation or holder cancel). Any active holding-household member may cancel or reassign a waiting package; completed history is immutable. History lists only `picked_up` packages and is retained until the household is deleted. There is no parcel count, report message thread, or notification-job outbox.
- Do not add Mini Apps, web views, or HTML widgets.
