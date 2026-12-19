export function isActiveMember(member) {
  return Boolean(member) && member.status === 'active';
}

export function authorizeMember({ member, buildingId } = {}) {
  if (!isActiveMember(member)) return { ok: false, reason: 'not_member' };
  if (buildingId !== undefined && member.buildingId !== buildingId) {
    return { ok: false, reason: 'forbidden' };
  }
  return { ok: true };
}

export function authorizePackageAccess({ member, packageRow, as = 'recipient' } = {}) {
  if (!isActiveMember(member)) return { ok: false, reason: 'not_member' };
  if (!packageRow) return { ok: false, reason: 'not_found' };
  if (as !== 'holder' && as !== 'recipient') return { ok: false, reason: 'forbidden' };
  if (packageRow.buildingId !== member.buildingId) return { ok: false, reason: 'forbidden' };
  const expectedHouseholdId = as === 'holder'
    ? packageRow.holdingHouseholdId
    : packageRow.recipientHouseholdId;
  if (member.householdId !== expectedHouseholdId) return { ok: false, reason: 'forbidden' };
  return { ok: true };
}

export function canNotifyMember({ member, householdId } = {}) {
  if (!isActiveMember(member)) return false;
  if (householdId !== undefined && member.householdId !== householdId) return false;
  return member.notificationsPausedAt === null || member.notificationsPausedAt === undefined;
}

export function isAliasVisible(alias, activeUnpausedMemberIds) {
  if (!alias) return false;
  if (alias.memberId === null || alias.memberId === undefined) return true;
  return Boolean(activeUnpausedMemberIds) && activeUnpausedMemberIds.has(alias.memberId);
}

export function canSelectRecipientAlias({ buildingId, alias, household, member } = {}) {
  if (!alias || !household) return false;
  if (household.buildingId !== buildingId || household.status !== 'active') return false;
  if (alias.householdId !== household.id) return false;
  if (alias.memberId === null || alias.memberId === undefined) return true;
  return isActiveMember(member)
    && member.householdId === household.id
    && member.buildingId === household.buildingId
    && (member.notificationsPausedAt === null || member.notificationsPausedAt === undefined);
}

export function authorizeAliasAccess({ member, alias } = {}) {
  if (!isActiveMember(member)) return { ok: false, reason: 'not_member' };
  if (!alias) return { ok: false, reason: 'not_found' };
  if (alias.householdId !== member.householdId) return { ok: false, reason: 'forbidden' };
  return { ok: true };
}
