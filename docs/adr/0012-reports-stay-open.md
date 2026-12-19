# Reports stay open until resolved; no reminders

Status: amended by ADR-0024 (the no-auto-expiry and no-reminders rule applies to waiting packages; package report lifecycle is replaced by the simple package model).

Parcel reports do not auto-expire, and the MVP sends no reminders. A report stays open until the recipient marks it collected or rejects it, or the holder cancels it; the outstanding list is the source of truth and shows the report's age. Retention starts only when a report is resolved, so unresolved reports are kept while open. We rejected auto-expiry because it can hide a parcel still physically held and both sides already have a resolution action; reminders were deferred until pilot evidence shows they are needed.
