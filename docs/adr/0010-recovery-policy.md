# Recovery uses peers with a physical fallback

Status: amended by ADR-0027 (the organizer recovers by issuing an apartment invitation for a new household).

If a household still has an active member, that member can issue a delegated invitation to a replacement Telegram account; if no member remains, the organizer issues a fresh physical invitation. Disputes over an occupied household are resolved by the organizer offline, who may revoke the contested member and notify the household, and the bot never transfers a household by name or by an old token. We rejected physical-only recovery for account loss as needlessly heavy, and deferred yearly re-verification as unconfirmed operational burden.
