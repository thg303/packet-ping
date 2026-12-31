# Support Conversation History Design

Date: 2026-12-31
Status: Proposed

## Context

Residents can open support requests from `Help` (`support:open` or `/help`). A request creates a `support_threads` row and posts the resident's name, flat, text, and optional photo to the organizer-only support group. Organizer replies are relayed to the resident's private chat with Reply and Close buttons.

Today the bot stores no support message content. `UI_SPEC.md`, `docs/architecture.md`, and `docs/privacy-policy-final.md` promise that only thread IDs, message mappings, status, and timestamps are kept. The `Help` screen can only start a new request, and the resident cannot reopen a previous request or add to an open one from there.

## Goal

Let an active member open `Help` to see their previous support requests, view a request's conversation transcript, continue an open request, or start a new one. Closed requests are read-only. Conversations are stored by the bot only as long as the closed request metadata stays within the existing 90-day support retention window.

## Non-goals

- Reopening closed requests. A closed request stays read-only; a member starts a new request instead.
- Rendering stored photos inline in the transcript or re-sending them. Photos are represented by a marker and caption; the stored Telegram `file_id` is kept for retention and future use but not sent by this feature.
- Organizer-side history screens. Organizer continues to use the support group.
- New support notification behavior, rate limits, or group membership checks.

## Approaches considered

1. **`support_messages` table (chosen).** One row per resident or organizer message with `thread_id`, `author_role`, `kind`, `text`, `photo_file_id`, and `created_at`. Cleanup deletes rows when their thread is missing or closed past the 90-day cutoff.
2. **JSON transcript column on `support_threads`.** Fewer objects, but appending is a read-modify-write race and the column grows without bound.
3. **Store text/caption only, not photo file IDs.** Simpler privacy story, but loses photos from reopened history.

## Data model

Add to `tgcloud/schema.js`:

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

- `author_role`: `resident` or `organizer`.
- `kind`: `text` or `photo`.
- `text`: trimmed resident text or organizer reply text/caption; `null` for a photo without caption.
- `photo_file_id`: selected Telegram photo file ID for photo messages; `null` for text messages.
- No foreign keys, matching the schema rule.

This is an additive schema migration.

## Storage rules

Messages are recorded only after successful delivery:

- New resident request: after `postSupportRequestToGroup` succeeds and the thread group mapping is saved, insert a `resident` message with the validated text and selected photo `fileId`.
- Resident follow-up: after `postSupportFollowupToGroup` succeeds, insert a `resident` message on the existing thread.
- Organizer reply: after `relaySupportReplyToResident` successfully sends the text or photo to the resident's private chat, insert an `organizer` message with the reply text/caption and photo `fileId`.

Ignored group messages, failed tickets, and failed relays are never stored. Message insertion failures are logged without content or file IDs and do not undo an already delivered ticket or reply.

Photo bytes are never stored. Only Telegram file IDs are stored, matching plan-photo cache handling. Logs never include message text or file IDs.

Legacy threads created before this change have no rows in `support_messages`; opening them shows an empty-history notice.

## Member UI

### Help and request list

`support:open` and `/help` keep the existing help text. When support is configured, `Ask for help` (`support:new`) remains. The screen additionally lists the member's requests in `support_threads` for their `memberId` and `buildingId`, newest `updated_at` first, 5 per page:

- Each item button shows the request date and status (open or closed) and uses callback `support:view:<thread_id>_<page>` to open page 1 of the transcript.
- Pagination uses `support:list:<page>` for pages 2 and up, with previous/next buttons when needed.
- If there are no requests, the list section is omitted and the screen matches today's behavior.
- If support is currently unconfigured, stored history is still listed and viewable, but `Ask for help` is hidden.

### Request transcript

`support:view:<thread_id>_<page>` opens an editable transcript screen. Authorization reuses the existing check: the thread must exist and match the caller's `memberId` and `buildingId`; otherwise show the existing unavailable screen.

- Page size is 5 messages to stay safely under Telegram's 4096-character limit (each stored message is at most 600 characters).
- Page 1 is the newest page. Rows are selected by `id` descending for a thread, then displayed in chronological `id` ascending order.
- Each block shows a bold sender label (`You` or `Support`), the formatted time (`Europe/Berlin`, same formatter as history), then the escaped message text. Photo messages show a translated photo marker and the caption when present.
- Navigation: `Older` when older rows exist, `Newer` when page > 1, and `Back` to `support:open`.
- Open request: `Reply` (`support:reply:<thread_id>`, existing flow) is shown only when support is configured; `Close` (`support:close:<thread_id>`, existing flow) is shown whenever the request is open.
- Closed request: no Reply or Close button; transcript is read-only.
- No stored messages (legacy thread): show the translated empty-history notice with the same navigation and open/closed actions.

### Callback parsing

- Add `support:list` as an ID callback with a positive page number.
- Add a dedicated compound parse for `support:view` with suffix `<thread_id>_<page>` (both positive integers), returning `{ key: 'support:view', area: 'support', action: 'view', id, page }`.
- Keep `support:reply:<thread_id>` and `support:close:<thread_id>` unchanged.
- Add a `formatSupportViewCallback(threadId, page)` helper so formatting and parsing stay paired.

## Store API

Add to `tgcloud/lib/store/support.js`:

- `addSupportMessage({ threadId, authorRole, kind, text, photoFileId, now })`
- `listSupportMessages({ threadId, page = 1, pageSize = 5 })` returning `{ items, page, hasOlder }`, newest-page selection, chronological display order.
- `listSupportThreadsForMember({ memberId, buildingId, page = 1, pageSize = 5 })` returning `{ items, page, hasMore }`, ordered by `updatedAt` descending then `id` descending.

## Retention and account deletion

Update `tgcloud/lib/domain/retention.js`:

- Add `expiredSupportMessages` before `expiredSupportThreads`: delete `support_messages` rows whose thread does not exist or whose thread is closed with `closed_at <= :supportBefore` (the existing 90-day cutoff).
- Existing `closedInactiveSupportThreads` (7 days), `closedMemberlessSupportThreads`, and thread/group-mapping deletion after 90 days remain unchanged.
- Account deletion still closes open requests through `closeSupportThreadsForMember`; stored conversation rows are deleted with the thread at the 90-day cutoff, matching the approved choice.

## Privacy policy and consent

Storing support conversations contradicts the current privacy policy. Update `docs/privacy-policy-final.md`:

- Section 2: replace the promise that support requests/photos are not persistently stored with a description of stored conversation history, 90-day deletion after close, and no image bytes stored by the bot.
- Section 3 table row and support paragraph: include stored conversation messages (role, text, optional Telegram photo file ID, timestamps), add showing the member's history in Help to the purpose, and keep the note that logs omit content and file IDs.
- Section 4: the member can see only their own stored transcript; other residents still have no access; organizer group visibility is unchanged.
- Section 6 table and account-deletion paragraphs: stored support messages, captions, and file IDs are deleted with the thread 90 days after close; Telegram chat copies remain.
- Section 7 and 8: align account-deletion and security wording with stored support content and retention, without adding unverified security claims.
- Bump the policy version from `2026-12-30` to `2026-12-31` in the document and `CONSENT_POLICY_VERSION` in `tgcloud/lib/config.js`, unless the operator chooses a different publication version before release.

Do not hand-edit generated `_site/privacy.html`. After merge, the operator must republish through `.github/workflows/publish-privacy.yml` with the real `PP_*` secrets and confirm the hosted unlisted URL shows the updated policy. This step is an operator action and is reported as such, not as verified locally.

## Documentation and ADR

- Add `docs/adr/0039-support-conversation-history.md` recording stored support messages, delivery-only insertion, read-only closed requests, and 90-day retention tied to the thread.
- Update `UI_SPEC.md`: help screen request list, transcript screen, callbacks, flow diagram, retention statement, and privacy-sensitive data wording.
- Update `docs/architecture.md`: `support_messages` table, section 5.6 delivery/storage/view behavior, cleanup description, and threat model T19 (content now stored for 90 days, never logged, deleted at expiry).
- Update `AGENTS.md` support module summary.
- Update `docs/privacy-policy-final.md` as described above.

## Internationalization

Add all new user-facing strings in German, English, Russian, Ukrainian, Turkish, and Arabic, following the existing German fallback and English source pattern:

- Request-list heading and open/closed status labels.
- Request button label with date and status.
- Transcript heading, sender labels (`You`, `Support`), photo marker, and empty-history notice.
- Older/Newer paging buttons.
- List pagination buttons can reuse existing previous/next keys if wording works; otherwise add dedicated keys.

Inline keyboard labels remain plain text; transcript message text uses HTML escaping.

## Testing

- **Domain/store tests:** transcript message formatting/escaping, list and message pagination order, callback parsing/formatting for `support:list` and `support:view`, translation key parity.
- **Handler tests:**
  - New request stores one resident message only after the group post succeeds; failed group delivery stores nothing.
  - Follow-up stores a resident message after posting; failed post stores nothing.
  - Organizer text and photo replies store an organizer message only after relay succeeds.
  - Help lists the member's requests with status and dates; other members' threads are not listed.
  - Opening a transcript shows both sides in chronological order, includes photo markers/captions, and escapes HTML.
  - Pagination: list and transcript older/newer navigation.
  - Closed transcript is read-only; open transcript offers Reply/Close; unconfigured support hides New request and Reply.
  - Unauthorized/other-member thread access shows unavailable.
  - Legacy thread with no stored messages shows empty-history notice.
- **Retention tests:** `expiredSupportMessages` deletes rows for expired or missing threads while keeping open and in-window closed threads.
- **Privacy/doc checks:** consent policy version matches the privacy document version; i18n tests cover all languages.

## Verification

- `npm test`
- `npm run check:bot` (includes pure tests, `tgcloud push`, `tgcloud migrate --dry-run`)
- Apply the additive migration with `npx tgcloud migrate --safe` when the dry run shows only safe additive changes.
- Run relevant synthetic `npx tgcloud run ...` checks against the isolated test bot for the new support flows.
- Report the privacy page republish as a blocked operator action unless the operator performs it and confirms the hosted URL.
