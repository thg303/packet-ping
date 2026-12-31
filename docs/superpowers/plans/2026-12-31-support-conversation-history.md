# Support Conversation History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let residents reopen previous support requests from Help, view a paginated transcript, continue an open request, or start a new one, storing support conversation content for the existing 90-day support retention window.

**Architecture:** Add a `support_messages` table storing each delivered resident or organizer message (`resident`/`organizer`, `text`/`photo`, text/caption, Telegram photo `file_id`, timestamp). Extend Help with a paginated request list and add a paginated transcript screen with `support:list:<page>` and `support:view:<thread_id>_<page>` callbacks. Closed requests are read-only; cleanup deletes stored messages when their thread is missing or closed past the 90-day cutoff. Update the privacy policy and consent policy version to match.

**Tech Stack:** Plain JavaScript modules under `tgcloud/` for Telegram Serverless, Drizzle-like `sdk/db` queries, SQLite schema declared in `tgcloud/schema.js`, Node built-in test runner (`node --test`), German/English/Russian/Ukrainian/Turkish/Arabic translations in `tgcloud/lib/domain/i18n.js`.

**Spec:** `docs/superpowers/specs/2026-12-31-support-conversation-history-design.md`

## Global Constraints

- No foreign keys in `tgcloud/schema.js`.
- Logs never include support message text or photo file IDs.
- Photo bytes are never stored; only the selected Telegram photo file ID is stored.
- Support message rows are inserted only after successful group posting or private relay.
- Closed requests are read-only; only open requests can receive replies.
- Support retention remains 90 days after close; 7-day inactivity close remains unchanged.
- Keep the legal screen unimplemented (`legal:open` remains ignored as before; only its existing screen behavior is untouched).
- User-facing strings must exist in all six languages with matching placeholders and emoji (checked by `test/i18n.test.js`).
- Never paste or commit real tokens or the unlisted privacy policy URL.
- Run `npm test` and `npm run check:bot` before reporting completion; report blocked test-bot or privacy-publish checks as blocked, not passed.

---

### Task 1: Schema, store, retention, and callbacks

**Files:**
- Modify: `tgcloud/schema.js` (after `supportGroupMessages`)
- Modify: `tgcloud/lib/store/support.js`
- Modify: `tgcloud/lib/domain/retention.js` (before `expiredSupportGroupMessages`)
- Modify: `tgcloud/lib/domain/callbacks.js`
- Test: `test/callbacks.test.js`
- Test: `test/retention.test.js`
- Test: `test/support.test.js`

**Interfaces:**
- Consumes: existing `supportThreads`, `supportGroupMessages`, `support_threads` retention behavior, existing `parseCallbackData`/`formatCallbackData`.
- Produces:
  - `supportMessages` table descriptor exported from `tgcloud/schema.js`.
  - `addSupportMessage({ threadId, authorRole, kind, text, photoFileId, now })`
  - `listSupportMessages({ threadId, page = 1, pageSize = 5 })` returning `{ items, page, hasOlder }` where items are chronological.
  - `listSupportThreadsForMember({ memberId, buildingId, page = 1, pageSize = 5 })` returning `{ items, page, hasMore }` ordered by `updatedAt` desc then `id` desc.
  - `formatSupportViewCallback(threadId, page)` and parsed callback `{ key: 'support:view', area: 'support', action: 'view', id, page }`.
  - Retention statement named `expiredSupportMessages`.

- [ ] **Step 1: Write failing callback parsing tests**

Add to `test/callbacks.test.js`:

```js
test('parses support list and transcript callbacks', () => {
  assert.deepEqual(parseCallbackData('support:list:2'), {
    key: 'support:list',
    area: 'support',
    action: 'list',
    id: 2,
  });
  assert.deepEqual(parseCallbackData('support:view:7_3'), {
    key: 'support:view',
    area: 'support',
    action: 'view',
    id: 7,
    page: 3,
  });
  assert.equal(formatCallbackData('support:view', '7_3'), 'support:view:7_3');
  assert.equal(formatSupportViewCallback(7, 3), 'support:view:7_3');
  assert.equal(parseCallbackData('support:view:7'), null);
  assert.equal(parseCallbackData('support:view:7_0'), null);
  assert.equal(parseCallbackData('support:view:0_1'), null);
});
```

Update the import in `test/callbacks.test.js` to:

```js
import {
  formatCallbackData,
  formatSupportViewCallback,
  parseCallbackData,
} from '../tgcloud/lib/domain/callbacks.js';
```

- [ ] **Step 2: Write failing retention test**

In `test/retention.test.js`, extend the existing test `closes inactive support threads and deletes closed ticket metadata after 90 days` by adding rows to the `db.exec` seed after `support_group_messages`:

```sql
    INSERT INTO support_messages
      (id, thread_id, author_role, kind, text, photo_file_id, created_at)
    VALUES
      (1, 1, 'resident', 'text', 'Open thread message', NULL, ${ago(10)}),
      (2, 3, 'resident', 'text', 'Expired thread message', NULL, ${ago(200)}),
      (3, 4, 'organizer', 'photo', 'In-window closed message', 'file-4', ${ago(200)}),
      (4, 999, 'resident', 'text', 'Orphan message', NULL, ${ago(2)});
```

Add assertions after the existing `support_group_messages` assertion:

```js
  assert.deepEqual(ids(db, 'support_messages'), [1, 3]);
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `node --test test/callbacks.test.js test/retention.test.js`
Expected: FAIL because `formatSupportViewCallback` is not exported, `support:list`/`support:view` callbacks are rejected, and `support_messages` has no cleanup statement/table.

- [ ] **Step 4: Add `supportMessages` schema table**

In `tgcloud/schema.js`, after `supportGroupMessages`, add:

```js
export const supportMessages = table('support_messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  threadId: integer('thread_id').notNull(),
  authorRole: text('author_role').notNull(),
  kind: text('kind').notNull(),
  text: text('text'),
  photoFileId: text('photo_file_id'),
  createdAt: createdAt(),
}, (t) => ({
  threadIdx: index('idx_support_messages_thread').on(t.threadId, t.id),
}));
```

- [ ] **Step 5: Add store functions**

In `tgcloud/lib/store/support.js`, change the DB import and schema import:

```js
import db, { and, desc, eq } from 'sdk/db';

import { supportGroupMessages, supportMessages, supportThreads } from '../../schema.js';
```

Add after `createSupportThread`/`getSupportThread` helpers (exact placement after `getSupportThread`):

```js
export async function addSupportMessage({
  threadId,
  authorRole,
  kind,
  text = null,
  photoFileId = null,
  now = new Date(),
}) {
  await db.insert(supportMessages).values({
    threadId,
    authorRole,
    kind,
    text,
    photoFileId,
    createdAt: nowDate(now),
  }).run();
}

export async function listSupportMessages({
  threadId,
  page = 1,
  pageSize = 5,
}) {
  const rows = await db.select().from(supportMessages)
    .where(eq(supportMessages.threadId, threadId))
    .orderBy(desc(supportMessages.id))
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize)
    .all();
  const hasOlder = rows.length > pageSize;
  return {
    items: rows.slice(0, pageSize).reverse(),
    page,
    hasOlder,
  };
}

export async function listSupportThreadsForMember({
  memberId,
  buildingId,
  page = 1,
  pageSize = 5,
}) {
  const rows = await db.select().from(supportThreads)
    .where(and(
      eq(supportThreads.memberId, memberId),
      eq(supportThreads.buildingId, buildingId),
    ))
    .orderBy(desc(supportThreads.updatedAt), desc(supportThreads.id))
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize)
    .all();
  return {
    items: rows.slice(0, pageSize),
    page,
    hasMore: rows.length > pageSize,
  };
}
```

- [ ] **Step 6: Add retention cleanup statement**

In `tgcloud/lib/domain/retention.js`, immediately before the `expiredSupportGroupMessages` statement, add:

```js
    {
      name: 'expiredSupportMessages',
      sql: `DELETE FROM support_messages
        WHERE NOT EXISTS (
          SELECT 1 FROM support_threads
          WHERE support_threads.id = support_messages.thread_id
        ) OR EXISTS (
          SELECT 1 FROM support_threads
          WHERE support_threads.id = support_messages.thread_id
            AND support_threads.status = 'closed'
            AND support_threads.closed_at IS NOT NULL
            AND support_threads.closed_at <= :supportBefore
        )`,
      params: { ':supportBefore': cutoffs.supportBefore },
    },
```

- [ ] **Step 7: Add callback parsing and formatting**

In `tgcloud/lib/domain/callbacks.js`:

1. Add `'support:list'` to `ID_CALLBACKS` next to `'support:reply'`/`'support:close'`.
2. Add near `CALLBACK_PATTERN`:

```js
const SUPPORT_VIEW_SUFFIX = /^([1-9][0-9]*)_([1-9][0-9]*)$/;
```

3. In `parseCallbackData`, after `const base = ...` and before `if (!suffix)` handling continues, add after the `if (!suffix) { ... }` block:

```js
  if (base === 'support:view') {
    const view = SUPPORT_VIEW_SUFFIX.exec(suffix);
    if (!view) return null;
    const id = Number(view[1]);
    const page = Number(view[2]);
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(page)) return null;
    return { key: base, area, action, id, page };
  }
```

4. At the end of the file add:

```js
export function formatSupportViewCallback(threadId, page) {
  return formatCallbackData('support:view', `${threadId}_${page}`);
}
```

- [ ] **Step 8: Run tests to verify they pass**

Run: `node --test test/callbacks.test.js test/retention.test.js test/support.test.js`
Expected: all existing tests pass, including new callback and retention assertions.

- [ ] **Step 9: Commit**

```bash
git add tgcloud/schema.js tgcloud/lib/store/support.js tgcloud/lib/domain/retention.js tgcloud/lib/domain/callbacks.js test/callbacks.test.js test/retention.test.js
git commit -m "feat: add support message store and retention"
```

---

### Task 2: Screens, translations, and support display helpers

**Files:**
- Modify: `tgcloud/lib/domain/support.js`
- Modify: `tgcloud/lib/domain/screens.js`
- Modify: `tgcloud/lib/domain/i18n.js`
- Test: `test/screens.test.js`
- Test: `test/i18n.test.js`
- Test: `test/support.test.js`

**Interfaces:**
- Consumes: `formatSupportViewCallback` from Task 1, existing `formatHistoryTime`, `translate`, `htmlText`, `bold`.
- Produces:
  - `SUPPORT_PAGE_SIZE = 5`
  - `supportRequestItem(language, thread)` -> `{ id, status, when }`
  - `supportMessageItem(language, message)` -> `{ id, authorRole, kind, text, when }`
  - `helpScreen(language, { configured = false, requests = [], page = 1, hasMore = false } = {})`
  - `supportThreadScreen(language, thread, messages, { page = 1, hasOlder = false, configured = false } = {})`

- [ ] **Step 1: Write failing i18n key test**

In `test/i18n.test.js`, add to the existing aligned strings test file a new test:

```js
test('ships aligned support history strings in all six languages', () => {
  const keys = [
    'support_requests_heading',
    'support_request_button',
    'support_status_open',
    'support_status_closed',
    'support_thread_heading',
    'support_thread_you',
    'support_thread_support',
    'support_thread_photo',
    'support_thread_empty',
    'support_older_button',
    'support_newer_button',
  ];
  for (const [language, strings] of Object.entries(translations)) {
    for (const key of keys) {
      assert.equal(typeof strings[key], 'string', `${language}.${key}`);
      assert.ok(strings[key].length > 0, `${language}.${key}`);
    }
    assert.ok(strings.support_request_button.includes('{date}'));
    assert.ok(strings.support_request_button.includes('{status}'));
  }
});
```

- [ ] **Step 2: Write failing screen tests**

Update imports in `test/screens.test.js` to include `helpScreen` and `supportThreadScreen`, then add:

```js
test('builds the help screen with a paged request list', () => {
  assert.deepEqual(helpScreen('en', {
    configured: true,
    requests: [{ id: 12, status: 'open', when: '30.12.2026 12:00' }],
    page: 2,
    hasMore: true,
  }), {
    text: 'Need help? Send your question in this private chat. Only the organizer sees your request.\n\n<b>Your support requests:</b>',
    reply_markup: {
      inline_keyboard: [
        [{ text: '30.12.2026 12:00 · open', callback_data: 'support:view:12_1' }],
        [
          { text: '⬅️ Previous', callback_data: 'support:list:1' },
          { text: 'Next ➡️', callback_data: 'support:list:3' },
        ],
        [{ text: '💬 Ask for help', callback_data: 'support:new' }],
        [{ text: '⬅️ Back', callback_data: 'menu:main' }],
      ],
    },
  });
});

test('builds an open support transcript with actions and paging', () => {
  assert.deepEqual(supportThreadScreen(
    'en',
    { id: 12, status: 'open' },
    [
      { authorRole: 'resident', kind: 'text', text: 'A <question> & more', when: '30.12.2026 12:00' },
      { authorRole: 'organizer', kind: 'photo', text: 'See this', when: '30.12.2026 12:05' },
    ],
    { page: 2, hasOlder: true, configured: true },
  ), {
    text: '<b>Support request</b> · open\n\n<b>You</b> · 30.12.2026 12:00\nA &lt;question&gt; &amp; more\n\n<b>Support</b> · 30.12.2026 12:05\n📷 Photo\nSee this',
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Newer ➡️', callback_data: 'support:view:12_1' },
          { text: '⬅️ Older', callback_data: 'support:view:12_3' },
        ],
        [
          { text: '↩️ Reply', callback_data: 'support:reply:12' },
          { text: '✅ Close request', callback_data: 'support:close:12' },
        ],
        [{ text: '⬅️ Back', callback_data: 'support:open' }],
      ],
    },
  });
});

test('builds a read-only closed support transcript and empty notice', () => {
  const closed = supportThreadScreen('en', { id: 5, status: 'closed' }, [], { configured: true });
  assert.match(closed.text, /<b>Support request<\/b> · closed/);
  assert.match(closed.text, /No messages are saved for this request\./);
  assert.deepEqual(closed.reply_markup.inline_keyboard, [
    [{ text: '⬅️ Back', callback_data: 'support:open' }],
  ]);

  const unconfigured = supportThreadScreen('en', { id: 5, status: 'open' }, [], { configured: false });
  assert.deepEqual(unconfigured.reply_markup.inline_keyboard, [
    [{ text: '✅ Close request', callback_data: 'support:close:5' }],
    [{ text: '⬅️ Back', callback_data: 'support:open' }],
  ]);
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `node --test test/screens.test.js test/i18n.test.js`
Expected: FAIL because new translation keys and screen exports are missing.

- [ ] **Step 4: Add display helpers to `tgcloud/lib/domain/support.js`**

At the top of `tgcloud/lib/domain/support.js`, add:

```js
import { formatHistoryTime } from './format.js';
```

Add after the constants:

```js
export const SUPPORT_PAGE_SIZE = 5;

export function supportRequestItem(language, thread) {
  return {
    id: thread.id,
    status: thread.status,
    when: formatHistoryTime(language, thread.updatedAt ?? thread.createdAt),
  };
}

export function supportMessageItem(language, message) {
  return {
    id: message.id,
    authorRole: message.authorRole,
    kind: message.kind,
    text: message.text ?? null,
    when: formatHistoryTime(language, message.createdAt),
  };
}
```

- [ ] **Step 5: Add translation keys to all six language blocks**

In `tgcloud/lib/domain/i18n.js`, add these keys under each language near the existing `support_*` keys:

German (`de`):
```js
    support_requests_heading: 'Deine Support-Anfragen:',
    support_request_button: '{date} · {status}',
    support_status_open: 'offen',
    support_status_closed: 'geschlossen',
    support_thread_heading: 'Support-Anfrage',
    support_thread_you: 'Du',
    support_thread_support: 'Support',
    support_thread_photo: '📷 Foto',
    support_thread_empty: 'Für diese Anfrage sind keine Nachrichten gespeichert.',
    support_older_button: '⬅️ Ältere',
    support_newer_button: 'Neuere ➡️',
```

English (`en`):
```js
    support_requests_heading: 'Your support requests:',
    support_request_button: '{date} · {status}',
    support_status_open: 'open',
    support_status_closed: 'closed',
    support_thread_heading: 'Support request',
    support_thread_you: 'You',
    support_thread_support: 'Support',
    support_thread_photo: '📷 Photo',
    support_thread_empty: 'No messages are saved for this request.',
    support_older_button: '⬅️ Older',
    support_newer_button: 'Newer ➡️',
```

Russian (`ru`):
```js
    support_requests_heading: 'Ваши обращения в поддержку:',
    support_request_button: '{date} · {status}',
    support_status_open: 'открыто',
    support_status_closed: 'закрыто',
    support_thread_heading: 'Обращение в поддержку',
    support_thread_you: 'Вы',
    support_thread_support: 'Поддержка',
    support_thread_photo: '📷 Фото',
    support_thread_empty: 'Для этого обращения нет сохранённых сообщений.',
    support_older_button: '⬅️ Старее',
    support_newer_button: 'Новее ➡️',
```

Ukrainian (`uk`):
```js
    support_requests_heading: 'Ваші звернення до підтримки:',
    support_request_button: '{date} · {status}',
    support_status_open: 'відкрито',
    support_status_closed: 'закрито',
    support_thread_heading: 'Звернення до підтримки',
    support_thread_you: 'Ви',
    support_thread_support: 'Підтримка',
    support_thread_photo: '📷 Фото',
    support_thread_empty: 'Для цього звернення немає збережених повідомлень.',
    support_older_button: '⬅️ Старіші',
    support_newer_button: 'Новіші ➡️',
```

Turkish (`tr`):
```js
    support_requests_heading: 'Destek talepleriniz:',
    support_request_button: '{date} · {status}',
    support_status_open: 'açık',
    support_status_closed: 'kapalı',
    support_thread_heading: 'Destek talebi',
    support_thread_you: 'Siz',
    support_thread_support: 'Destek',
    support_thread_photo: '📷 Fotoğraf',
    support_thread_empty: 'Bu talep için kayıtlı mesaj yok.',
    support_older_button: '⬅️ Daha eski',
    support_newer_button: 'Daha yeni ➡️',
```

Arabic (`ar`):
```js
    support_requests_heading: 'طلبات الدعم الخاصة بك:',
    support_request_button: '{date} · {status}',
    support_status_open: 'مفتوح',
    support_status_closed: 'مغلق',
    support_thread_heading: 'طلب دعم',
    support_thread_you: 'أنت',
    support_thread_support: 'الدعم',
    support_thread_photo: '📷 صورة',
    support_thread_empty: 'لا توجد رسائل محفوظة لهذا الطلب.',
    support_older_button: '⬅️ الأقدم',
    support_newer_button: 'الأحدث ➡️',
```

- [ ] **Step 6: Update screens**

In `tgcloud/lib/domain/screens.js`, update the callbacks import:

```js
import { formatCallbackData, formatSupportViewCallback } from './callbacks.js';
```

Replace `helpScreen` with:

```js
export function helpScreen(language, {
  configured = false,
  requests = [],
  page = 1,
  hasMore = false,
} = {}) {
  const baseText = translate(language, configured ? 'help_text' : 'help_unavailable_text', translations);
  const text = requests.length > 0
    ? `${baseText}\n\n${bold(translate(language, 'support_requests_heading', translations))}`
    : baseText;
  const rows = requests.map((item) => [{
    text: translate(language, 'support_request_button', translations, {
      date: item.when,
      status: translate(
        language,
        item.status === 'open' ? 'support_status_open' : 'support_status_closed',
        translations,
      ),
    }),
    callback_data: formatSupportViewCallback(item.id, 1),
  }]);
  const paging = [];
  if (page > 1) {
    paging.push(button(language, 'history_prev_button', formatCallbackData('support:list', page - 1)));
  }
  if (hasMore) {
    paging.push(button(language, 'history_next_button', formatCallbackData('support:list', page + 1)));
  }
  if (paging.length > 0) rows.push(paging);
  if (configured) rows.push([button(language, 'support_ask_button', 'support:new')]);
  rows.push([button(language, 'history_back_button', 'menu:main')]);
  return { text, reply_markup: keyboard(rows) };
}
```

Add after `helpScreen`:

```js
function supportMessageBlock(language, message) {
  const senderKey = message.authorRole === 'organizer' ? 'support_thread_support' : 'support_thread_you';
  const sender = translate(language, senderKey, translations);
  const parts = [];
  if (message.kind === 'photo') parts.push(translate(language, 'support_thread_photo', translations));
  if (message.text) parts.push(htmlText(language, message.text));
  return `${bold(sender)} · ${message.when}\n${parts.join('\n')}`;
}

export function supportThreadScreen(
  language,
  thread,
  messages,
  { page = 1, hasOlder = false, configured = false } = {},
) {
  const status = translate(
    language,
    thread.status === 'open' ? 'support_status_open' : 'support_status_closed',
    translations,
  );
  const header = `${bold(translate(language, 'support_thread_heading', translations))} · ${status}`;
  const body = messages.length > 0
    ? messages.map((message) => supportMessageBlock(language, message)).join('\n\n')
    : translate(language, 'support_thread_empty', translations);
  const rows = [];
  const paging = [];
  if (page > 1) {
    paging.push(button(language, 'support_newer_button', formatSupportViewCallback(thread.id, page - 1)));
  }
  if (hasOlder) {
    paging.push(button(language, 'support_older_button', formatSupportViewCallback(thread.id, page + 1)));
  }
  if (paging.length > 0) rows.push(paging);
  if (thread.status === 'open') {
    const actions = [];
    if (configured) {
      actions.push(button(language, 'support_reply_button', formatCallbackData('support:reply', thread.id)));
    }
    actions.push(button(language, 'support_close_button', formatCallbackData('support:close', thread.id)));
    rows.push(actions);
  }
  rows.push([button(language, 'history_back_button', 'support:open')]);
  return { text: `${header}\n\n${body}`, reply_markup: keyboard(rows) };
}
```

- [ ] **Step 7: Run tests to verify they pass**

Run: `node --test test/screens.test.js test/i18n.test.js test/support.test.js`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add tgcloud/lib/domain/support.js tgcloud/lib/domain/screens.js tgcloud/lib/domain/i18n.js test/screens.test.js test/i18n.test.js
git commit -m "feat: add support history screens and copy"
```

---

### Task 3: Record delivered support messages

**Files:**
- Modify: `tgcloud/lib/supportFlow.js`
- Modify: `test/support.test.js`

**Interfaces:**
- Consumes: `addSupportMessage` from Task 1.
- Produces: delivered resident and organizer messages stored with `authorRole` (`resident`/`organizer`), `kind` (`text`/`photo`), `text`, `photoFileId`.

- [ ] **Step 1: Write failing storage tests**

In `test/support.test.js`:

1. Add `support_messages: []` to `tables()` defaults.
2. In `help starts a text ticket that only the organizer sees in the configured group`, after the thread assertions add:

```js
  assert.equal(runtimeTable('support_messages').length, 1);
  assert.equal(runtimeTable('support_messages')[0].threadId, thread.id);
  assert.equal(runtimeTable('support_messages')[0].authorRole, 'resident');
  assert.equal(runtimeTable('support_messages')[0].kind, 'text');
  assert.equal(runtimeTable('support_messages')[0].text, 'My parcel is missing');
  assert.equal(runtimeTable('support_messages')[0].photoFileId, null);
```

3. In `photo tickets relay the Telegram file id and group replies relay back privately`, after the initial posted assertions add:

```js
  assert.equal(runtimeTable('support_messages')[0].kind, 'photo');
  assert.equal(runtimeTable('support_messages')[0].photoFileId, 'large');
  assert.equal(runtimeTable('support_messages')[0].text, 'Photo of the label');
```

After the relayed text assertion add:

```js
  const organizerMessages = runtimeTable('support_messages').filter((row) => row.authorRole === 'organizer');
  assert.equal(organizerMessages.length, 1);
  assert.equal(organizerMessages[0].text, 'We will check the label');
```

4. In `organizer photo replies relay by file id and organizers can close from the group`, after the relayedPhoto assertions add:

```js
  const storedReply = runtimeTable('support_messages').find((row) => row.authorRole === 'organizer');
  assert.equal(storedReply.kind, 'photo');
  assert.equal(storedReply.photoFileId, 'reply-large');
  assert.equal(storedReply.text, 'See attached');
```

5. Add a new test:

```js
test('failed deliveries store no support messages', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk({ supportGroupMemberCount: 3 });

  await handleCallbackQuery(privateCallback('support:new'), update());
  await handleMessage(privateMessage('Should not be stored'), update());

  assert.equal(runtimeTable('support_messages').length, 0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/support.test.js`
Expected: FAIL because no `support_messages` rows are inserted.

- [ ] **Step 3: Add recording helper and calls in `tgcloud/lib/supportFlow.js`**

Update the store import:

```js
import {
  addSupportGroupMessage,
  addSupportMessage,
  closeSupportThread,
  findSupportThreadByGroupMessage,
  findSupportThreadByGroupThread,
  getSupportThread,
  touchSupportThread,
} from './store/support.js';
```

Add after `supportPhotoFileId`:

```js
async function recordSupportMessage({
  threadId,
  authorRole,
  text,
  fileId,
}) {
  try {
    await addSupportMessage({
      threadId,
      authorRole,
      kind: fileId ? 'photo' : 'text',
      text: text ?? null,
      photoFileId: fileId ?? null,
    });
  } catch (error) {
    writeLog('support_message_store', {
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
}
```

In `postSupportRequestToGroup`, inside the successful `try` block after `await addSupportGroupMessage(...)`, add:

```js
    await recordSupportMessage({
      threadId,
      authorRole: 'resident',
      text,
      fileId,
    });
```

In `postSupportFollowupToGroup`, inside the successful `try` block after `await touchSupportThread(thread.id, new Date());`, add:

```js
    await recordSupportMessage({
      threadId: thread.id,
      authorRole: 'resident',
      text,
      fileId,
    });
```

In `relaySupportReplyToResident`, inside the successful `try` block after `await touchSupportThread(thread.id, new Date());`, add:

```js
    await recordSupportMessage({
      threadId: thread.id,
      authorRole: 'organizer',
      text,
      fileId,
    });
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/support.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tgcloud/lib/supportFlow.js test/support.test.js
git commit -m "feat: store delivered support conversation messages"
```

---

### Task 4: Wire help list and transcript handlers

**Files:**
- Modify: `tgcloud/handlers/message.js`
- Modify: `tgcloud/handlers/callback_query.js`
- Test: `test/support.test.js`

**Interfaces:**
- Consumes: `listSupportThreadsForMember`, `listSupportMessages` (Task 1), `supportRequestItem`, `supportMessageItem`, `SUPPORT_PAGE_SIZE` (Task 2), `helpScreen`, `supportThreadScreen` (Task 2).
- Produces: `/help` and `support:open` show page-1 request list; `support:list:<page>` pages the list; `support:view:<thread_id>_<page>` opens transcript; unconfigured support hides New request/Reply and direct `support:reply` returns unavailable.

- [ ] **Step 1: Write failing handler tests**

Add to `test/support.test.js`:

```js
test('help lists requests and opens the transcript for the owning member', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  await handleCallbackQuery(privateCallback('support:new'), update());
  await handleMessage(privateMessage('My <parcel> & label'), update());
  const ticketMessageId = runtimeTable('support_threads')[0].groupMessageId;
  await handleMessage(groupMessage('We will check it', { replyTo: ticketMessageId }), update());

  const help = await handleCallbackQuery(privateCallback('support:open'), update());
  assert.match(help.text, /Your support requests:/);
  const buttons = help.reply_markup.inline_keyboard.flat();
  assert.ok(buttons.some((button) => button.callback_data === 'support:view:1_1'));
  assert.ok(buttons.some((button) => button.callback_data === 'support:new'));

  const transcript = await handleCallbackQuery(privateCallback('support:view:1_1'), update());
  assert.match(transcript.text, /<b>Support request<\/b> · open/);
  assert.match(transcript.text, /<b>You<\/b> · /);
  assert.match(transcript.text, /My &lt;parcel&gt; &amp; label/);
  assert.match(transcript.text, /<b>Support<\/b> · /);
  assert.match(transcript.text, /We will check it/);
  const transcriptButtons = transcript.reply_markup.inline_keyboard.flat();
  assert.ok(transcriptButtons.some((button) => button.callback_data === 'support:reply:1'));
  assert.ok(transcriptButtons.some((button) => button.callback_data === 'support:close:1'));
  assert.ok(transcriptButtons.some((button) => button.callback_data === 'support:open'));
});

test('closed transcripts are read-only and other members cannot open them', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  await handleCallbackQuery(privateCallback('support:new'), update());
  await handleMessage(privateMessage('Question'), update());
  await handleCallbackQuery(privateCallback('support:close:1'), update());

  const closed = await handleCallbackQuery(privateCallback('support:view:1_1'), update());
  const closedButtons = closed.reply_markup.inline_keyboard.flat();
  assert.ok(!closedButtons.some((button) => button.callback_data?.startsWith('support:reply')));
  assert.ok(!closedButtons.some((button) => button.callback_data?.startsWith('support:close')));
  assert.ok(closedButtons.some((button) => button.callback_data === 'support:open'));

  resetRuntimeDb(tables({
    support_threads: [{
      id: 9,
      memberId: 2,
      householdId: 20,
      buildingId: 1,
      telegramUserId: 502,
      privateChatId: 502,
      language: 'en',
      status: 'closed',
      groupChatId: -1001,
      groupMessageId: 99,
      groupThreadId: null,
      createdAt: NOW,
      updatedAt: NOW,
      closedAt: NOW,
      closedReason: 'resident',
    }],
    support_messages: [],
  }));
  const denied = await handleCallbackQuery(privateCallback('support:view:9_1'), update());
  assert.match(denied.text, /Support is temporarily unavailable/);
});

test('legacy requests show an empty transcript and unconfigured support hides new and reply', async () => {
  resetRuntimeDb(tables({
    support_settings: [],
    support_threads: [{
      id: 1,
      memberId: 1,
      householdId: 10,
      buildingId: 1,
      telegramUserId: 501,
      privateChatId: 501,
      language: 'en',
      status: 'open',
      groupChatId: -1001,
      groupMessageId: 10,
      groupThreadId: null,
      createdAt: NOW,
      updatedAt: NOW,
      closedAt: null,
      closedReason: null,
    }],
    support_messages: [],
  }));
  resetRuntimeSdk();

  const help = await handleCallbackQuery(privateCallback('support:open'), update());
  assert.ok(!help.reply_markup.inline_keyboard.flat().some((button) => button.callback_data === 'support:new'));
  assert.ok(help.reply_markup.inline_keyboard.flat().some((button) => button.callback_data === 'support:view:1_1'));

  const transcript = await handleCallbackQuery(privateCallback('support:view:1_1'), update());
  assert.match(transcript.text, /No messages are saved for this request\./);
  const buttons = transcript.reply_markup.inline_keyboard.flat();
  assert.ok(!buttons.some((button) => button.callback_data?.startsWith('support:reply')));
  assert.ok(buttons.some((button) => button.callback_data === 'support:close:1'));

  const directReply = await handleCallbackQuery(privateCallback('support:reply:1'), update());
  assert.match(directReply.text, /Support is temporarily unavailable/);
});

test('transcript pagination shows older and newer pages', async () => {
  const rows = [1, 2, 3, 4, 5, 6].map((id) => ({
    id,
    threadId: 1,
    authorRole: id % 2 === 0 ? 'organizer' : 'resident',
    kind: 'text',
    text: `Message ${id}`,
    photoFileId: null,
    createdAt: NOW,
  }));
  resetRuntimeDb(tables({
    support_threads: [{
      id: 1,
      memberId: 1,
      householdId: 10,
      buildingId: 1,
      telegramUserId: 501,
      privateChatId: 501,
      language: 'en',
      status: 'open',
      groupChatId: -1001,
      groupMessageId: 10,
      groupThreadId: null,
      createdAt: NOW,
      updatedAt: NOW,
      closedAt: null,
      closedReason: null,
    }],
    support_messages: rows,
  }));
  resetRuntimeSdk();

  const first = await handleCallbackQuery(privateCallback('support:view:1_1'), update());
  assert.match(first.text, /Message 6/);
  assert.doesNotMatch(first.text, /Message 1/);
  const older = first.reply_markup.inline_keyboard.flat()
    .find((button) => button.callback_data === 'support:view:1_2');
  assert.ok(older);

  const second = await handleCallbackQuery(privateCallback('support:view:1_2'), update());
  assert.match(second.text, /Message 1/);
  assert.doesNotMatch(second.text, /Message 2/);
  assert.ok(second.reply_markup.inline_keyboard.flat()
    .some((button) => button.callback_data === 'support:view:1_1'));
});

test('/help lists previous requests for the member', async () => {
  resetRuntimeDb(tables({
    support_threads: [{
      id: 1,
      memberId: 1,
      householdId: 10,
      buildingId: 1,
      telegramUserId: 501,
      privateChatId: 501,
      language: 'en',
      status: 'closed',
      groupChatId: -1001,
      groupMessageId: 10,
      groupThreadId: null,
      createdAt: NOW,
      updatedAt: NOW,
      closedAt: NOW,
      closedReason: 'resident',
    }],
    support_messages: [],
  }));
  resetRuntimeSdk();

  const help = await handleMessage(privateMessage('/help'), update());
  assert.ok(help.reply_markup.inline_keyboard.flat()
    .some((button) => button.callback_data === 'support:view:1_1'));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/support.test.js`
Expected: FAIL because handlers still render the old help screen and do not handle `support:list`/`support:view`.

- [ ] **Step 3: Update `tgcloud/handlers/message.js`**

Update imports:

```js
import {
  parseHelpCommand,
  parseSupportGroupCommand,
  parseSupportGroupInfoCommand,
  supportRequestItem,
  validateSupportMessage,
} from '../lib/domain/support.js';
```

Add to the store/support import:

```js
  listSupportThreadsForMember,
```

Replace the help reply construction inside `handleHelpCommand` (after `const configured = ...`) with:

```js
    const result = await listSupportThreadsForMember({
      memberId: auth.member.id,
      buildingId: auth.member.buildingId,
      page: 1,
    });
    const requests = result.items.map((thread) => supportRequestItem(language, thread));
    return sendReply({
      chatId: command.chatId,
      ...helpScreen(language, {
        configured,
        requests,
        page: 1,
        hasMore: result.hasMore,
      }),
    }, 'help', { chat_type: chatType, language }, ctx);
```

- [ ] **Step 4: Update `tgcloud/handlers/callback_query.js`**

Update imports:

```js
import {
  SUPPORT_PAGE_SIZE,
  supportMessageItem,
  supportRequestItem,
} from '../lib/domain/support.js';
```

Update screens import to include `supportThreadScreen`.

Update store/support import:

```js
import {
  closeSupportThread,
  closeSupportThreadsForMember,
  getSupportThread,
  listSupportMessages,
  listSupportThreadsForMember,
} from '../lib/store/support.js';
```

Replace `handleSupportCallback` with:

```js
async function handleSupportCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields) {
  const auth = await requireMember(telegramUserId);
  if (!auth.ok) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }
  const member = auth.member;
  const language = member.language;
  const memberFields = { ...fields, language };
  const configured = (await getSupportGroupChatId()) !== null;

  const renderHelp = async (page) => {
    const result = await listSupportThreadsForMember({
      memberId: member.id,
      buildingId: member.buildingId,
      page,
      pageSize: SUPPORT_PAGE_SIZE,
    });
    const requests = result.items.map((thread) => supportRequestItem(language, thread));
    return editScreen(
      query,
      ctx,
      helpScreen(language, {
        configured,
        requests,
        page: result.page,
        hasMore: result.hasMore,
      }),
      page === 1 ? 'help' : 'support_list',
      memberFields,
    );
  };

  if (parsed.key === 'support:open') {
    return await renderHelp(1);
  }
  if (parsed.key === 'support:list') {
    return await renderHelp(parsed.id);
  }
  if (parsed.key === 'support:new') {
    if (!configured) {
      return editScreen(query, ctx, supportUnavailableScreen(language), 'support_unavailable', memberFields);
    }
    await setAwaiting(telegramUserId, { state: 'support_new' });
    return editScreen(query, ctx, supportPromptScreen(language), 'support_prompt', memberFields);
  }

  const thread = await getSupportThread(parsed.id);
  if (!thread || thread.memberId !== member.id || thread.buildingId !== member.buildingId) {
    return editScreen(query, ctx, supportUnavailableScreen(language), 'support_unavailable', memberFields);
  }
  if (parsed.key === 'support:view') {
    const result = await listSupportMessages({
      threadId: thread.id,
      page: parsed.page,
      pageSize: SUPPORT_PAGE_SIZE,
    });
    const messages = result.items.map((message) => supportMessageItem(language, message));
    return editScreen(
      query,
      ctx,
      supportThreadScreen(language, thread, messages, {
        page: parsed.page,
        hasOlder: result.hasOlder,
        configured,
      }),
      'support_thread',
      memberFields,
    );
  }
  if (parsed.key === 'support:reply') {
    if (!configured) {
      return editScreen(query, ctx, supportUnavailableScreen(language), 'support_unavailable', memberFields);
    }
    if (thread.status !== 'open') {
      return editScreen(query, ctx, supportClosedScreen(language), 'support_closed', memberFields);
    }
    await setAwaiting(telegramUserId, {
      state: `support_reply:${thread.id}`,
      threadId: thread.id,
    });
    return editScreen(
      query,
      ctx,
      supportPromptScreen(language, { reply: true }),
      'support_reply_prompt',
      memberFields,
    );
  }
  if (parsed.key === 'support:close') {
    const closed = await closeSupportThread(thread.id, 'resident', new Date());
    if (closed && ctx?.update) await clearSupportGroupTicketKeyboard(thread);
    return editScreen(query, ctx, supportClosedScreen(language), 'support_closed', memberFields);
  }

  writeLog('callback_unhandled', { ...memberFields, outcome: 'ignored' });
  return ctx?.update ? null : { ignored: true };
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test test/support.test.js test/callbacks.test.js test/screens.test.js`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tgcloud/handlers/message.js tgcloud/handlers/callback_query.js test/support.test.js
git commit -m "feat: show support request history from help"
```

---

### Task 5: Privacy policy and consent version

**Files:**
- Modify: `docs/privacy-policy-final.md`
- Modify: `tgcloud/lib/config.js`
- Test: `test/support.test.js` or new `test/privacy.test.js`

**Interfaces:**
- Consumes: `CONSENT_POLICY_VERSION` in `tgcloud/lib/config.js`.
- Produces: privacy policy source matching stored support conversation behavior and policy version `2026-12-31`.

- [ ] **Step 1: Add failing consistency test**

Create `test/privacy.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { CONSENT_POLICY_VERSION } from '../tgcloud/lib/config.js';

test('privacy policy version matches the configured consent policy version', () => {
  const policy = readFileSync(new URL('../docs/privacy-policy-final.md', import.meta.url), 'utf8');
  assert.ok(policy.includes(`Richtlinienversion: \`${CONSENT_POLICY_VERSION}\``));
  assert.ok(policy.includes(`Der Bot verwendet derzeit die Richtlinienversion \`${CONSENT_POLICY_VERSION}\``));
});

test('privacy policy describes stored support conversations and 90-day deletion', () => {
  const policy = readFileSync(new URL('../docs/privacy-policy-final.md', import.meta.url), 'utf8');
  assert.doesNotMatch(policy, /Der Bot speichert keine Support-Nachrichteninhalte/);
  assert.match(policy, /Support-Nachrichten/);
  assert.match(policy, /90 Tage nach Schließung/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/privacy.test.js`
Expected: FAIL because policy still says no support content is stored and versions are `2026-12-30`/prose mismatch.

- [ ] **Step 3: Update `tgcloud/lib/config.js`**

Set:

```js
export const CONSENT_POLICY_VERSION = '2026-12-31';
```

- [ ] **Step 4: Update `docs/privacy-policy-final.md`**

Apply these exact content changes:

1. Version lines 5 and 99: `2026-12-30` -> `2026-12-31`.
2. Section 2 final sentence (line 16) replace:
   `Support-Anfragen und dabei übermittelte Fotos werden nicht dauerhaft durch den Bot gespeichert, sondern über Telegram an die verantwortliche Person weitergeleitet.`
   with:
   `Support-Anfragen und Antworten darauf speichert der Bot als Nachrichtenverlauf, damit Bewohner ihre bisherigen Anfragen im Hilfe-Bereich erneut ansehen können. Gespeichert werden Text, optionale Bildunterschrift, Zeitpunkt und gegebenenfalls die Telegram-Dateikennung eines Fotos; Bilddaten speichert der Bot nicht. Der Verlauf wird 90 Tage nach Schließung der Anfrage gelöscht.`
3. Section 3 table Support row replace with:
   `| Support-Anfragen mit Name, Wohnung, Nachrichtenverlauf (Absenderrolle, Text, optionale Bildunterschrift, Zeitpunkt und optionale Telegram-Dateikennung) sowie Thread- und Nachrichtenkennungen, Status und Zeitpunkten | Support-Anfragen der Bewohner an die verantwortliche Person weiterleiten und beantworten sowie den bisherigen Verlauf in der Support-Funktion anzeigen | Von Bewohnern und der verantwortlichen Person eingegebene Nachrichten und Fotos; Telegram liefert die Dateikennung beim Senden eines Fotos | Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse) |`
4. Section 3 support paragraph (line 40) replace the sentences `Der Bot speichert keine Support-Nachrichteninhalte und keine Bilddaten; er speichert nur die Zuordnung von Thread- und Nachrichtenkennungen sowie Status und Zeitpunkte.` with:
   `Der Bot speichert den Verlauf einer Support-Anfrage (Absenderrolle, Text, optionale Bildunterschrift, Zeitpunkt und gegebenenfalls Telegram-Dateikennung) sowie die Zuordnung von Thread- und Nachrichtenkennungen, Status und Zeitpunkten, damit Sie die Anfrage im Hilfe-Bereich erneut öffnen können. Bilddaten speichert der Bot nicht; Dateikennungen werden nicht protokolliert. Geschlossene Support-Anfragen werden samt gespeichertem Verlauf 90 Tage nach der Schließung gelöscht.`
5. Section 4 bullet about support add:
   `- Support-Anfragen, Antworten und optionale Fotos sind für die verantwortliche Person über die private Support-Gruppe sichtbar. Im Hilfe-Bereich sieht ein Mitglied ausschließlich den eigenen gespeicherten Verlauf seiner Support-Anfragen; anderen Bewohnern zeigt der Bot diese Inhalte nicht.`
6. Section 6 table Support row replace with:
   `| Support-Anfragen | Automatische Schließung nach 7 Tagen ohne Aktivität. Metadaten und gespeicherter Nachrichtenverlauf einer geschlossenen Support-Anfrage (Nachrichten, Bildunterschriften, Dateikennungen, Thread- und Nachrichtenkennungen, Status und Zeitpunkte) werden 90 Tage nach Schließung gelöscht. Nachrichteninhalte und Fotos bleiben zusätzlich in den jeweiligen Telegram-Chats gespeichert und werden dort durch den Bot nicht automatisch gelöscht. |`
7. Section 6 account deletion paragraph (line 77) replace `Offene Support-Anfragen werden geschlossen; bereits im privaten Chat oder in der Support-Gruppe zugestellte Nachrichten und Fotos werden dadurch nicht gelöscht.` with:
   `Offene Support-Anfragen werden geschlossen; der gespeicherte Verlauf wird 90 Tage nach Schließung gelöscht. Bereits im privaten Chat oder in der Support-Gruppe zugestellte Nachrichten und Fotos werden dadurch nicht gelöscht.`
8. Section 7 line 83 replace `Wenn Sie Ihr Konto löschen, werden offene Support-Anfragen geschlossen; bereits im privaten Chat oder in der Support-Gruppe zugestellte Nachrichten und Fotos bleiben bei Telegram gespeichert.` with:
   `Wenn Sie Ihr Konto löschen, werden offene Support-Anfragen geschlossen und der gespeicherte Verlauf 90 Tage nach Schließung gelöscht; bereits im privaten Chat oder in der Support-Gruppe zugestellte Nachrichten und Fotos bleiben bei Telegram gespeichert.`
9. Section 8 line 93 replace `Er speichert keine Support-Nachrichteninhalte und keine Bilddaten; Dateikennungen werden nicht protokolliert.` with:
   `Er speichert Support-Nachrichteninhalte und optionale Telegram-Dateikennungen nur für den Verlauf im Hilfe-Bereich und löscht sie mit der Anfrage 90 Tage nach Schließung; Bilddaten speichert er nicht und Dateikennungen werden nicht protokolliert.`

- [ ] **Step 5: Run privacy test**

Run: `node --test test/privacy.test.js`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tgcloud/lib/config.js docs/privacy-policy-final.md test/privacy.test.js
git commit -m "docs: update privacy policy for support history"
```

---

### Task 6: ADR, specs, architecture, and agent notes

**Files:**
- Create: `docs/adr/0039-support-conversation-history.md`
- Modify: `UI_SPEC.md`
- Modify: `docs/architecture.md`
- Modify: `AGENTS.md`

**Interfaces:**
- Consumes: implemented behavior and privacy retention from Tasks 1-5.
- Produces: documentation matching code.

- [ ] **Step 1: Write ADR-0039**

Create `docs/adr/0039-support-conversation-history.md`:

```md
# Support conversation history

Residents need to reopen previous support requests from Help and add to an open request. The bot stores each delivered resident or organizer support message in `support_messages` with thread id, author role, kind (`text` or `photo`), text or caption, optional Telegram photo file id, and timestamp. Rows are written only after successful group posting or private relay; failed deliveries store nothing. Photo bytes are never stored and logs never include content or file ids.

Help lists the member's requests with status and date, paginated 5 per page. Opening a request shows a paginated transcript (5 messages per page) with Reply and Close for open requests and read-only history for closed requests. Legacy threads without stored messages show an empty-history notice. Closed requests are not reopened; a member starts a new request instead.

Stored messages are deleted with the thread under the existing support retention rule: 7-day inactivity closes a request and closed thread metadata plus stored conversation content are deleted 90 days after close. Account deletion continues to close open requests; stored content follows the same 90-day rule. This amends the support sections of ADR-0015 and ADR-0024 and requires the privacy notice and consent policy version to be updated. The privacy page is republished by the operator through the publish-privacy workflow after merge.
```

- [ ] **Step 2: Update `UI_SPEC.md`**

Update these sections:

- `help` screen: add heading/request-list buttons with 5-per-page paging, keep `Ask for help` only when support is configured, keep Back; add note that previous requests are listed even when support is temporarily unconfigured.
- Add `support_thread` screen section: text header `<b>Support request</b> · open|closed`, message blocks `<b>You|Support</b> · time` then text or `📷 Photo` plus caption, empty notice for legacy threads, Older/Newer pagination, Reply only when open and configured, Close when open, Back to `support:open`.
- `support_reply` / `support_closed` trigger notes remain, and mention stored conversation deletion with closed ticket metadata after 90 days.
- Support group messages section: replace `Message content and image bytes are not stored in the database; logs never contain text or file IDs.` with `Delivered resident and organizer messages (text/caption, optional Telegram photo file ID, role, timestamp) are stored in support_messages for the member transcript and deleted with the thread 90 days after close; image bytes are never stored and logs never contain text or file IDs.`
- Flow diagram: add `help -->|support:view:thread_id_page| support_thread`, `help -->|support:list:page| help`, `support_thread -->|support:reply:thread_id| support_prompt`, `support_thread -->|support:close:thread_id| support_closed`.
- Callbacks table: add `support:list:<page>` and `support:view:<thread_id>_<page>`.

- [ ] **Step 3: Update `docs/architecture.md`**

- Add `support_messages` table row to the data model table: `id`, `thread_id`, `author_role`, `kind`, `text` nullable, `photo_file_id` nullable, `created_at`; index `(thread_id, id)`; stores delivered conversation content, no image bytes.
- In section 5.6, describe delivery-only storage and the Help transcript/pagination/read-only behavior.
- In the retention/cleanup section, add that stored support messages are deleted when missing or when the thread is closed past the 90-day cutoff.
- Update threat model T19 to state that support conversation content is stored in the application database for 90 days after close, only for the owning member's transcript, never logged, and deleted by cleanup; organizer group visibility and Telegram copies remain as before.

- [ ] **Step 4: Update `AGENTS.md`**

Update the support module notes:

- `handlers/message.js` and `handlers/callback_query.js` now expose previous support requests from Help, open paginated transcripts (`support:list:<page>`, `support:view:<thread_id>_<page>`), allow replies on open requests only, and keep closed requests read-only.
- `tgcloud/lib/supportFlow.js` stores delivered support messages in `support_messages`; logs omit text and file IDs; closed support threads and their stored conversation content are deleted after 90 days.
- `tasks/cleanup.js` / retention note includes support message cleanup.

- [ ] **Step 5: Run documentation checks**

Run: `npm test`
Expected: PASS. Documentation changes do not add new test failures.

- [ ] **Step 6: Commit**

```bash
git add docs/adr/0039-support-conversation-history.md UI_SPEC.md docs/architecture.md AGENTS.md
git commit -m "docs: document support conversation history"
```

---

### Task 7: Verification and test bot run

**Files:** none modified unless fixes are needed.

- [ ] **Step 1: Run pure tests**

Run: `npm test`
Expected: all tests pass.

- [ ] **Step 2: Run bot check**

Run: `npm run check:bot`
Expected: pure tests pass, `tgcloud push` succeeds against the configured test bot, and `tgcloud migrate --dry-run` shows only the additive `support_messages` table/index (and no destructive changes).

- [ ] **Step 3: Apply safe migration**

Run: `npx tgcloud migrate --safe`
Expected: additive migration applied to the isolated test bot. If the dry run shows anything other than safe additive changes, do not run this step; report it as blocked.

- [ ] **Step 4: Run synthetic support checks**

Use `npx tgcloud run` against the isolated test bot to verify:

- `/help` shows the request list and `support:new` starts a request.
- Sending a support request stores a resident message and shows it in `support:view:<id>_1`.
- Organizer reply relays and appears as an organizer message in the transcript.
- Closing the request makes the transcript read-only and removes Reply/Close.
- Legacy thread with no `support_messages` shows the empty-history notice.

Report any check that cannot run as blocked, never as passed. Do not claim the hosted privacy policy page was updated or verified; that is an operator action through `.github/workflows/publish-privacy.yml`.

- [ ] **Step 5: Report completion**

Report changed files, test results, migration result, synthetic checks run, and the blocked operator privacy publish action. Only commit additional fixes if verification required changes.
