import { authorizeMember, authorizePackageAccess } from './auth.js';

export function authorizePackageCreation({
  member,
  buildingId,
  holdingHouseholdId,
  recipientHouseholdId,
} = {}) {
  const memberDecision = authorizeMember({ member, buildingId });
  if (!memberDecision.ok) return memberDecision;
  if (member.householdId !== holdingHouseholdId) {
    return { ok: false, reason: 'forbidden' };
  }
  if (holdingHouseholdId === recipientHouseholdId) {
    return { ok: false, reason: 'self' };
  }
  return { ok: true };
}

export function authorizeHeldPackageManagement({
  member,
  buildingId,
  packageRow,
} = {}) {
  const decision = authorizePackageAccess({ member, packageRow, as: 'holder' });
  if (!decision.ok) return decision;
  if (packageRow.buildingId !== buildingId) return { ok: false, reason: 'forbidden' };
  if (packageRow.status !== 'waiting') return { ok: false, reason: 'not_waiting' };
  return { ok: true };
}

export function classifyPackagePickup({ member, packageRow } = {}) {
  const decision = authorizePackageAccess({ member, packageRow, as: 'recipient' });
  if (!decision.ok) return { kind: decision.reason };
  if (packageRow.status === 'waiting') return { kind: 'picked_up', changed: true };
  if (packageRow.status === 'picked_up') return { kind: 'picked_up', changed: false };
  return { kind: 'forbidden' };
}
