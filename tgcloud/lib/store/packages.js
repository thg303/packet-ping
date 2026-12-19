import db, { and, asc, eq } from 'sdk/db';

import { apartments, deliveryAliases, households, members, packages } from '../../schema.js';

export async function resolveRecipientAlias({ buildingId, aliasId }) {
  const alias = await db.select().from(deliveryAliases)
    .where(eq(deliveryAliases.id, aliasId)).get();
  if (!alias) return null;

  const household = await db.select().from(households)
    .where(eq(households.id, alias.householdId)).get();
  if (!household || household.buildingId !== buildingId || household.status !== 'active') {
    return null;
  }

  if (alias.memberId !== null) {
    const member = await db.select().from(members)
      .where(eq(members.id, alias.memberId)).get();
    if (!member || member.status !== 'active' || member.notificationsPausedAt !== null) {
      return null;
    }
  }

  const apartment = await db.select({
    id: apartments.id,
    addressLabel: apartments.addressLabel,
  }).from(apartments)
    .where(eq(apartments.id, household.apartmentId)).get();
  if (!apartment) return null;

  return { alias, household, flat: apartment.addressLabel };
}

export async function getHoldingContext({ buildingId, householdId }) {
  const household = await db.select().from(households)
    .where(eq(households.id, householdId)).get();
  if (!household || household.buildingId !== buildingId || household.status !== 'active') {
    return null;
  }

  const apartment = await db.select({
    id: apartments.id,
    addressLabel: apartments.addressLabel,
  }).from(apartments)
    .where(eq(apartments.id, household.apartmentId)).get();
  if (!apartment) return null;

  const aliases = await db.select().from(deliveryAliases)
    .where(eq(deliveryAliases.householdId, householdId))
    .orderBy(asc(deliveryAliases.id))
    .all();
  const householdMembers = await db.select().from(members).where(and(
    eq(members.householdId, householdId),
    eq(members.status, 'active'),
  )).all();
  const unpausedMemberIds = new Set(
    householdMembers
      .filter((member) => member.notificationsPausedAt === null)
      .map((member) => member.id),
  );
  const primaryAlias = aliases.find(
    (alias) => alias.memberId === null || unpausedMemberIds.has(alias.memberId),
  );
  return {
    household,
    holderName: primaryAlias?.displayLabel ?? apartment.addressLabel,
    holderFlat: apartment.addressLabel,
  };
}

export async function listWaitingPackagesForHousehold(householdId) {
  const rows = await db.select().from(packages).where(and(
    eq(packages.recipientHouseholdId, householdId),
    eq(packages.status, 'waiting'),
  )).orderBy(asc(packages.createdAt), asc(packages.id)).all();
  const result = [];
  for (const row of rows) {
    const holding = await getHoldingContext({
      buildingId: row.buildingId,
      householdId: row.holdingHouseholdId,
    });
    result.push({
      ...row,
      holderName: holding?.holderName ?? '',
      holderFlat: holding?.holderFlat ?? '',
    });
  }
  return result;
}

export async function markPackagePickedUp({ packageId, member, now = new Date() }) {
  const pickedUpAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const updated = await db.update(packages).set({
    status: 'picked_up',
    pickedUpAt,
  }).where(and(
    eq(packages.id, packageId),
    eq(packages.buildingId, member.buildingId),
    eq(packages.recipientHouseholdId, member.householdId),
    eq(packages.status, 'waiting'),
  )).returning().run();
  if (updated.length > 0) return { kind: 'picked_up', package: updated[0], changed: true };

  const existing = await db.select().from(packages)
    .where(eq(packages.id, packageId)).get();
  if (!existing) return { kind: 'not_found' };
  if (existing.buildingId !== member.buildingId
    || existing.recipientHouseholdId !== member.householdId) {
    return { kind: 'forbidden' };
  }
  if (existing.status === 'picked_up') {
    return { kind: 'picked_up', package: existing, changed: false };
  }
  return { kind: 'forbidden' };
}

export async function createPackage({
  buildingId,
  holdingHouseholdId,
  recipientHouseholdId,
  recipientAliasId,
  recipientLabel,
  now = new Date(),
}) {
  const createdAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const rows = await db.insert(packages).values({
    buildingId,
    holdingHouseholdId,
    recipientHouseholdId,
    recipientAliasId,
    recipientLabel,
    status: 'waiting',
    createdAt,
  }).returning().run();
  return rows[0];
}
