# PaketPing Operator Guide

Operational guide for the organizer of the single-building pilot. It covers deployment, provisioning, physical invitations, plan images, revocation, retention, and recovery. Resident behaviour is in `docs/resident-guide.md`; product and security decisions are in `paketping-spec.md`, `UI_SPEC.md`, `docs/architecture.md`, and `docs/adr/`.

Use synthetic data on the isolated test bot first. Never put real resident data, tokens, or credentials in tests, logs, or the repository.

## 1. Prerequisites and deployment

- Node.js with npm, the project dependencies installed, and the `tgcloud` CLI (`npx tgcloud`).
- Link the bot once with `npx tgcloud login`. Credentials are stored in the git-ignored `.tgcloud/credentials`; never paste or commit the token.
- Deploy code and schema from the repository root:

```sh
npm test
npx tgcloud push
npx tgcloud migrate --dry-run
```

Review the dry run. Apply only reviewed, safe additive changes:

```sh
npx tgcloud migrate --safe
```

- `push` deploys code and schedules atomically and never changes data. `migrate` is separate. There are no down migrations; rollback is redeploying the previous revision with `push` plus a forward-fix migration if needed.
- Before using the real bot, set the consent policy version in `tgcloud/lib/config.js` and configure the hosted privacy policy URL and the organizer contact in the bot database after migration:

```sh
npx tgcloud run tasks/operatorPolicyUrl '{ privacyPolicyUrl: "https://your-unlisted-policy-url" }'
npx tgcloud run tasks/operatorContact '{ organizerContact: "Organizer, organizer@example.test" }'
npx tgcloud run tasks/operatorOwner '{ ownerTelegramUserId: 123456789 }'
```

Check the stored values at any time with:

```sh
npx tgcloud run tasks/operatorSettings '{}'
```

`operatorSettings` prints `privacyPolicyUrl`, `organizerContact`, and `ownerTelegramUserId` (`null` when unset). `operatorWipe '{ "keepSettings": true }'` keeps these settings, including the owner ID; the default wipe removes them.

The policy task validates HTTPS and its own logs and return value omit the URL. `tgcloud run` may echo task input locally, so keep its output and shell history private. The URL is not stored in public source, but anyone who receives the link can forward it. Configure the host with `X-Robots-Tag: noindex, nofollow` or an equivalent robots meta tag; this discourages indexing but does not restrict access. Make sure residents can open the notice before agreeing, and bump the consent policy version when it changes.

Keep `docs/privacy-policy-draft.md` as the placeholder-only template. Copy it locally to `docs/privacy-policy-final.md`, replace the placeholders, and remove the review notes before publishing. The final file is git-ignored; do not force-add it to the public repository.
- Before reporting a change done, run `npm run check:bot` (tests, `push`, `migrate --dry-run`) and the relevant synthetic `npx tgcloud run ...` checks against the isolated test bot.

## 2. Provisioning keys

Provisioning uses stable operator-chosen keys:

- `buildingKey`, apartment `key`, `mailboxKey`, and `requestId` match `[A-Za-z0-9][A-Za-z0-9._-]{0,63}`.
- `floor` is 1–32 characters, `addressLabel` is 1–160 characters.
- Keep keys neutral. Do not put resident names, aliases, or other personal data in keys; keys are operational identifiers, not resident records.
- Provisioning is idempotent: identical retries are no-ops; changing immutable data for an existing key fails with a conflict. Existing records are never updated by provisioning.

## 3. Provision the building, apartments, and households

One run accepts a building with 1–200 apartments and at most 500 households. Every household belongs to its apartment and is created in status `pending` until the first invitation is redeemed.

```sh
npx tgcloud run tasks/operatorProvision '{
  "buildingKey": "pilot-building",
  "apartments": [
    {
      "key": "apt-01",
      "floor": "1",
      "addressLabel": "Example entrance, apartment 01",
      "households": [
        { "mailboxKey": "apt-01-a" },
        { "mailboxKey": "apt-01-b" }
      ]
    }
  ]
}'
```

- `households` may be empty for an apartment without mailboxes yet; add them in a later run with new keys.
- `addressLabel` is the flat shown to residents. Floor and plan belong to the apartment, not the household.
- Apartment keys are unique per building; mailbox keys are unique across the whole building.

## 4. Issue physical invitations

Each bootstrap invitation is single-use and valid for 14 days. You need one per mailbox. Run invitation issuance locally; raw deep links are printed only to local stdout between `PAKETPING_INVITATION_V1` markers.

```sh
npx tgcloud run tasks/operatorInvite '{
  "buildingKey": "pilot-building",
  "requestId": "bootstrap-2026-01",
  "mailboxKeys": ["apt-01-a", "apt-01-b"]
}'
```

- `organizerContact` and `privacyNoticeUrl` are optional here: they fall back to the values stored with `operatorContact` and `operatorPolicyUrl`. Pass one to override the stored value for a single run; if neither the input nor the stored value is set, the run fails. The organizer contact is printed on the invitation, and the privacy notice URL is shared with residents, who can forward it. Do not commit the real URL to the public repository.
- Print or copy each complete printable block, place each invitation in the correct sealed/folded envelope in the matching mailbox, and keep the offline mapping to the mailbox. Do not save raw links in shared logs, issues, or the repository.
- Idempotency: retries with the same `requestId` return `already_processed` and print nothing. A new `requestId` for a household that already had a bootstrap invitation returns `already_issued` and prints nothing.
- Replacement: to revoke the open invitation and create a fresh one, use a new `requestId` with `"replace": true`. The prior open bootstrap invitation is revoked first; only the new link is valid. Repeating the same replacement request is safe.
- Invitations are issued only for `pending` households. Once a household is active, additional members are invited by an existing member with `🏠 My household` → `➕ Add person` → `🔗 Invite with a link` in the bot (48-hour single-use delegated invitation).

## 5. Upload an apartment floor plan

To obtain a Telegram `fileId` for this bot, configure the owner with `operatorOwner` and send the plan photo to the bot in a private chat from the owner's account. The bot replies with the selected size's `fileId` as plain text; it does not store the plan itself. Other accounts, groups, documents, and malformed photos are ignored. Telegram `fileId`s are bot-specific, so a file ID from another bot cannot be used.

The task picks the largest Telegram size at most 1280 px wide (or the smallest available if larger), downloads the bytes, and stores them as the apartment blob with `plan_file_id` as a resend cache. It accepts either a `fileId` or a `photo` array from a Telegram photo message:

```sh
npx tgcloud run tasks/operatorPlan '{
  "buildingKey": "pilot-building",
  "apartmentKey": "apt-01",
  "fileId": "SYNTHETIC_TELEGRAM_FILE_ID"
}'
```

- Outcomes: `stored` (first plan), `replaced` (plan changed), `unchanged` (identical blob and file ID).
- The plan is viewable only by active members of a holding household from the `sent` package context; it never appears in search results, notifications, or logs.
- Plans are stored in the database with no backup; a database loss requires re-uploading them.

## 6. Revoke a member

Only the organizer revokes another member. Revocation is idempotent and takes the building key, mailbox key, and the member's numeric Telegram user ID.

```sh
npx tgcloud run tasks/operatorRevoke '{
  "buildingKey": "pilot-building",
  "mailboxKey": "apt-01-a",
  "telegramUserId": 123456789
}'
```

- The member is marked revoked, loses access immediately, and their member-backed alias is removed. Unused delegated invitations they issued are revoked, and remaining active household members are notified.
- If the revoked member was the last active member, the household is deactivated: all household aliases are removed, unused delegated invitations are revoked, and waiting packages involving the household are cancelled with the other households notified.
- Outcomes: `revoked`, `revoked_deactivated`, or `already_revoked`. Safe failures include `BUILDING_NOT_FOUND`, `HOUSEHOLD_NOT_FOUND`, `MEMBER_NOT_FOUND`, and `MEMBER_REVOKE_RACE`.

## 7. Recovery and household changes

- If a household still has an active member, that member issues a delegated invitation (`🏠 My household` → `➕ Add person` → `🔗 Invite with a link`) for a replacement or additional Telegram account.
- If a member cannot access their Telegram account, revoke that member with `operatorRevoke` first so the account conflict is cleared, then have a remaining member issue a delegated invitation.
- If no active member remains, the household becomes `inactive` and its aliases are removed. The current operator tasks only issue bootstrap invitations to `pending` households and do not reactivate an `inactive` household; do not promise organizer recovery for a fully deactivated household until that flow exists.
- Conflicting claims are resolved offline by the organizer. The bot never transfers a household by name or old token.

## 8. Retention, cleanup, and the hourly schedule

`tgcloud.jsonc` schedules `tasks/cleanup.js` hourly in UTC. It enforces ADR-0015/ADR-0024 retention:

- Picked-up and cancelled packages are deleted 30 days after `picked_up_at` or `cancelled_at`.
- Expired, consumed, and revoked invitations and redacted security logs are deleted after 90 days.
- Waiting packages are kept while open; there is no automatic expiry or reminder.
- Orphaned rows and stale aliases are swept; consent records are retained with timestamp and policy version, account deletion clears the Telegram user ID link, and unlinked consent records are deleted 3 years after consent.

You can run cleanup manually with `npx tgcloud run tasks/cleanup '{}'`. There are no backups or off-platform copies by decision; a database loss means re-provisioning households, reprinting invitations, and re-uploading plans.

## 9. Test-bot wipe

`tasks/operatorWipe.js` deletes all application database rows (including `state_entries`) and resets auto-increment counters. It is for the isolated test bot only:

```sh
npx tgcloud run tasks/operatorWipe '{}'
```

To wipe resident data while keeping the stored privacy URL, organizer contact, and owner Telegram user ID, pass `keepSettings`:

```sh
npx tgcloud run tasks/operatorWipe '{ "keepSettings": true }'
```

Never run it against real resident data.

## 10. Pilot launch checklist

1. Confirm the hosted privacy policy URL and `CONSENT_POLICY_VERSION` in `tgcloud/lib/config.js`; ensure privacy and legal review for the real operator are complete.
2. Verify the test bot with synthetic households, invitations, packages, pickup, pause/delete, and revocation.
3. `npm run check:bot`, then `npx tgcloud migrate --dry-run` and `--safe` if needed.
4. Provision the real building, apartments, and households with neutral keys.
5. Upload available apartment plans.
6. Issue invitations with the real organizer contact and privacy notice URL, then print and place each one in the correct mailbox.
7. Keep raw invitation links and resident data out of logs and version control.
