# Household membership is peer-managed

Status: amended by ADR-0027 (delegated invitations auto-join the inviter's household; only operator invitations create households).

Households have no owner. Any active member can issue a 48-hour, single-use delegated invitation for another occupant of the same household, and every active member can leave. Only the organizer can revoke another member, and the bot notifies the remaining members of joins and leaves. We rejected an owner role because it creates a takeover target and an owner-transfer problem, and rejected organizer-only membership because it makes normal household changes needlessly heavy.
