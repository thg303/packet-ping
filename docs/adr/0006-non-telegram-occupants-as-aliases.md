# Non-Telegram occupants are represented as delivery aliases

Status: amended by ADR-0024 (each Telegram member's own name is also a non-deletable delivery alias; aliases are always searchable).

Occupants without a Telegram account, including children, are represented as delivery aliases under their household rather than as person records. A household's Telegram members are the only actors: they receive notifications for every alias and consent to which labels are published. We rejected an Occupant entity and members without Telegram because both risk turning the directory into a name registry and blur authorization with identity; aliases also cover organization names for company mailboxes.
