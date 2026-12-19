# Any household member can manage delivery aliases

Status: superseded by ADR-0024 (all household aliases are auto-published; per-alias publication is removed; Telegram-member aliases are non-deletable).

Any active household member can add, edit or remove a delivery alias and toggle its publication independently; changes notify the other members. The member attests consent for aliases naming non-Telegram occupants or organizations. We rejected all-member approval because it deadlocks when a member is unavailable, and organizer-only management because it centralizes data and burdens the organizer. Per-alias visibility lets a household publish a company name while keeping an occupant's name private.
