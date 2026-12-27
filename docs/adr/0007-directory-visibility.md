# Directory exposes aliases; floor and plan are contextual

Status: amended by ADR-0024 (all household aliases are searchable; flat, meaning apartment `address_label`, is shown only to disambiguate duplicate displayed names; pickup times and note appear after a package exists) and ADR-0028 (a package exposes the holding apartment's floor plan to the recipient household, not the recipient apartment's plan to the holder).

The directory lists opted-in delivery aliases. An apartment's floor/label is shown only to disambiguate identical aliases or once a parcel report exists; the floor plan is sent only to the holding household after a report exists and is never browsable. Pickup availability is shown only within an existing report, never in directory lookup. We rejected browsable floor, address, availability and plan because it exposes who lives where and encourages enumeration of apartments and households.
