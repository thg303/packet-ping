# Notification status is household-level and truthful

Status: superseded by ADR-0024 (no notification-job outbox or retry states; notifications are sent directly after the package is persisted).

After creating a report, the holder sees "Report created" when at least one active recipient member can be reached. If no active member can receive the notification, the holder is told so without member counts or identities, and the report stays open so it appears when a member next uses the bot. Membership is re-checked at report creation: if the recipient household is inactive, no report is created and the offline fallback is shown. We rejected silent success because it leaves the holder waiting on an undelivered notification, and per-member status because it exposes household membership and blocking behaviour.
