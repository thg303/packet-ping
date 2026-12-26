# Household maps to one mailbox

Status: superseded by ADR-0027 (households belong to apartments without mailbox keys).

We treat a household as the delivery and authorization unit associated with exactly one mailbox; an apartment may contain several households, and no household spans multiple mailboxes. We rejected making the apartment the household (it collapses separate mailboxes into one identity) and making a surname group the household (it decouples delivery from authorization and invites duplicate-name ambiguity). Address, floor and floor-plan data live on the apartment so households share them.
