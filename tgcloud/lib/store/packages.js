import db, { and, asc, eq } from 'sdk/db';

import { apartments, deliveryAliases, households, members, packages } from '../../schema.js';
import { canSelectRecipientAlias, isAliasVisible } from '../domain/auth.js';
import { pickUpPackageStatement } from '../domain/concurrency.js';
import {
  authorizePackageCreation,
  classifyPackagePickup,
} from '../domain/packages.js';

export async function resolveRecipientAlias({ buildingId, aliasId }) {
  const alias = await db.select().from(deliveryAliases)
    .where(eq(deliveryAliases.id, aliasId)).get();
  if (!alias) return null;

  const household = await db.select().from(households)
    .where(eq(households.id, alias.householdId)).get();

  let member = null;
  if (alias.memberId !== null) {
    member = await db.select().from(members).where(and(
      eq(members.id, alias.memberId),
      eq(members.householdId, alias.householdId),
    )).get();
  }
  if (!canSelectRecipientAlias({ buildingId, alias, household, member })) return null;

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
  const primaryAlias = aliases.find((alias) => isAliasVisible(alias, unpausedMemberIds));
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

async function activeMemberRow(member) {
  if (!member || !Number.isSafeInteger(member.id)
    || !Number.isSafeInteger(member.telegramUserId)) return null;
  return db.select().from(members).where(and(
    eq(members.id, member.id),
    eq(members.telegramUserId, member.telegramUserId),
    eq(members.status, 'active'),
  )).get();
}

export async function markPackagePickedUp({ packageId, member, now = new Date() }) {
  if (!Number.isSafeInteger(packageId) || packageId < 1) return { kind: 'not_found' };
  const activeMember = await activeMemberRow(member);
  if (!activeMember) return { kind: 'not_member' };

  const statement = pickUpPackageStatement({
    packageId,
    buildingId: activeMember.buildingId,
    householdId: activeMember.householdId,
    now,
  });
  const updated = await db.run(statement.sql, statement.params);
  if (updated.rowsAffected > 0) {
    const packageRow = await db.select().from(packages)
      .where(eq(packages.id, packageId)).get();
    return { kind: 'picked_up', package: packageRow, changed: true };
  }

  const existing = await db.select().from(packages)
    .where(eq(packages.id, packageId)).get();
  return classifyPackagePickup({ member: activeMember, packageRow: existing });
}

export async function createPackage({
  member,
  buildingId,
  holdingHouseholdId,
  recipientHouseholdId,
  recipientAliasId,
  recipientLabel,
  now = new Date(),
}) {
  const activeMember = await activeMemberRow(member);
  const decision = authorizePackageCreation({
    member: activeMember,
    buildingId,
    holdingHouseholdId,
    recipientHouseholdId,
  });
  if (!decision.ok) return null;

  const holdingHousehold = await db.select().from(households)
    .where(eq(households.id, holdingHouseholdId)).get();
  if (!holdingHousehold || holdingHousehold.buildingId !== buildingId
    || holdingHousehold.status !== 'active') return null;

  const household = await db.select().from(households)
    .where(eq(households.id, recipientHouseholdId)).get();
  const alias = await db.select().from(deliveryAliases)
    .where(eq(deliveryAliases.id, recipientAliasId)).get();
  let aliasMember = null;
  if (alias?.memberId !== null && alias?.memberId !== undefined) {
    aliasMember = await db.select().from(members)
      .where(eq(members.id, alias.memberId)).get();
  }
  if (!canSelectRecipientAlias({ buildingId, alias, household, member: aliasMember })) {
    return null;
  }
  if (alias.displayLabel !== recipientLabel) return null;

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
