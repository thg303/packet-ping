# PaketPing Resident Guide

PaketPing is a private Telegram bot for your building. When a neighbour accepts a package addressed to you, they can let you know in the bot without exchanging phone numbers or joining a group. You can then pick up the package and mark it as picked up.

The interface is available in German, English, Russian, Ukrainian, Turkish, and Arabic. German is the default; the bot detects your Telegram language and you can change it at any time. Apartment flat labels appear in your interface language when the organizer provided a translation, otherwise in the building's canonical label.

## Joining

1. You receive a sealed invitation for your apartment. Open the link in Telegram, or send `/start <token>` to the bot.
2. Read the consent screen and tap `✅ I agree`. The bot shows the privacy policy link and stores nothing before you agree.
3. Enter your name. Neighbours will find you by this name, so a first name is enough. You can change it later.
4. Check the name, flat, and floor plan shown on screen. If they are correct, tap `✅ Yes, that's my flat`. If the name is wrong, tap `⬅️ Back` to return to the name prompt and enter it again. If the flat is wrong, contact the organizer at the `@username` shown on screen.

An invitation is single-use and expires after 14 days. A missing, expired, used, or invalid link shows the same message: "This invitation link is invalid or no longer available." Contact the organizer for a new one.

## Main menu

The menu has these actions:

- `📦 I received a package` — tell a neighbour that you are holding a package for them.
- `📬 Packages for me` — see packages waiting for your household and mark them picked up.
- `📜 History` — see packages your household received and held for others.
- `🏠 My household` — manage the names neighbours can search for.
- `🕒 Pickup times` — set when you can receive packages and an optional note.
- `⚙️ Account` — pause notifications or delete your account.
- `🆘 Help` — ask the organizer for help or send the support command `/help`.

Send `/menu` to show the menu again. Send `/cancel` to cancel a text prompt. Any button tap also cancels a pending text prompt.

## Help and support

Tap `🆘 Help` or send `/help`, then `💬 Ask for help`. Write a question or send one photo with an optional caption (up to 600 characters). The bot sends your name, flat, message, and optional photo to the organizer's private support group. Only the organizer can see and reply to it; other residents cannot access it. Replies arrive in this chat with `↩️ Reply` and `✅ Close request` buttons. You can reply with text or one photo, and either side can close the request. Requests close automatically after 7 days without activity. Do not send unnecessary sensitive details in support photos.

## Reporting a package you received

1. Tap `📦 I received a package`.
2. Type at least two letters from anywhere in the recipient's name and send it. Search ignores case and German diacritics, so "Muller" finds "Müller" and "pani" finds "Al John Panic", and does not show your own household.
3. Pick the recipient from up to five results. If several neighbours share a name, the flat is shown to help you choose the right one.
4. The recipient is notified: if you picked a name that belongs to a Telegram member, only that member is notified; if you picked a name without a Telegram account, every active member of the household is notified. The notification also shows your household's pickup times and note when set, and includes your apartment's floor plan as the notification photo when a plan is stored so they can find where to pick up the package.

If you cannot find the recipient, do not guess. Leave the package as usual or speak to neighbours directly.

## Packages for you

Tap `📬 Packages for me` to see packages waiting for your household, including who is holding each one, their flat, and when it was received. When the holding flat has a floor plan, tap `🏠 Floor plan · …` to open the plan with the flat as its caption and a `⬅️ Back` button to return to your packages. When you have collected a package, tap `✅ Picked up from …`.

Any active member of your household can mark a package as picked up. The notification message is then deleted and a short confirmation shows which package was picked up. The active members of the household holding the package are notified that it was picked up.

Picked-up packages stay in your household's history until the household is deleted. Waiting packages stay visible until marked picked up.

## Package history

Tap `📜 History` to see packages your household received and packages your household held for others. Both lists show picked-up packages only, newest first, 10 per page. Waiting packages stay in `📬 Packages for me`.

History belongs to the household, so every active member sees the same lists. Names shown for recipients are the names selected when the package was reported, so later renames do not change the history.

## Pickup times and note

Tap `🕒 Pickup times` to tell neighbours when you can receive packages, for example "Weekdays after 18:00". You can also write a short note, for example "Please ring twice". Neighbours holding a package for you see this information only after they report a package for your household; when you hold a package for a neighbour, their notification shows your pickup times and note. It never appears in name search.

Times and note are free text. Do not include anything sensitive, such as periods when you are away. Remove a note with `🗑 Remove note`.

## Your household

A household is the delivery and notification unit inside your apartment. An apartment can have several households. A household can have several Telegram members, and there is no owner: every active member can manage names. Each Telegram member's own name is listed as `{name} (you)` and can be renamed, but not removed while that member is active. Names must be unique within your apartment.

Tap `🏠 My household` to:

- `➕ Add person` — add a non-Telegram occupant or an organization as a searchable name.
- `✏️ Edit name` — rename any name in the household, including your own.
- `➖ Remove person` — remove a non-Telegram name. Telegram members' own names are removed by leaving from Account.

All names in your household are searchable by neighbours in the building immediately. Changes notify your other active household members. A non-Telegram name or rename that duplicates another alias in your apartment is rejected; choose another.

## Inviting another member of your household

If another occupant of your household uses Telegram, open `🏠 My household` → `➕ Add person` → `🔗 Invite with a link`. The bot gives you a 48-hour single-use link to share with that person. They join the same household through the same consent and name steps, and existing members are notified. Share the link only with the person who should join.

If someone leaves or loses access, a remaining member can issue a new invitation link the same way. Only the organizer can remove another person's access.

## Pausing and deleting your account

Tap `⚙️ Account`:

- `⏸ Pause notifications` stops notifications to you and hides your own name from search. Your household, its other members, and its packages are unaffected. Tap `▶️ Resume notifications` to restore both.
- `🗑 Delete my data` removes you from the household and deletes your own name and access. Other active household members are notified, and the link between your consent record and your Telegram ID is removed. If you are the last member, the household is deactivated, its names are removed, and waiting packages are cancelled with the other households notified. Picked-up packages remain until the household is deleted. This cannot be undone; to join again you need a new invitation.

## Changing the language

Send `/language` to see the available codes, or send `/language de`, `en`, `ru`, `uk`, `tr`, or `ar` to switch directly.

## Commands

- `/start` — open the bot or redeem an invitation link.
- `/menu` — show the main menu.
- `/cancel` — cancel a text prompt and show the main menu.
- `/language` — choose the interface language.

Use the `🏠 My household` and `🕒 Pickup times` screens to manage names, invite members, and manage pickup info; the former `/aliases`, `/alias`, `/pickup`, and `/invite` commands are retired.
