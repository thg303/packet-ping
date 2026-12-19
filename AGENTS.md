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
- `handlers/message.js` handles private `/start`, token-bearing `/start <token>` invitation redemption, `/language`, `/aliases`, `/alias add|edit|remove` (aliases auto-published; member-backed aliases cannot be removed), and `/pickup` (`<times>`, `clear`, `note <note>`, `note clear`) commands. Alias changes notify other active unpaused household members. Groups are ignored. Synthetic `tgcloud run` calls without `ctx.update` return the reply without sending outbound Bot API messages.
- `tasks/operatorProvision.js` and `tasks/operatorInvite.js` are idempotent organizer tasks.
- `tgcloud/schema.js` declares the ADR-0024-aligned tables (consent records, packages, pickup times/note, member pause, member-backed aliases); no foreign keys are allowed. UI screens (consent/name/flat onboarding, inline keyboards, package flows, pause/delete) are not yet implemented; follow `UI_SPEC.md` and `docs/architecture.md` for new work.
