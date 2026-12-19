# Retention: 30-day reports, 90-day invitations and logs

Status: amended by ADR-0024 (30 days for picked-up/cancelled packages; waiting packages kept; notification-job retention removed with notification jobs; consent records unlinked on account deletion).

Resolved parcel reports are deleted after 30 days; unresolved reports are kept while open because there is no automatic expiry. Expired, consumed and revoked invitations are deleted after 90 days, and redacted security logs are kept for 90 days; notification jobs are deleted 7 days after resolution. We chose a longer audit window than the minimal 7/30-day policy because incident review and dispute follow-up matter to the organizer, accepting that personal data lives longer. Raw update payloads, tokens, aliases, plan references and parcel contents are never logged.
