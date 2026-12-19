# Household deactivates when its last member leaves

Status: amended by ADR-0024 (pause and delete are member-level; last-member deletion cancels waiting packages with holders notified; no owner role).

Any member can leave immediately. A household stays active while it has at least one member; when the last member leaves, it is deactivated: aliases leave the directory, unused delegated invitations are revoked, and open parcel reports are cancelled with the holders notified. A leaving member is offered removal of aliases they added, and the other members are notified. We rejected keeping zero-member households active because it leaves dead directory entries and reports nobody can receive.
