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
- `handlers/message.js` handles private `/start`, token-bearing `/start <token>` invitation onboarding, `/menu`, `/cancel`, `/language`, `/invite` (issues a 48-hour single-use delegated household invitation), `/aliases`, `/alias add|edit|remove` (aliases auto-published; member-backed aliases cannot be removed), and `/pickup` (`<times>`, `clear`, `note <note>`, `note clear`) commands. Alias changes notify other active unpaused household members; joining a household notifies existing active unpaused members. Groups are ignored. Synthetic `tgcloud run` calls without `ctx.update` return the reply without sending outbound Bot API messages.
- `handlers/callback_query.js` handles consent agreement, flat confirmation, `menu:main`, household inline screens (`hh:open|add|edit|remove|rm`), pickup inline screens (`times:open|edit|note|note:rm`), package flows (`pkg:new`, `pkg:for:<id>` including the holding member's package-context plan photo, `pkg:mine`, `pkg:picked:<id>`), and account screens (`acct:open|pause|resume|delete|delete:confirm`); the legal screen remains unimplemented.
- `tgcloud/lib/config.js` holds placeholder privacy policy URL and consent policy version for the pilot; set the hosted URL before a real cohort.
- `tasks/operatorProvision.js`, `tasks/operatorInvite.js`, and `tasks/operatorPlan.js` are idempotent organizer tasks. Delegated invitations are issued by active members with `/invite` and use the same redemption/onboarding flow as bootstrap invitations. `operatorPlan` stores a downscaled Telegram-provided plan photo as an apartment blob with `plan_file_id` as cache; only the holding household can receive a plan in package context via `tgcloud/lib/store/plans.js` and `tgcloud/lib/telegram.js`.
- `handlers/message.js` and `handlers/callback_query.js` harden updates with KV `upd:<update_id>` de-duplication, cache-based rate limits for redemption, search, package creation, and pickup, active-member authorization, and direct notification sends that re-check each recipient and log failures without an outbox.
- `tasks/operatorWipe.js` is a destructive development-only wipe for the isolated test bot: it deletes all application database rows, resets auto-increment counters, and clears `awaiting:*`, `onboarding:*`, `search:*`, and `upd:*` KV states. Never run it against real resident data.
- `tasks/cleanup.js` enforces ADR-0015/ADR-0024 retention on the hourly UTC schedule declared in `tgcloud.jsonc`: picked-up and cancelled packages after 30 days, invitations and redacted security logs after 90 days, orphaned rows, stale aliases, and delegated invitations of deactivated households; anonymous consent records are kept.
- `tgcloud/schema.js` declares the ADR-0024-aligned tables (consent records, packages, pickup times/note, member pause, member-backed aliases); no foreign keys are allowed. The legal screen is not yet implemented; follow `UI_SPEC.md` and `docs/architecture.md` for new work.
