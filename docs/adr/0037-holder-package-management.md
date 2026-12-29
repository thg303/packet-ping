# Holder package management

A holding household may correct a waiting package before pickup. Any active member of the holding household can open `Held by me` from the packages hub, reassign a `waiting` package to another active recipient alias, or cancel it after a confirmation screen. Completed (`picked_up`) history stays immutable, and `cancelled` packages stay excluded from history.

Reassignment and cancellation use single conditional updates guarded by package ID, building, holding household, and `status='waiting'`, so a concurrent pickup wins cleanly and stale callbacks are harmless. Reassignment rewrites the recipient household, alias, and label snapshot, sends a normal waiting notification to the new recipient, and sends a neutral no-longer-waiting status notice to the original recipients. Cancellation sends the same neutral notice to the original recipients. The old notification message is deleted when its tracked message id is available (ADR-0038); otherwise the neutral notice is sent and stale pickup buttons fail server-side. No schema change is needed: `status='cancelled'` and `cancelled_at` already exist.

This supersedes the parts of ADR-0024 and ADR-0032 that said there is no user-facing cancel or edit action and that `cancelled` is only internal. Retention and history rules remain unchanged.
