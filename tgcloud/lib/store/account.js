import db, { and, eq, isNull, or } from 'sdk/db';

import {
  deliveryAliases,
  households,
  invitations,
  members,
  packages,
} from '../../schema.js';
import { unlinkTelegramUser } from './consents.js';
import { findActiveUnpausedMembers } from './members.js';

export async function deleteMemberAccount({ member, now = new Date() }) {
  const nowDate = new Date(Math.floor(now.getTime() / 1000) * 1000);

  await db.delete(deliveryAliases).where(and(
    eq(deliveryAliases.householdId, member.householdId),
    eq(deliveryAliases.memberId, member.id),
  )).run();
  await db.delete(members).where(and(
    eq(members.id, member.id),
    eq(members.householdId, member.householdId),
  )).run();
  await unlinkTelegramUser(member.telegramUserId);

  const remainingMembers = await db.select().from(members).where(and(
    eq(members.householdId, member.householdId),
    eq(members.status, 'active'),
  )).all();
  if (remainingMembers.length > 0) {
    return { householdDeactivated: false, cancellationNotifyMembers: [] };
  }

  await db.run(
    `UPDATE households SET status = 'inactive'
     WHERE id = :householdId AND status = 'active'
     AND NOT EXISTS (
       SELECT 1 FROM members WHERE household_id = :householdId AND status = 'active'
     )`,
    { ':householdId': member.householdId },
  );
  await db.delete(deliveryAliases).where(
    eq(deliveryAliases.householdId, member.householdId),
  ).run();
  await db.update(invitations).set({ revokedAt: nowDate }).where(and(
    eq(invitations.householdId, member.householdId),
    eq(invitations.purpose, 'delegated'),
    isNull(invitations.consumedAt),
    isNull(invitations.revokedAt),
  )).run();

  const waiting = await db.select().from(packages).where(and(
    eq(packages.status, 'waiting'),
    or(
      eq(packages.recipientHouseholdId, member.householdId),
      eq(packages.holdingHouseholdId, member.householdId),
    ),
  )).all();
  const counterpartHouseholdIds = new Set();
  for (const pkg of waiting) {
    const cancelled = await db.update(packages).set({ status: 'cancelled' }).where(and(
      eq(packages.id, pkg.id),
      eq(packages.status, 'waiting'),
    )).returning().run();
    if (cancelled.length === 0) continue;
    if (pkg.recipientHouseholdId === member.householdId
      && pkg.holdingHouseholdId !== member.householdId) {
      counterpartHouseholdIds.add(pkg.holdingHouseholdId);
    } else if (pkg.holdingHouseholdId === member.householdId
      && pkg.recipientHouseholdId !== member.householdId) {
      counterpartHouseholdIds.add(pkg.recipientHouseholdId);
    }
  }

  const cancellationNotifyMembers = [];
  const seen = new Set();
  for (const householdId of counterpartHouseholdIds) {
    const recipients = await findActiveUnpausedMembers(householdId);
    for (const recipient of recipients) {
      if (seen.has(recipient.id)) continue;
      seen.add(recipient.id);
      cancellationNotifyMembers.push(recipient);
    }
  }
  return { householdDeactivated: true, cancellationNotifyMembers };
}
