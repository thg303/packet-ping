export function canRemoveAlias(alias) {
  return Boolean(alias) && (alias.memberId === null || alias.memberId === undefined);
}
