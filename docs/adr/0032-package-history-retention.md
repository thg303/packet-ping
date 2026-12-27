# Package history is kept until the household is deleted

Completed packages form a household-level history: members can see packages their household received and packages their household held for others. To support that, `picked_up` and internally `cancelled` packages are no longer deleted 30 days after their terminal timestamp. They are kept until `orphanPackages` removes them when the holding or recipient household is deleted, which happens after the existing 3-year inactive-household window in ADR-0025. Active households keep history indefinitely.

This amends the package-retention parts of ADR-0015 and ADR-0024. Waiting packages keep their existing retention. The history screens show only `picked_up` packages; `cancelled` remains an internal status. We rejected a separate history snapshot table because the package row already holds the stable recipient label snapshot and household IDs. The privacy notice was updated to describe the new package retention.
