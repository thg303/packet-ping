import db, { and, eq, isNull } from 'sdk/db';

import {
  apartments,
  buildings,
  deliveryAliases,
  households,
  invitations,
  members,
} from '../../schema.js';
import { OperatorError } from '../domain/operator-error.js';
import { classifyRevocation } from '../domain/revoke.js';
import { deactivateHouseholdIfEmpty } from './households.js';
import { findActiveUnpausedMembers } from './members.js';
import { closeSupportThreadsForMember } from './support.js';

async function findMemberById(householdId, memberId) {
  return db.select().from(members).where(and(
    eq(members.id, memberId),
    eq(members.householdId, householdId),
  )).get();
}

function resolveAliasMatch(matches, aliasMembers, telegramUserId) {
  if (telegramUserId !== null) {
    const matched = matches
      .map((alias) => ({ alias, member: aliasMembers.get(alias.id) }))
      .find(({ member }) => member?.telegramUserId === telegramUserId);
    if (!matched) {
      throw new OperatorError('MEMBER_NOT_FOUND', 'Member not found');
    }
    return matched;
  }
  if (matches.length > 1) {
    throw new OperatorError('ALIAS_AMBIGUOUS', 'Alias is ambiguous');
  }
  const [alias] = matches;
  return { alias, member: aliasMembers.get(alias.id) ?? null };
}

async function removeNonMemberAlias({ alias, household }) {
  const removed = await db.delete(deliveryAliases).where(and(
    eq(deliveryAliases.id, alias.id),
    eq(deliveryAliases.householdId, household.id),
    isNull(deliveryAliases.memberId),
  )).returning().run();
  if (removed.length === 0) {
    throw new OperatorError('ALIAS_NOT_FOUND', 'Alias not found');
  }
  const aliasNotifyMembers = await findActiveUnpausedMembers(household.id);
  return {
    outcome: 'alias_removed',
    aliasLabel: removed[0].displayLabel,
    householdDeactivated: false,
    memberNotifyMembers: [],
    aliasNotifyMembers,
    cancellationNotifyMembers: [],
    cancelledPackageIds: [],
  };
}

async function revokeAliasMember({ alias, member, household, now }) {
  const nowDate = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const decision = classifyRevocation(member);
  if (decision.kind === 'not_found') {
    throw new OperatorError('MEMBER_NOT_FOUND', 'Member not found');
  }

  let transitioned = false;
  if (decision.kind === 'revoke') {
    const updated = await db.update(members).set({
      status: 'revoked',
      revokedAt: nowDate,
    }).where(and(
      eq(members.id, member.id),
      eq(members.householdId, household.id),
      eq(members.status, 'active'),
    )).returning().run();
    if (updated.length === 0) {
      const current = await db.select().from(members)
        .where(eq(members.id, member.id)).get();
      if (current?.status !== 'revoked') {
        throw new OperatorError('MEMBER_REVOKE_RACE', 'Member state changed concurrently');
      }
    } else {
      transitioned = true;
    }
  }

  await db.delete(deliveryAliases).where(and(
    eq(deliveryAliases.householdId, household.id),
    eq(deliveryAliases.memberId, member.id),
  )).run();
  await db.update(invitations).set({ revokedAt: nowDate }).where(and(
    eq(invitations.householdId, household.id),
    eq(invitations.purpose, 'delegated'),
    eq(invitations.issuerMemberId, member.id),
    isNull(invitations.consumedAt),
    isNull(invitations.revokedAt),
  )).run();
  await closeSupportThreadsForMember(member.id, 'revoked', now);

  const deactivation = await deactivateHouseholdIfEmpty({
    householdId: household.id,
    now,
  });
  const memberNotifyMembers = transitioned && !deactivation.householdDeactivated
    ? await findActiveUnpausedMembers(household.id)
    : [];

  return {
    outcome: transitioned ? 'revoked' : 'already_revoked',
    aliasLabel: alias.displayLabel,
    householdDeactivated: deactivation.householdDeactivated,
    memberNotifyMembers,
    aliasNotifyMembers: [],
    cancellationNotifyMembers: deactivation.cancellationNotifyMembers,
    cancelledPackageIds: deactivation.cancelledPackageIds,
  };
}

export async function revokeMember({
  buildingKey,
  apartmentKey,
  normalizedAlias,
  telegramUserId = null,
  now = new Date(),
}) {
  const building = await db.select().from(buildings)
    .where(eq(buildings.provisioningKey, buildingKey)).get();
  if (!building) throw new OperatorError('BUILDING_NOT_FOUND', 'Building not found');

  const apartment = await db.select().from(apartments).where(and(
    eq(apartments.buildingId, building.id),
    eq(apartments.provisioningKey, apartmentKey),
  )).get();
  if (!apartment) throw new OperatorError('APARTMENT_NOT_FOUND', 'Apartment not found');

  const apartmentHouseholds = await db.select().from(households).where(and(
    eq(households.buildingId, building.id),
    eq(households.apartmentId, apartment.id),
  )).all();
  if (apartmentHouseholds.length === 0) {
    throw new OperatorError('ALIAS_NOT_FOUND', 'Alias not found');
  }
  const householdById = new Map(
    apartmentHouseholds.map((household) => [household.id, household]),
  );

  const matches = await db.select().from(deliveryAliases).where(and(
    eq(deliveryAliases.apartmentId, apartment.id),
    eq(deliveryAliases.normalizedSearchLabel, normalizedAlias),
  )).all();
  if (matches.length === 0) {
    throw new OperatorError('ALIAS_NOT_FOUND', 'Alias not found');
  }

  const aliasMembers = new Map();
  for (const candidate of matches) {
    if (candidate.memberId === null || candidate.memberId === undefined) continue;
    const member = await findMemberById(candidate.householdId, candidate.memberId);
    if (member) aliasMembers.set(candidate.id, member);
  }
  const { alias: matchedAlias, member } = resolveAliasMatch(
    matches,
    aliasMembers,
    telegramUserId,
  );
  const household = householdById.get(matchedAlias.householdId);
  if (!household) throw new OperatorError('ALIAS_NOT_FOUND', 'Alias not found');

  if (!member) {
    return removeNonMemberAlias({ alias: matchedAlias, household });
  }
  return revokeAliasMember({ alias: matchedAlias, member, household, now });
}
