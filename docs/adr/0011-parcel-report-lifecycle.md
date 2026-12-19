# One parcel report per handover, with a count

Status: superseded by ADR-0024.

Each parcel report represents one handover and may carry a count of parcels. Any active recipient member can mark it collected, any active holder member can cancel it, and the recipient can reject it as not theirs. We rejected one report per parcel and partial collection because they add per-parcel state without the tracking numbers the product excludes; separate handovers are reported separately. The holder cannot mark collected on the recipient's behalf.
