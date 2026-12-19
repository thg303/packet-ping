# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`CONTEXT.md`** at the repo root: the domain glossary (legacy filename; if it is later renamed, read `GLOSSARY.md` instead).
- **`docs/adr/`**: read ADRs that touch the area you're about to work in. This is a single-context repo, so there are no per-context ADR folders. ADR-0024 records the hybrid alignment with `UI_SPEC.md`.
- **`UI_SPEC.md`**: source of truth for resident UI screens, strings, callback data, validation, and navigation when working on bot UI.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill creates them lazily when terms or decisions actually get resolved.

## File structure

Single-context repo (this repo):

```
/
├── CONTEXT.md          ← domain glossary (legacy name)
├── docs/adr/
│   ├── 0001-household-per-mailbox.md
│   └── ...
└── tgcloud/            ← runtime code (once implemented)
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
