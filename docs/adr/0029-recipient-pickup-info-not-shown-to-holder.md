# Recipient pickup info is not shown to the holder

The holding household keeps packages in its own flat; the recipient comes to the holder. The holder does not need the recipient's pickup times or note, so the `sent` confirmation screen shows only that the recipient was notified (plus the flat when needed to disambiguate a duplicate name). The holding household's pickup times and optional note remain in the recipient notification, where they help the recipient arrange pickup.

This amends the pickup-information decision of ADR-0024. We rejected showing pickup info in both directions because it exposes recipient availability to the holder without a matching need.
