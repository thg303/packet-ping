# PaketPing — Agent Notes

A private Telegram bot for one apartment building, built on Telegram Serverless. Product and engineering context lives in `paketping-spec.md`; architecture and threat model in `docs/architecture.md`; domain terms in `CONTEXT.md`; decisions in `docs/adr/`.

## Agent skills

### Skill selection

Treat Superpowers, Ponytail, and the installed Matt Pocock skills as complementary. The Ponytail set comprises `ponytail`, `ponytail-review`, `ponytail-audit`, `ponytail-debt`, `ponytail-gain`, `ponytail-help`, and `ponytail-task-to-pr`. Before acting, invoke every skill whose triggers match the task. For implementation, combine the applicable Superpowers process skills with `ponytail`; when working from specs or tickets, also use the matching Matt Pocock implementation skill. Respect each skill's invocation mode, including explicit-only commands.

### Issue tracker

Issues and specs live as GitHub issues in `thg303/packet-ping`. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles map to same-named GitHub labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: glossary in `CONTEXT.md`, decisions in `docs/adr/`. See `docs/agents/domain.md`.

## Walking skeleton

- Runtime modules live under `tgcloud/`; pure tests live under `test/` and run with `npm test`.
- `handlers/message.js` answers only private, token-free `/start` messages. Synthetic `tgcloud run` calls without `ctx.update` return the reply without sending it.
- Deploy with `npx tgcloud push`; review with `npx tgcloud migrate --dry-run`; apply safe initial schema changes with `npx tgcloud migrate --safe`.
- The complete pilot tables are declared in `tgcloud/schema.js`; no foreign keys are allowed.
