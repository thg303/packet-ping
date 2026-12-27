# Package notifications target the selected member or the whole household

When the selected recipient alias belongs to a Telegram account, the package notification goes only to that member's private chat. When the selected alias is a non-Telegram occupant or organization alias, the notification goes to every active, unpaused member of the recipient household.

This amends the notification-recipient decisions of ADR-0024. We rejected always notifying every household member because a package addressed to a specific Telegram person only needs that person's attention, while a non-Telegram alias has no single chat to target.
