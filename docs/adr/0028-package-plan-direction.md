Status: amended by ADR-0030 (the holding apartment's plan is now sent inline as the notification photo rather than behind a `View floor plan` button; the recipient-household direction stands).

# Package floor plan shows the holding apartment to the recipient household

A recipient needs directions to the flat where their package is waiting. In package context, the floor plan belongs to the holding household's apartment and is offered to active members of the recipient household through a `View floor plan` button on the package notification (`pkg:plan:<package_id>`). The plan blob and `file_id` cache stay server-side; only authorized recipient members can trigger the send, and plan references never enter search results or logs.

The holder no longer sees the recipient apartment's plan on the `sent` screen, because holders keep packages in their own flat rather than delivering them. This amends ADR-0007 and the package plan behaviour of ADR-0024. We rejected showing both apartments' plans because the holder has no need for the recipient's layout, and rejected attaching the photo automatically to the notification because it would split the text notification and plan photo into separate messages.

`Packages for me` (`pkg:mine`) also offers the holding apartment's plan per waiting package through the same `pkg:plan:<package_id>` callback when a plan exists, so recipients can reopen the plan after dismissing the notification. Authorization and the holding-apartment direction are unchanged; packages without a plan omit the button. ADR-0033 defines how the plan screen replaces the invoking message and returns to `Packages for me`.
