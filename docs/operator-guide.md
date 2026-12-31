# PaketPing Operator Guide

Operational guide for the organizer of the single-building pilot. It covers deployment, provisioning, physical invitations, plan images, revocation, retention, and recovery. Resident behaviour is in `docs/resident-guide.md`; product and security decisions are in `paketping-spec.md`, `UI_SPEC.md`, `docs/architecture.md`, and `docs/adr/`.

Use synthetic data on the isolated test bot first. Never put real resident data, tokens, or credentials in tests, logs, or the repository.

## 1. Prerequisites and deployment

- Node.js with npm, the project dependencies installed, and the `tgcloud` CLI (`npx tgcloud`).
- **Development/test bot:** link the test bot once with `npx tgcloud login`. Credentials are stored in the git-ignored `.tgcloud/credentials`; never paste or commit the token. Deploy code and check schema from the repository root:

```sh
npm test
npx tgcloud push
npx tgcloud migrate --dry-run
```

Review the dry run. Apply only reviewed, safe additive changes to the test bot:

```sh
npx tgcloud migrate --safe
```

- **Production bot:** never store its token in a local checkout. The production bot token lives in the GitHub `production` environment secret `TGCLOUD_TOKEN`. Configure that environment with required reviewers and restrict deployment branches to `production`. Deploy by merging the tested `main` commit into `production`; `.github/workflows/deploy-production.yml` then runs tests, fetches the current bot snapshot, pushes code and schedules, runs `migrate --dry-run`, and applies `migrate --safe` after environment approval. Warning or manual migrations are not applied by the workflow.
- `push` deploys code and schedules atomically and never changes data. `migrate` is separate. There are no down migrations; rollback is redeploying the previous revision with `push` plus a forward-fix migration if needed.
- The ADR-0027 migration drops `households.mailbox_key` and adds required `apartment_id` columns. On an existing database, wipe resident data first with `npx tgcloud run tasks/operatorWipe '{ "keepSettings": true }'`, then review `npx tgcloud migrate --dry-run` and apply the reviewed drop with `npx tgcloud migrate --yes`.
- ADR-0036 renames `operator_settings.owner_telegram_user_id` to `organizer_telegram_user_id`. The old column stays deprecated until a reviewed migration drops it. After migrating, set the organizer Telegram user ID again with `operatorOrganizer` before using `/admin` or plan-photo capture.
- Before using the real bot, set the consent policy version in `tgcloud/lib/config.js` and configure the hosted privacy policy URL and the organizer contact and Telegram username settings in the bot database after migration:

```sh
npx tgcloud run tasks/operatorPolicyUrl '{ privacyPolicyUrl: "https://your-unlisted-policy-url" }'
npx tgcloud run tasks/operatorContact '{ organizerContact: "Organizer, organizer@example.test" }'
npx tgcloud run tasks/operatorOrganizer '{
  "organizerTelegramUserId": 123456789,
  "organizerTelegramUsername": "@organizer"
}'
```

`operatorOrganizer` accepts `organizerTelegramUserId`, `organizerTelegramUsername`, or both; omitted values stay unchanged and at least one is required. The organizer is also the bot owner: the numeric user ID authorizes `/admin` and plan-photo capture. The organizer username is stored without a leading `@` and must be 5 to 32 letters, digits, or underscores. It is required for new invitations and powers the onboarding screen's `@username` contact line.

Check the stored values at any time with:

```sh
npx tgcloud run tasks/operatorSettings '{}'
```

`operatorSettings` prints `privacyPolicyUrl`, `organizerContact`, `organizerTelegramUsername`, `organizerTelegramUserId`, and `supportGroupChatId` (`null` when unset). `operatorWipe '{ "keepSettings": true }'` keeps these settings, including the organizer username, organizer user ID, and support group ID; the default wipe removes them.

### Support group

Support requests from residents are relayed to a private Telegram group that must contain only the organizer and the bot. Add the bot to that group and, from your account, send `/support_group` in the group. The bot checks that the organizer is still an active member and that Telegram reports exactly 2 members (organizer + bot). Keep the bot as a group administrator so Telegram counts it, and enable the `Manage Topics` administrator right if the group is a forum. It then stores the chat ID; no invite link is created or shared. If the group was converted to a forum/supergroup after linking, re-run `/support_group` because the chat ID may have changed.

You can also set or clear the chat ID with the CLI or `/admin` Settings:

```sh
npx tgcloud run tasks/operatorSupportGroup '{ "supportGroupChatId": -1001234567890 }'
npx tgcloud run tasks/operatorSupportGroup '{ "supportGroupChatId": null }'
```

In a forum support group the bot creates a new topic for every ticket and posts the ticket there; reply in that topic (using Telegram's reply function or simply sending in the topic). In a plain group reply using Telegram's reply function on the bot's ticket message. Only replies from the configured organizer are relayed to the resident. Remove any extra group member immediately: before every ticket post or relay the bot re-checks that the group has exactly 2 members and an active organizer; otherwise it pauses delivery. To inspect a mismatch, send `/support_group_info` in the group; the bot sends the organizer a private diagnostic with the member count, forum status, bot identity, and administrator names. Telegram's Bot API cannot list regular non-admin members by name, so check the group member list in Telegram if the count is higher than the listed administrators plus the bot.

### Organizer Telegram admin

The organizer can also open `/admin` in a private chat with the bot to edit settings, provision buildings and flats, issue and replace invitations, attach floor-plan photos, revoke members or aliases, and manage aliases. Invitation tokens appear in the organizer chat. `operatorWipe` remains CLI-only.

The provisioning wizard keeps the building key and completed apartments in `provisioning_drafts` until provisioning is confirmed or the draft is explicitly discarded. If the 15-minute admin session expires mid-entry, Back, `/admin`, or re-entering Buildings and flats resumes the saved draft list; only an unfinished current apartment is lost. Confirming removes the draft only after provisioning succeeds, and cancelling a non-empty draft asks for confirmation before discarding it.

The policy task validates HTTPS and its own logs and return value omit the URL. `tgcloud run` may echo task input locally, so keep its output and shell history private. The URL is not stored in public source, but anyone who receives the link can forward it. Configure the host with `X-Robots-Tag: noindex, nofollow` or an equivalent robots meta tag; this discourages indexing but does not restrict access. Make sure residents can open the notice before agreeing, and bump the consent policy version when it changes.

Keep `docs/privacy-policy-draft.md` as the placeholder-only template. Copy it locally to `docs/privacy-policy-final.md`, replace the placeholders, and remove the review notes before publishing. The final file is git-ignored; do not force-add it to the public repository.
- Before reporting a change done, run `npm run check:bot` (tests, `push`, `migrate --dry-run`) and the relevant synthetic `npx tgcloud run ...` checks against the isolated test bot.

## 2. Provisioning keys

Provisioning uses stable operator-chosen keys:

- `buildingKey`, apartment `key`, and `requestId` match `[A-Za-z0-9][A-Za-z0-9._-]{0,63}`.
- `floor` is 1–32 characters, `addressLabel` is 1–160 characters.
- Optional `addressLabels` maps interface languages (`de`, `en`, `ru`, `uk`, `tr`, `ar`) to 1–160-character labels. Missing entries fall back to `addressLabel`.
- Keep keys neutral. Do not put resident names, aliases, or other personal data in keys; keys are operational identifiers, not resident records.
- Provisioning is idempotent: identical retries are no-ops; changing immutable data for an existing key fails with a conflict. Existing records are never updated by provisioning.
- Apartments may contain up to 20 non-inactive households, and a building up to 500. Households are created when operator invitations are accepted; there is no `mailboxKey`.

## 3. Provision the building and apartments

One run accepts a building with 1–200 apartments.

```sh
npx tgcloud run tasks/operatorProvision '{
  "buildingKey": "pilot-building",
  "apartments": [
    {
      "key": "apt-01",
      "floor": "1",
      "addressLabel": "Example entrance, apartment 01",
      "addressLabels": {
        "de": "Beispiel Eingang, Wohnung 01"
      }
    }
  ]
}'
```

- `addressLabel` is the canonical flat and the label printed on physical invitations. Residents see their interface language's `addressLabels` entry when available, falling back to `addressLabel`. Re-provisioning may add or replace `addressLabels` without changing the immutable key, floor, or `addressLabel`; omitting `addressLabels` leaves stored translations untouched. Floor and plan belong to the apartment, not the household.
- Apartment keys are unique per building.
- Residents do not belong to pre-created households. Each accepted operator invitation creates a new household in its target apartment.

### CSV-driven provisioning

Fill a copy of `docs/apartments-template.csv` and run the local script:

```sh
npm run provision:apartments -- docs/apartments.csv
```

The exact base header order is `buildingKey,apartmentKey,floor,addressLabel,planFileId`. To supply per-language labels, use the extended header that appends `addressLabelDe,addressLabelEn,addressLabelRu,addressLabelUk,addressLabelTr,addressLabelAr` in that order; empty translation cells are ignored. The file is RFC 4180 CSV with quoted commas, escaped quotes, and newlines inside fields. It must contain one building with 1–200 apartment rows, unique `apartmentKey` values, and the same non-empty `buildingKey` on every row. Whitespace around keys and `planFileId` is ignored; empty `planFileId` means no plan upload. Re-running provisioning with translations updates the stored labels of existing apartments without wiping data.

The script validates the rows locally and reports the CSV row number and field on failure. It then runs `tasks/operatorProvision`; after provisioning succeeds, each row with a `planFileId` runs `tasks/operatorPlan` with `{ buildingKey, apartmentKey, fileId }` and prints the plan outcome (`stored`, `replaced`, or `unchanged`). If provisioning fails, no plans are uploaded. If a plan upload fails, the failing row and `planFileId` field are reported and the command exits non-zero. Identical re-runs are safe: provisioning is idempotent and unchanged plans report `unchanged`; conflicting provisioning changes still fail.

## 4. Issue physical invitations

Each operator invitation targets an apartment, is single-use, and is valid for 14 days. Accepting it creates a new household in that apartment. Run invitation issuance locally; raw deep links are printed only to local stdout between `PAKETPING_INVITATION_V1` markers.

```sh
npx tgcloud run tasks/operatorInvite '{
  "buildingKey": "pilot-building",
  "requestId": "bootstrap-2026-01",
  "apartmentKeys": ["apt-01"]
}'
```

- `apartmentKeys` is optional: omit it to issue invitations for every active apartment in the building. For a printable invitation workflow, run `npm run print:invitations -- --building pilot-building` (optionally add `--apartment apt-01` one or more times, `--request-id <id>`, or `--replace`). It invokes `operatorInvite` and writes one self-contained HTML file per apartment to the git-ignored `invitations/` directory, including the apartment address, logo, QR code, Berlin expiry, and stored organizer contact. Generated files contain live invitation links; keep them local and do not commit or share them.
- `organizerContact` and `privacyNoticeUrl` are optional here: they fall back to the values stored with `operatorContact` and `operatorPolicyUrl`. Pass one to override the stored value for a single run; if neither the input nor the stored value is set, the run fails. Issuance also requires the stored `organizerTelegramUsername` set with `operatorOrganizer`; it fails closed if unset. The organizer contact is printed on the invitation, and the privacy notice URL is shared with residents, who can forward it. Do not commit the real URL to the public repository.
- Print or copy each complete printable block, place each invitation for the correct apartment, and keep the offline mapping to the apartment. Do not save raw links in shared logs, issues, or the repository.
- Idempotency: retries with the same `requestId` return `already_processed` and print nothing. A second invitation request for an apartment with an open operator invitation returns `already_issued` and prints nothing.
- Replacement: to revoke open operator invitations for an apartment and create a fresh one, use a new `requestId` with `"replace": true`. Revoked pending households are removed; only the new link is valid.
- Additional households in the same apartment: after a previous operator invitation is consumed, issue another invitation for the same apartment with a new `requestId` (up to the 20-household apartment cap).
- Additional members of an existing household are invited by an active member with `🏠 My household` → `➕ Add person` → `🔗 Invite with a link` in the bot (48-hour single-use delegated invitation). Acceptance joins the inviter's household automatically.

## 5. Upload an apartment floor plan

To obtain a Telegram `fileId` for this bot, configure the organizer with `operatorOrganizer` and send the plan photo to the bot in a private chat from the organizer's account. The bot replies with the selected size's `fileId` as plain text; it does not store the plan itself. Other accounts, groups, documents, and malformed photos are ignored. Telegram `fileId`s are bot-specific, so a file ID from another bot cannot be used.

The task picks the largest Telegram size at most 1280 px wide (or the smallest available if larger), downloads the bytes, and stores them as the apartment blob with `plan_file_id` as a resend cache. It accepts either a `fileId` or a `photo` array from a Telegram photo message:

```sh
npx tgcloud run tasks/operatorPlan '{
  "buildingKey": "pilot-building",
  "apartmentKey": "apt-01",
  "fileId": "SYNTHETIC_TELEGRAM_FILE_ID"
}'
```

- Outcomes: `stored` (first plan), `replaced` (plan changed), `unchanged` (identical blob and file ID).
- A holding apartment's plan is shown inline in the recipient household's package notification photo (with a `🏠 View floor plan` button only as a fallback) and on the resident's onboarding confirmation screen; it never appears in search results or logs.
- Plans are stored in the database with no backup; a database loss requires re-uploading them.

## 6. Revoke a member or remove an alias

Only the organizer revokes another member or removes an alias. The task targets an apartment and normalized alias label; `telegramUserId` is optional and verifies or disambiguates a member-backed alias.

```sh
npx tgcloud run tasks/operatorRevoke '{
  "buildingKey": "pilot-building",
  "apartmentKey": "apt-01",
  "alias": "Example Name",
  "telegramUserId": 123456789
}'
```

- Omit `telegramUserId` to remove a non-Telegram occupant or organization alias without needing a Telegram account. Remaining active household members are notified of the removed alias.
- For a member-backed alias, the member is marked revoked, loses access immediately, and their alias is removed. Unused delegated invitations they issued are revoked, and remaining active household members are notified.
- If the revoked member was the last active member, the household is deactivated: all household aliases are removed, unused delegated invitations are revoked, and waiting packages involving the household are cancelled with the other households notified.
- Alias lookup is scoped to the apartment and matches on the normalized label. Outcomes: `revoked`, `revoked_deactivated`, `already_revoked`, or `alias_removed`. Safe failures include `BUILDING_NOT_FOUND`, `APARTMENT_NOT_FOUND`, `ALIAS_NOT_FOUND`, `ALIAS_AMBIGUOUS`, `MEMBER_NOT_FOUND`, and `MEMBER_REVOKE_RACE`.

### List, create, update, and delete aliases

Use `operatorAlias` for operator alias CRUD. Listing is global across the bot; create, update, and delete are scoped by `buildingKey` and `apartmentKey`, and normalized aliases must stay unique across the apartment.

List every alias across all buildings and apartments:

```sh
npx tgcloud run tasks/operatorAlias '{
  "action": "list"
}'
```

Each returned row includes `buildingKey`, `apartmentKey`, `householdId`, `householdStatus`, `aliasId`, `alias`, `normalizedAlias`, `memberBacked`, and `telegramUserId` (for member-backed aliases, otherwise `null`).

Create a non-Telegram alias in an active household using a `householdId` from the list:

```sh
npx tgcloud run tasks/operatorAlias '{
  "action": "create",
  "buildingKey": "pilot-building",
  "apartmentKey": "apt-01",
  "householdId": 10,
  "alias": "Example Organization"
}'
```

Rename an alias by targeting its current label:

```sh
npx tgcloud run tasks/operatorAlias '{
  "action": "update",
  "buildingKey": "pilot-building",
  "apartmentKey": "apt-01",
  "alias": "Example Organization",
  "newAlias": "Example Group"
}'
```

Delete an alias by targeting its current label:

```sh
npx tgcloud run tasks/operatorAlias '{
  "action": "delete",
  "buildingKey": "pilot-building",
  "apartmentKey": "apt-01",
  "alias": "Example Group"
}'
```

- `create` returns `{ outcome: "created", alias }` and `update` returns `{ outcome: "updated", alias }`.
- `delete` on a non-Telegram alias returns `{ outcome: "alias_removed", householdDeactivated: false }`.
- `delete` on a member-backed alias delegates to the revocation path: it returns the same outcomes and effects as `operatorRevoke` (`revoked`, `revoked_deactivated`, or `already_revoked`), so an active member is never left without their own alias.
- Alias changes notify active unpaused household members (`alias_notify_added`, `alias_notify_updated`, `alias_notify_removed`; revocation notices apply when a member-backed alias is deleted).
- Safe failures include `INVALID_INPUT` (with the failing field path), `BUILDING_NOT_FOUND`, `APARTMENT_NOT_FOUND`, `HOUSEHOLD_NOT_FOUND`, `HOUSEHOLD_NOT_ACTIVE`, `ALIAS_NOT_FOUND`, `ALIAS_DUPLICATE`, `ALIAS_AMBIGUOUS`, and the revocation errors.

## 7. Recovery and household changes

- If a household still has an active member, that member issues a delegated invitation (`🏠 My household` → `➕ Add person` → `🔗 Invite with a link`) for a replacement or additional Telegram account.
- If a member cannot access their Telegram account, revoke that member with `operatorRevoke` first so the account conflict is cleared, then have a remaining member issue a delegated invitation.
- If no active member remains, the household becomes `inactive` and its aliases are removed. To create a new household in that apartment, issue a fresh operator invitation for the apartment; a new household is created on acceptance. An inactive household itself is not reactivated.
- To find an alias label or Telegram user ID, list all aliases with `tasks/operatorAlias` (`action: "list"`); each row includes its `buildingKey` and `apartmentKey`.
- Conflicting claims are resolved offline by the organizer. The bot never transfers a household by name or old token.

## 8. Retention, cleanup, and the hourly schedule

`tgcloud.jsonc` schedules `tasks/cleanup.js` hourly in UTC. It enforces ADR-0015/ADR-0024/ADR-0032 retention:

- Picked-up and cancelled packages are kept as household history until the holding or recipient household is deleted after the 3-year inactive-household window.
- Expired, consumed, and revoked invitations and redacted security logs are deleted after 90 days.
- Waiting packages are kept while open; there is no automatic expiry or reminder.
- Orphaned rows, abandoned pending households from expired or revoked invitations, and stale aliases are swept; consent records are retained with timestamp and policy version, account deletion clears the Telegram user ID link, and unlinked consent records are deleted 3 years after consent.

You can run cleanup manually with `npx tgcloud run tasks/cleanup '{}'`. There are no backups or off-platform copies by decision; a database loss means re-provisioning apartments, reprinting invitations, and re-uploading plans.

## 9. Test-bot wipe

`tasks/operatorWipe.js` deletes all application database rows (including `state_entries`) and resets auto-increment counters. It is for the isolated test bot only:

```sh
npx tgcloud run tasks/operatorWipe '{}'
```

To wipe resident data while keeping the stored privacy URL, organizer contact, and organizer Telegram user ID, pass `keepSettings`:

```sh
npx tgcloud run tasks/operatorWipe '{ "keepSettings": true }'
```

Never run it against real resident data.

Before applying the ADR-0027 household migration on an existing database, run the `keepSettings` wipe first so the new required `apartment_id` columns have no legacy rows and `mailbox_key` can be dropped safely.

## 10. Pilot launch checklist

1. Confirm the hosted privacy policy URL and `CONSENT_POLICY_VERSION` in `tgcloud/lib/config.js`; ensure privacy and legal review for the real operator are complete.
2. Verify the test bot with synthetic households, invitations, packages, pickup, pause/delete, and revocation.
3. `npm run check:bot`, then `npx tgcloud migrate --dry-run` and `--safe` if needed.
4. Provision the real building and apartments with neutral keys.
5. Upload available apartment plans.
6. Issue invitations with the real organizer contact and privacy notice URL, then print and place each one for the correct apartment.
7. Keep raw invitation links and resident data out of logs and version control.
