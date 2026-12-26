# Inactive household and apartment data is deleted after 3 years

Status: amended by ADR-0027 (abandoned pending placeholder households are deleted when they have no open invitation).

Status: accepted. Amends ADR-0015 (retention policy) alongside ADR-0024.

When the last member leaves, a household becomes `inactive`; its aliases are removed, delegated invitations revoked, and waiting packages cancelled, but the household row, its pickup preferences, the apartment row, and the plan blob were never scheduled for deletion. Section 6 of the privacy notice promises deletion after the same 3-year window used for unlinked consent records. To deliver that, we record `households.inactive_at` when a household is deactivated, and the scheduled cleanup deletes an inactive household 3 years later; the same run sweeps its members, pickup preferences, and any other dependent rows.

An apartment is not deactivated on its own and has no inactive timestamp, so we derive its window from the last household's `inactive_at`: an apartment is deleted once every one of its households is inactive and the most recent deactivation is past the 3-year window. Deleting the apartment removes its floor plan blob and file-id cache. Empty apartments (provisioned with no household yet) and apartments with a pending household are kept; pre-existing inactive rows with a missing `inactive_at` fail closed and are retained. We rejected adding `inactive_at` to `apartments` because it duplicates state the household already holds and would need a second write on every deactivation.
