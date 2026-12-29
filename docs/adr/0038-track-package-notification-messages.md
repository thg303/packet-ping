# Track package notification messages for deletion

The bot now stores `(package_id, chat_id, message_id)` for every waiting-package notification it sends, in an additive `package_notifications` table with no foreign keys. This lets cancel, reassign, pickup, and household deactivation delete stale notifications with `deleteMessage` instead of leaving a message whose pickup button fails server-side.

Tracking is best-effort: a tracking or deletion failure is logged redacted and does not block package actions. Holder cancel and reassign delete the original recipient notifications; if there are no tracked references (legacy messages) or deletion fails, they fall back to the existing neutral no-longer-waiting notice. Pickup deletes tracked copies while leaving the callback message to the existing pickup deletion/fallback flow. Cleanup removes references whose package is missing or no longer `waiting`.

This extends ADR-0037; no package lifecycle or history semantics change.
