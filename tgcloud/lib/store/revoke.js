import db, { and, asc, desc, eq, isNull } from 'sdk/db';

import {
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

async function findMember(householdId, telegramUserId, status) {
  const conditions = [
    eq(members.householdId, householdId),
    eq(members.telegramUserId, telegramUserId),
  ];
  if (status) conditions.push(eq(members.status, status));
  return db.select().from(members)
    .where(and(...conditions))
    .orderBy(status ? asc(members.id) : desc(members.id))
    .limit(1).get();
}

export async function revokeMember({
  buildingKey,
  mailboxKey,
  telegramUserId,
  now = new Date(),
}) {
  const nowDate = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const building = await db.select().from(buildings)
    .where(eq(buildings.provisioningKey, buildingKey)).get();
  if (!building) throw new OperatorError('BUILDING_NOT_FOUND', 'Building not found');

  const household = await db.select().from(households).where(and(
    eq(households.buildingId, building.id),
    eq(households.mailboxKey, mailboxKey),
  )).get();
  if (!household) throw new OperatorError('HOUSEHOLD_NOT_FOUND', 'Household not found');

  let member = await findMember(household.id, telegramUserId, 'active');
  if (!member) member = await findMember(household.id, telegramUserId);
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

  const deactivation = await deactivateHouseholdIfEmpty({
    householdId: household.id,
    now,
  });
  const memberNotifyMembers = transitioned && !deactivation.householdDeactivated
    ? await findActiveUnpausedMembers(household.id)
    : [];

  return {
    outcome: transitioned ? 'revoked' : 'already_revoked',
    householdDeactivated: deactivation.householdDeactivated,
    memberNotifyMembers,
    cancellationNotifyMembers: deactivation.cancellationNotifyMembers,
  };
}
