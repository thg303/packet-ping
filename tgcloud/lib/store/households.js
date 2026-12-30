import db, { and, eq, isNull, or } from 'sdk/db';

import {
  apartments,
  deliveryAliases,
  households,
  invitations,
  members,
  packages,
} from '../../schema.js';
import { addressLabelSource } from '../domain/address-label.js';
import { findActiveUnpausedMembers } from './members.js';

export async function getHouseholdFlat(householdId) {
  const household = await db.select().from(households)
    .where(eq(households.id, householdId)).get();
  if (!household) return null;
  const apartment = await db.select().from(apartments)
    .where(eq(apartments.id, household.apartmentId)).get();
  return apartment ? addressLabelSource(apartment) : null;
}

export async function deactivateHouseholdIfEmpty({ householdId, now = new Date() }) {
  const nowDate = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const nowSeconds = Math.floor(now.getTime() / 1000);
  const remainingMembers = await db.select().from(members).where(and(
    eq(members.householdId, householdId),
    eq(members.status, 'active'),
  )).all();
  if (remainingMembers.length > 0) {
    return { householdDeactivated: false, cancellationNotifyMembers: [], cancelledPackageIds: [] };
  }

  const deactivated = await db.run(
    `UPDATE households SET status = 'inactive', inactive_at = :inactiveAt
     WHERE id = :householdId AND status = 'active'
     AND NOT EXISTS (
       SELECT 1 FROM members WHERE household_id = :householdId AND status = 'active'
     )`,
    { ':householdId': householdId, ':inactiveAt': nowSeconds },
  );
  if (!(deactivated?.rowsAffected > 0)) {
    return { householdDeactivated: false, cancellationNotifyMembers: [], cancelledPackageIds: [] };
  }
  await db.delete(deliveryAliases).where(
    eq(deliveryAliases.householdId, householdId),
  ).run();
  await db.update(invitations).set({ revokedAt: nowDate }).where(and(
    eq(invitations.householdId, householdId),
    eq(invitations.purpose, 'delegated'),
    isNull(invitations.consumedAt),
    isNull(invitations.revokedAt),
  )).run();

  const waiting = await db.select().from(packages).where(and(
    eq(packages.status, 'waiting'),
    or(
      eq(packages.recipientHouseholdId, householdId),
      eq(packages.holdingHouseholdId, householdId),
    ),
  )).all();
  const counterpartHouseholdIds = new Set();
  const cancelledPackageIds = [];
  for (const pkg of waiting) {
    const cancelled = await db.update(packages).set({
      status: 'cancelled',
      cancelledAt: nowDate,
    }).where(and(
      eq(packages.id, pkg.id),
      eq(packages.status, 'waiting'),
    )).returning().run();
    if (cancelled.length === 0) continue;
    cancelledPackageIds.push(pkg.id);
    if (pkg.recipientHouseholdId === householdId
      && pkg.holdingHouseholdId !== householdId) {
      counterpartHouseholdIds.add(pkg.holdingHouseholdId);
    } else if (pkg.holdingHouseholdId === householdId
      && pkg.recipientHouseholdId !== householdId) {
      counterpartHouseholdIds.add(pkg.recipientHouseholdId);
    }
  }

  const cancellationNotifyMembers = [];
  const seen = new Set();
  for (const counterpartId of counterpartHouseholdIds) {
    const recipients = await findActiveUnpausedMembers(counterpartId);
    for (const recipient of recipients) {
      if (seen.has(recipient.id)) continue;
      seen.add(recipient.id);
      cancellationNotifyMembers.push(recipient);
    }
  }
  return { householdDeactivated: true, cancellationNotifyMembers, cancelledPackageIds };
}
