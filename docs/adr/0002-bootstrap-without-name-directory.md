# Bootstrap without a pre-consent name directory

Status: amended by ADR-0027 (apartment-scoped invitations create households; mailbox keys removed).

Status: amended by ADR-0024 (onboarding adds consent, name, and flat confirmation after token validation; physical invitations remain).

We provision apartments and one household per mailbox using neutral labels; invitations are generated per mailbox, and the organizer keeps the invitation-code-to-mailbox mapping offline. No neighbor names or aliases enter the system before a resident redeems an invitation and consents. We rejected uploading a resident name list because possession of the list is not consent and a pre-consent shadow directory risks misaddressing and privacy harm; the token stays opaque, with at most a neutral apartment/mailbox label on the envelope.
