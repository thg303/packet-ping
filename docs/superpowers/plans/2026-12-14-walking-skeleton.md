# PaketPing Walking Skeleton Implementation Plan

> **Historical note (2026-12-19):** This plan records the completed walking skeleton. Later UI and hybrid product decisions are governed by `UI_SPEC.md` and `docs/adr/0024-ui-spec-alignment.md`. In particular, token-bearing `/start` redemption with consent/name/flat onboarding supersedes the early constraint that token-bearing starts are ignored; six-language support remains in force.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Build a deployable Telegram Serverless skeleton that replies once to private, token-free `/start` messages in one of six languages, with safe logs and the complete baseline schema.

**Architecture:** Keep command recognition, locale selection, translation fallback, and log serialization in SDK-free modules under `tgcloud/lib/`. Keep `handlers/message.js` as the thin Bot API adapter. Declare the complete pilot schema without adding store adapters or feature behavior.

**Tech Stack:** Plain JavaScript ES modules, Telegram Serverless SDK, `@tgcloud/cli` 0.3.0, Node.js 24 built-in `node:test`, SQLite schema DSL.

**Spec:** [GitHub issue #1 implementation design](https://github.com/thg303/packet-ping/issues/1#issuecomment-7715720386)

## Global Constraints

- Process private chats only. Ignore groups, supergroups, unsupported messages, and token-bearing `/start` payloads.
- Support `de`, `en`, `ru`, `uk`, `tr`, and `ar`; use German for missing or unsupported languages and missing localized strings.
- Use only relative imports with explicit `.js` extensions inside `tgcloud/`, plus platform imports from `sdk` or its submodules.
- Do not add npm runtime dependencies, foreign keys, schedules, store adapters, or later-ticket behavior.
- Never log message text, tokens, aliases, raw updates, user or chat objects, or raw errors.
- Synthetic `tgcloud run` invocations without `ctx.update` return the reply descriptor and must not call the real Bot API.
- Use synthetic fixtures only. Keep `.tgcloud/` and `node_modules/` ignored.
- Run deployment and migration checks only on an isolated linked test bot. Report them as blocked if credentials are unavailable.
- Preserve existing uncommitted user documentation. Do not commit or otherwise mutate git history without explicit user confirmation.

---

### Task 1: Pure welcome, translation, and logging pipeline

**Files:**
- Create: `package.json`, `package-lock.json`, `tgcloud.jsonc`, and standard scaffold files via `npm create @tgcloud/bot@0.1.1 .`
- Modify: `.gitignore`
- Create: `test/i18n.test.js`
- Create: `test/start.test.js`
- Create: `test/log.test.js`
- Create: `tgcloud/lib/domain/i18n.js`
- Create: `tgcloud/lib/domain/start.js`
- Create: `tgcloud/lib/log.js`
- Create: `tgcloud/tasks/.gitkeep` if the scaffold does not provide it

**Interfaces:**
- Consumes: Existing repository documentation; no existing code.
- Produces: `resolveLanguage(languageCode: unknown) -> string`, `translate(languageCode: unknown, key: string, table?: object) -> string`, `getStartReply(message: object) -> { chatId: number, language: string, text: string } | null`, `serializeLog(event: string, fields?: object) -> string`, and `writeLog(event: string, fields?: object, sink?: Console) -> void`.

- [x] **Step 1: Scaffold without replacing existing documentation**

Run:

```bash
npm create @tgcloud/bot@0.1.1 .
```

Confirm that the existing `AGENTS.md`, `CONTEXT.md`, `paketping-spec.md`, and `docs/` content remain intact. Set `package.json`'s `test` script to the following while preserving the scaffold's other scripts:

```json
"test": "node --test test/*.test.js"
```

Ensure `.gitignore` contains:

```gitignore
node_modules/
.tgcloud/
```

Keep an empty `tgcloud/tasks/.gitkeep` so the required task directory survives version control without deploying a dummy JavaScript task.

- [x] **Step 2: Write failing i18n tests**

Create `test/i18n.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveLanguage, translate } from '../tgcloud/lib/domain/i18n.js';

const welcome = {
  de: 'Willkommen bei PaketPing!',
  en: 'Welcome to PaketPing!',
  ru: 'Добро пожаловать в PaketPing!',
  uk: 'Ласкаво просимо до PaketPing!',
  tr: "PaketPing'e hoş geldiniz!",
  ar: 'مرحبًا بك في PaketPing!',
};

test('resolves supported base and regional Telegram language codes', () => {
  for (const language of Object.keys(welcome)) {
    assert.equal(resolveLanguage(language), language);
    assert.equal(resolveLanguage(`${language}-DE`), language);
    assert.equal(resolveLanguage(`${language}_DE`), language);
  }
});

test('falls back to German for absent and unsupported language codes', () => {
  for (const value of [undefined, null, '', 'pt-BR', 'zz', 42]) {
    assert.equal(resolveLanguage(value), 'de');
  }
});

test('ships the welcome string in all six languages', () => {
  for (const [language, expected] of Object.entries(welcome)) {
    assert.equal(translate(language, 'welcome'), expected);
  }
});

test('uses the German value for a missing localized key', () => {
  const table = { de: { welcome: 'Hallo' }, en: {} };
  assert.equal(translate('en', 'welcome', table), 'Hallo');
});
```

- [x] **Step 3: Write failing start-routing tests**

Create `test/start.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';

import { getStartReply } from '../tgcloud/lib/domain/start.js';

function message({ text = '/start', type = 'private', languageCode = 'de' } = {}) {
  return {
    chat: { id: 123, type },
    from: { id: 456, language_code: languageCode },
    text,
  };
}

test('returns one German welcome descriptor for an exact private start', () => {
  assert.deepEqual(getStartReply(message()), {
    chatId: 123,
    language: 'de',
    text: 'Willkommen bei PaketPing!',
  });
});

test('uses the detected language and tolerates surrounding whitespace', () => {
  assert.deepEqual(getStartReply(message({ text: '  /start  ', languageCode: 'en-US' })), {
    chatId: 123,
    language: 'en',
    text: 'Welcome to PaketPing!',
  });
});

test('ignores starts with payloads and all other text', () => {
  for (const text of ['/start secret-token', '/start@example_bot', '/help', 'hello', '', null]) {
    assert.equal(getStartReply(message({ text })), null);
  }
});

test('ignores groups and supergroups', () => {
  assert.equal(getStartReply(message({ type: 'group' })), null);
  assert.equal(getStartReply(message({ type: 'supergroup' })), null);
});

test('ignores malformed message shapes without throwing', () => {
  const values = [
    undefined,
    null,
    {},
    { chat: { id: 1, type: 'private' }, text: 42 },
    { chat: { type: 'private' }, text: '/start' },
    { chat: { id: 'not-a-number', type: 'private' }, text: '/start' },
  ];
  for (const value of values) {
    assert.equal(getStartReply(value), null);
  }
});
```

- [x] **Step 4: Write failing structured-log tests**

Create `test/log.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';

import { serializeLog, writeLog } from '../tgcloud/lib/log.js';

test('serializes only allowlisted string fields', () => {
  const line = serializeLog('welcome_previewed', {
    chat_type: 'private',
    language: 'de',
    outcome: 'preview',
    error_name: 'BotApiError',
    token: 'secret-token',
    alias: 'Synthetic Name',
    text: '/start secret-token',
    update: { update_id: 1 },
    chat: { id: 123 },
    error: new Error('sensitive details'),
    language_code: 'de',
  });

  assert.deepEqual(JSON.parse(line), {
    event: 'welcome_previewed',
    chat_type: 'private',
    language: 'de',
    outcome: 'preview',
    error_name: 'BotApiError',
  });
  assert.equal(line.includes('secret-token'), false);
  assert.equal(line.includes('Synthetic Name'), false);
  assert.equal(line.includes('sensitive details'), false);
});

test('writes one JSON line to the supplied console sink', () => {
  const lines = [];
  const sink = { info: (line) => lines.push(line) };
  writeLog('message_ignored', { chat_type: 'group', outcome: 'ignored' }, sink);
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0]), {
    event: 'message_ignored',
    chat_type: 'group',
    outcome: 'ignored',
  });
});
```

- [x] **Step 5: Run the tests and verify the expected failure**

Run:

```bash
npm test
```

Expected: FAIL because `tgcloud/lib/domain/i18n.js`, `start.js`, and `tgcloud/lib/log.js` do not exist yet.

- [x] **Step 6: Implement the minimal translation module**

Create `tgcloud/lib/domain/i18n.js`:

```js
export const DEFAULT_LANGUAGE = 'de';

export const translations = {
  de: { welcome: 'Willkommen bei PaketPing!' },
  en: { welcome: 'Welcome to PaketPing!' },
  ru: { welcome: 'Добро пожаловать в PaketPing!' },
  uk: { welcome: 'Ласкаво просимо до PaketPing!' },
  tr: { welcome: "PaketPing'e hoş geldiniz!" },
  ar: { welcome: 'مرحبًا بك في PaketPing!' },
};

export function resolveLanguage(languageCode) {
  if (typeof languageCode !== 'string') return DEFAULT_LANGUAGE;
  const base = languageCode.trim().toLowerCase().replaceAll('_', '-').split('-')[0];
  return Object.hasOwn(translations, base) ? base : DEFAULT_LANGUAGE;
}

export function translate(languageCode, key, table = translations) {
  const language = resolveLanguage(languageCode);
  return table[language]?.[key] ?? table[DEFAULT_LANGUAGE]?.[key] ?? key;
}
```

- [x] **Step 7: Implement the minimal start router**

Create `tgcloud/lib/domain/start.js`:

```js
import { resolveLanguage, translate } from './i18n.js';

export function getStartReply(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id)) return null;
  if (message.text.trim() !== '/start') return null;

  const language = resolveLanguage(message.from?.language_code);
  return {
    chatId: message.chat.id,
    language,
    text: translate(language, 'welcome'),
  };
}
```

- [x] **Step 8: Implement the allowlist logger**

Create `tgcloud/lib/log.js`:

```js
const ALLOWED_FIELDS = ['chat_type', 'language', 'outcome', 'error_name'];

export function serializeLog(event, fields = {}) {
  if (typeof event !== 'string') throw new TypeError('Log event must be a string');

  const entry = { event };
  for (const key of ALLOWED_FIELDS) {
    if (typeof fields[key] === 'string') entry[key] = fields[key];
  }
  return JSON.stringify(entry);
}

export function writeLog(event, fields = {}, sink = console) {
  sink.info(serializeLog(event, fields));
}
```

- [x] **Step 9: Run focused and full tests**

Run:

```bash
node --test test/i18n.test.js test/start.test.js test/log.test.js
npm test
```

Expected: all tests PASS.

### Task 2: Thin message handler and safe synthetic runs

**Files:**
- Modify: `tgcloud/handlers/message.js`

**Interfaces:**
- Consumes: `getStartReply(message)` and `writeLog(event, fields)` from Task 1.
- Produces: Default async handler `(message, ctx?) -> Promise<{ chat_id: number, text: string } | null>`.

- [x] **Step 1: Replace the starter handler with the approved adapter**

Set `tgcloud/handlers/message.js` to:

```js
import { api } from 'sdk';

import { getStartReply } from '../lib/domain/start.js';
import { writeLog } from '../lib/log.js';

export default async function handleMessage(message, ctx = {}) {
  const chatType = typeof message?.chat?.type === 'string' ? message.chat.type : 'unknown';
  const reply = getStartReply(message);

  if (!reply) {
    writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
    return null;
  }

  const payload = { chat_id: reply.chatId, text: reply.text };
  const fields = { chat_type: chatType, language: reply.language };

  if (!ctx?.update) {
    writeLog('welcome_previewed', { ...fields, outcome: 'preview' });
    return payload;
  }

  try {
    await api.sendMessage(payload);
    writeLog('welcome_sent', { ...fields, outcome: 'sent' });
    return payload;
  } catch (error) {
    writeLog('welcome_failed', {
      ...fields,
      outcome: 'failed',
      error_name: typeof error?.name === 'string' ? error.name : 'Error',
    });
    return null;
  }
}
```

- [x] **Step 2: Re-run pure tests**

Run:

```bash
npm test
```

Expected: all tests PASS.

- [x] **Step 3: Check the synthetic private German reply on the platform**

With an isolated test bot linked, run:

```bash
npx tgcloud run handlers/message '{ chat: { id: 123, type: "private" }, from: { id: 456, language_code: "de" }, text: "/start" }'
```

Expected: exit 0, one structured `welcome_previewed` log, and return value `{ chat_id: 123, text: 'Willkommen bei PaketPing!' }`. Because no `--ctx` is supplied, no Bot API send occurs.

- [x] **Step 4: Check localization and ignored updates**

Run:

```bash
npx tgcloud run handlers/message '{ chat: { id: 123, type: "private" }, from: { id: 456, language_code: "en-US" }, text: "/start" }'
npx tgcloud run handlers/message '{ chat: { id: 123, type: "private" }, from: { id: 456, language_code: "en" }, text: "/start secret-token" }'
npx tgcloud run handlers/message '{ chat: { id: -100123, type: "supergroup" }, from: { id: 456, language_code: "de" }, text: "/start" }'
```

Expected: English returns the English descriptor; token-bearing and supergroup inputs return `null`; logs contain no `secret-token`, raw payload, alias, or user object.

If the CLI reports missing authentication, record Steps 3 and 4 as blocked and continue with local verification. Do not fabricate platform results.

### Task 3: Complete baseline schema, deployment checks, and agent notes

**Files:**
- Modify: `tgcloud/schema.js`
- Modify: `AGENTS.md`
- Verify: `.gitignore`, `tgcloud.jsonc`, `package.json`

**Interfaces:**
- Consumes: Table definitions and constraints in `docs/architecture.md`.
- Produces: Eleven named table exports consumed by later store adapters and Telegram Serverless migrations.

- [x] **Step 1: Declare the complete schema**

Set `tgcloud/schema.js` to:

```js
import { blob, index, integer, sql, table, text, uniqueIndex } from 'sdk/db';

const createdAt = () => integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`);

export const buildings = table('buildings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  status: text('status').notNull(),
  createdAt: createdAt(),
});

export const apartments = table('apartments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  buildingId: integer('building_id').notNull(),
  floor: text('floor').notNull(),
  addressLabel: text('address_label').notNull(),
  planBlob: blob('plan_blob'),
  planFileId: text('plan_file_id'),
  status: text('status').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  buildingStatusIdx: index('idx_apartments_building_status').on(t.buildingId, t.status),
}));

export const households = table('households', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  buildingId: integer('building_id').notNull(),
  apartmentId: integer('apartment_id').notNull(),
  status: text('status').notNull(),
  disambiguator: text('disambiguator'),
  createdAt: createdAt(),
}, (t) => ({
  buildingStatusIdx: index('idx_households_building_status').on(t.buildingId, t.status),
  apartmentIdx: index('idx_households_apartment').on(t.apartmentId),
}));

export const pickupPreferences = table('pickup_preferences', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  householdId: integer('household_id').notNull(),
  availabilityText: text('availability_text').notNull().default(''),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
}, (t) => ({
  householdIdx: uniqueIndex('uidx_pickup_preferences_household').on(t.householdId),
}));

export const deliveryAliases = table('delivery_aliases', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  householdId: integer('household_id').notNull(),
  displayLabel: text('display_label').notNull(),
  normalizedSearchLabel: text('normalized_search_label').notNull(),
  visibility: text('visibility').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  householdIdx: index('idx_delivery_aliases_household').on(t.householdId),
  normalizedLabelIdx: index('idx_delivery_aliases_normalized_label').on(t.normalizedSearchLabel),
}));

export const members = table('members', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  telegramUserId: integer('telegram_user_id').notNull(),
  privateChatId: integer('private_chat_id').notNull(),
  householdId: integer('household_id').notNull(),
  buildingId: integer('building_id').notNull(),
  status: text('status').notNull(),
  language: text('language').notNull(),
  joinedAt: integer('joined_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  revokedAt: integer('revoked_at', { mode: 'timestamp' }),
  consumedInvitationId: integer('consumed_invitation_id'),
}, (t) => ({
  activeAccountIdx: uniqueIndex('uidx_members_active_account_building')
    .on(t.telegramUserId, t.buildingId)
    .where(sql`${t.status} = 'active'`),
  consumedInvitationIdx: uniqueIndex('uidx_members_consumed_invitation').on(t.consumedInvitationId),
}));

export const invitations = table('invitations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  householdId: integer('household_id').notNull(),
  tokenDigest: text('token_digest').notNull(),
  purpose: text('purpose').notNull(),
  issuerMemberId: integer('issuer_member_id'),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  consumedAt: integer('consumed_at', { mode: 'timestamp' }),
  revokedAt: integer('revoked_at', { mode: 'timestamp' }),
  createdAt: createdAt(),
}, (t) => ({
  tokenDigestIdx: uniqueIndex('uidx_invitations_token_digest').on(t.tokenDigest),
  householdConsumedIdx: index('idx_invitations_household_consumed').on(t.householdId, t.consumedAt),
}));

export const parcelReports = table('parcel_reports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  buildingId: integer('building_id').notNull(),
  holdingHouseholdId: integer('holding_household_id').notNull(),
  recipientHouseholdId: integer('recipient_household_id').notNull(),
  createdByMemberId: integer('created_by_member_id').notNull(),
  count: integer('count').notNull().default(1),
  state: text('state').notNull(),
  createdAt: createdAt(),
  resolvedAt: integer('resolved_at', { mode: 'timestamp' }),
}, (t) => ({
  buildingStateIdx: index('idx_parcel_reports_building_state').on(t.buildingId, t.state),
  holdingHouseholdIdx: index('idx_parcel_reports_holding_household').on(t.holdingHouseholdId),
  recipientHouseholdIdx: index('idx_parcel_reports_recipient_household').on(t.recipientHouseholdId),
}));

export const reportMessages = table('report_messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  reportId: integer('report_id').notNull(),
  authorHouseholdId: integer('author_household_id').notNull(),
  body: text('body').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  reportCreatedIdx: index('idx_report_messages_report_created').on(t.reportId, t.createdAt),
}));

export const notificationJobs = table('notification_jobs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  reportId: integer('report_id').notNull(),
  eventType: text('event_type').notNull(),
  targetMemberId: integer('target_member_id').notNull(),
  state: text('state').notNull(),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp' }),
  deduplicationKey: text('deduplication_key').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  deduplicationKeyIdx: uniqueIndex('uidx_notification_jobs_deduplication_key').on(t.deduplicationKey),
  stateAttemptIdx: index('idx_notification_jobs_state_next_attempt').on(t.state, t.nextAttemptAt),
}));

export const securityLog = table('security_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  event: text('event').notNull(),
  subjectHash: text('subject_hash'),
  createdAt: createdAt(),
}, (t) => ({
  createdIdx: index('idx_security_log_created').on(t.createdAt),
}));
```

Do not add `.references()`, `foreignKey()`, schedules, or query code.

- [x] **Step 2: Verify deployment does not migrate**

On the isolated linked test bot, run:

```bash
npx tgcloud push
npx tgcloud migrate --dry-run
```

Expected: `push` deploys modules atomically and leaves the database unchanged; the dry run lists creation of all eleven tables and their indexes. Do not use `push --force`.

- [x] **Step 3: Apply and verify the safe baseline migration**

Run:

```bash
npx tgcloud migrate --safe
npx tgcloud migrate --dry-run
```

Expected: the first command applies safe table and index creation; the second reports no pending schema changes. If authentication is unavailable, record Steps 2 and 3 as blocked.

- [x] **Step 4: Update agent notes**

Add a concise walking-skeleton section to `AGENTS.md` documenting:

```markdown
## Walking skeleton

- Runtime modules live under `tgcloud/`; pure tests live under `test/` and run with `npm test`.
- `handlers/message.js` answers only private, token-free `/start` messages. Synthetic `tgcloud run` calls without `ctx.update` return the reply without sending it.
- Deploy with `npx tgcloud push`; review with `npx tgcloud migrate --dry-run`; apply safe initial schema changes with `npx tgcloud migrate --safe`.
- The complete pilot tables are declared in `tgcloud/schema.js`; no foreign keys are allowed.
```

Preserve the existing issue-tracker, triage-label, domain-doc, and skill guidance.

- [x] **Step 5: Run final local verification**

Run:

```bash
npm test
git diff --check
git status --short
```

Expected: all tests PASS, no whitespace errors, and no `.tgcloud/` credentials or `node_modules/` paths appear in the status output.

- [x] **Step 6: Review against issue #1**

Use the `code-review` skill with the fixed point `HEAD`. Restrict findings to implementation files from this plan, and do not treat the pre-existing uncommitted product and architecture documentation as new implementation work. Confirm each acceptance criterion, note any blocked cloud checks explicitly, and fix any in-scope findings before reporting completion. Do not commit the implementation or review fixes without explicit user confirmation.
