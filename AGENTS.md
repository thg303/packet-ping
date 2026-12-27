# PaketPing — Agent Notes

A private Telegram bot for one apartment building, built on Telegram Serverless. Product and engineering context lives in `paketping-spec.md`; UI source of truth is `UI_SPEC.md`; architecture and threat model in `docs/architecture.md`; domain terms in `CONTEXT.md`; decisions in `docs/adr/` (hybrid UI alignment is ADR-0024).

## Agent skills

### Skill selection

Treat Superpowers, Ponytail, and the installed Matt Pocock skills as complementary. The Ponytail set comprises `ponytail`, `ponytail-review`, `ponytail-audit`, `ponytail-debt`, `ponytail-gain`, `ponytail-help`, and `ponytail-task-to-pr`. Before acting, invoke every skill whose triggers match the task. For implementation, combine the applicable Superpowers process skills with `ponytail`; when working from specs or tickets, also use the matching Matt Pocock implementation skill. Respect each skill's invocation mode, including explicit-only commands.

### Issue tracker

Issues and specs live as GitHub issues in `thg303/packet-ping`. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles map to same-named GitHub labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: glossary in `CONTEXT.md`, decisions in `docs/adr/`. See `docs/agents/domain.md`.

## Test bot verification

- Every change is verified against the linked isolated test bot before it is reported done.
- Link once with `npx tgcloud login`; credentials live in the git-ignored `.tgcloud/credentials`. Never paste or commit the token.
- After every change run `npm run check:bot` (pure tests, `tgcloud push`, `tgcloud migrate --dry-run`), then run the relevant synthetic `npx tgcloud run ...` checks against the test bot. Report any check that cannot run as blocked, never as passed.
- When the dry run shows only safe additive schema changes, apply them with `npx tgcloud migrate --safe`.

## Current modules

- Runtime modules live under `tgcloud/`; pure tests live under `test/` and run with `npm test`.
- `handlers/message.js` handles private `/start`, token-bearing `/start <token>` invitation onboarding, `/menu`, `/cancel`, and `/language`. Household aliases, pickup info, and delegated invitations are managed through their inline screens; the former `/aliases`, `/alias`, `/pickup`, and `/invite` text commands are retired. Normalized alias names are unique across an apartment; duplicate add/edit/onboarding names are rejected, and onboarding keeps the invitation pending for retry. Alias changes notify other active unpaused household members; joining a household notifies existing active unpaused members. An owner-only photo message from the configured `ownerTelegramUserId` returns the selected Telegram plan `fileId` without writing plan or member state; others are ignored. Groups are ignored. Synthetic `tgcloud run` calls without `ctx.update` return the reply without sending outbound Bot API messages.
- `handlers/callback_query.js` handles consent agreement, flat confirmation, `menu:main`, household inline screens (`hh:open|add|invite|edit|remove|rm`, where `hh:invite` issues a 48-hour single-use delegated invitation and clears any pending `hh_add` state), pickup inline screens (`times:open|edit|note|note:rm`), package flows (`pkg:new`, `pkg:for:<id>` which sends the photo notification with the holding apartment plan inline when available, `pkg:mine`, `pkg:picked:<id>` which notifies active unpaused holding-household members once, and `pkg:plan:<id>` as the fallback/legacy plan button for recipient-household viewing), and account screens (`acct:open|pause|resume|delete|delete:confirm`); the legal screen remains unimplemented and its `legal:open` callback is ignored.
- `tgcloud/lib/config.js` holds the consent policy version. The unlisted HTTPS privacy policy URL is stored in the `privacy_policy_settings` table via `tasks/operatorPolicyUrl.js`, not in public source. Onboarding fails closed if the URL is unset.
- `tasks/operatorProvision.js`, `tasks/operatorInvite.js`, `tasks/operatorPlan.js`, `tasks/operatorPolicyUrl.js`, `tasks/operatorContact.js`, `tasks/operatorOwner.js`, and `tasks/operatorRevoke.js` are organizer tasks. `operatorProvision` creates buildings and apartments only. `operatorInvite` takes `{ buildingKey, apartmentKeys }`, uses per-apartment request IDs, reserves a pending household per issued invitation, and enforces 20 households per apartment and 500 per building; accepting an operator invitation creates that household. Delegated invitations are issued by active members via the `hh:invite` button in the household add screen and auto-join the inviter's household using the same redemption/onboarding flow. `operatorPlan` stores a downscaled Telegram-provided plan photo as an apartment blob with `plan_file_id` as cache; the holding apartment's plan is sent inline as the package notification photo to the selected member, or to all active unpaused recipient-household members for a non-Telegram alias, via `tgcloud/lib/store/plans.js` and `tgcloud/lib/telegram.js`. `operatorPolicyUrl` accepts `{ privacyPolicyUrl }`, validates HTTPS, and never logs or returns the URL. `operatorContact` accepts `{ organizerContact }` (≤ 200 chars) and stores it in `operator_settings`; `operatorOwner` accepts `{ ownerTelegramUserId }` (positive safe integer) and stores it in the same settings row. `operatorInvite` makes `privacyNoticeUrl`/`organizerContact` optional, falling back to the stored values and failing closed when either is unset. `operatorSettings` reads back all three stored values for verification. `operatorRevoke` takes `{ buildingKey, apartmentKey, alias, telegramUserId? }`; a non-Telegram alias is removed directly, while a member-backed alias revokes that member, removes their alias, revokes unused delegated invitations they issued, notifies remaining active household members, and deactivates the household consistently when it was the last member.
- `handlers/message.js` and `handlers/callback_query.js` harden updates with database-backed `upd:<update_id>` de-duplication (`state_entries`), cache-based rate limits for redemption, search, package creation, and pickup, active-member authorization, and direct notification sends that re-check each recipient and log failures without an outbox. Short-lived cross-update state (`onboarding:*`, `awaiting:*`, `search:*`, `upd:*`) lives in the `state_entries` table with expiry because the platform KV store failed with `UNAVAILABLE` on the test bot.
- `tasks/operatorWipe.js` is a destructive development-only wipe for the isolated test bot: it deletes all application database rows (including `state_entries`) and resets auto-increment counters. `{ "keepSettings": true }` preserves the `privacy_policy_settings` and `operator_settings` rows. Never run it against real resident data.
- `tasks/cleanup.js` enforces ADR-0015/ADR-0024/ADR-0027 retention on the hourly UTC schedule declared in `tgcloud.jsonc`: picked-up and cancelled packages 30 days after their terminal timestamp (`picked_up_at`/`cancelled_at`), invitations and redacted security logs after 90 days, orphaned rows, abandoned pending households with no open invitation, stale aliases, and delegated invitations of deactivated households; anonymous consent records are kept.
- `tgcloud/lib/auth.js` is the runtime authorization seam (`requireMember`, `requirePackageAccess`); handlers, package flows, plan access, redemption membership checks, and package creation route through it, backed by the pure predicates in `tgcloud/lib/domain/auth.js`. `tgcloud/lib/store/packages.js` derives package scope and the alias snapshot from the active member and recipient alias rather than caller-supplied fields.
- `tgcloud/schema.js` declares the ADR-0024/ADR-0027-aligned tables (apartment-scoped households without mailbox keys, consent records, packages with `cancelled_at`, pickup times/note, member pause, apartment-unique member-backed aliases, and operator settings); no foreign keys are allowed. The legal screen remains unimplemented; follow `UI_SPEC.md` and `docs/architecture.md` for new work.
