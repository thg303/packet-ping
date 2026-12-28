# Owner-gated Telegram admin for non-destructive operator tasks

The configured bot owner runs all non-destructive operator tasks from a hidden `/admin` area in the existing resident bot's private chat. Authorization is strictly the stored numeric `owner_telegram_user_id`; the organizer username stays display-only. Admin menus are English-only, use inline callbacks and typed replies, and keep wizard state in `state_entries`. Shared `lib/operator/*` services back both the Telegram admin path and the existing CLI tasks.

This amends ADR-0020. There is still no resident-visible admin surface, no second bot token, and no Mini App. The destructive `operatorWipe` task stays CLI-only. The residual risk is that compromise of the owner's Telegram account grants operator capabilities, and invitation tokens exist in the owner's private chat history.
