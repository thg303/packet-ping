const MAX_ALIAS_LENGTH = 50;

export function validateMemberAlias(raw) {
  if (typeof raw !== 'string') return { ok: false, errorKey: 'name_error_empty' };
  const value = raw.trim();
  if (!value) return { ok: false, errorKey: 'name_error_empty' };
  if (value.length > MAX_ALIAS_LENGTH) return { ok: false, errorKey: 'name_error_too_long' };
  return { ok: true, value };
}
