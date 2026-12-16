const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export function isValidInvitationToken(token) {
  return typeof token === 'string' && TOKEN_PATTERN.test(token);
}

export function classifyRedeemable({ invitation, household, now }) {
  if (!invitation || !household) return { ok: false };
  if (invitation.consumedAt !== null && invitation.consumedAt !== undefined) return { ok: false };
  if (invitation.revokedAt !== null && invitation.revokedAt !== undefined) return { ok: false };
  if (!(invitation.expiresAt instanceof Date) || invitation.expiresAt.getTime() <= now.getTime()) {
    return { ok: false };
  }
  if (invitation.purpose === 'bootstrap') {
    return household.status === 'pending' ? { ok: true } : { ok: false };
  }
  if (invitation.purpose === 'delegated') {
    return household.status === 'active' ? { ok: true } : { ok: false };
  }
  return { ok: false };
}
