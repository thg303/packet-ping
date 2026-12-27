# Package notification embeds the holding apartment plan as its photo

When the holding apartment has a floor plan, the package notification is sent as one photo message: the plan image with the notification text as the caption and the usual `Picked up` / `Packages for me` buttons. This avoids a separate plan message that pushes the bot's menu upward and leaves the recipient on a working screen. When no plan is stored, the existing text notification is sent. If photo delivery fails, the bot falls back to the text notification with the `View floor plan` button (`pkg:plan:<package_id>`), which remains supported for notifications sent before this change.

After pickup, the notification message (photo or text) is deleted and the callback shows a detailed pickup toast; if deletion fails, the message is edited to the same detailed confirmation with a `Menu` button. `Packages for me` from a photo notification opens a fresh text screen because Telegram cannot convert a photo message into text. Notification captions are bounded well below Telegram's 1024-character limit across all six languages.

This amends ADR-0028. We rejected keeping a separate plan photo anchored to the notification because it still creates a chat message and pushes older screens upward.
