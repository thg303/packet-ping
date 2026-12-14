# Membership: many accounts per household, one household per account per building

We allow several active Telegram accounts per household, but each account holds at most one active household membership per building. We rejected one account per household because shared mailboxes need more than one person to act, and rejected many-to-many because it forces a household-switching UI and complicates authorization and data isolation. Cross-building memberships can be added later without changing this rule.
