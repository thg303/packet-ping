import db, { and, asc, eq, inArray, isNull } from 'sdk/db';

import { apartments, deliveryAliases, households, members } from '../../schema.js';
import { canRemoveAlias } from '../domain/aliases.js';
import { isAliasVisible } from '../domain/auth.js';

function aliasScope(aliasId, householdId) {
  return and(
    eq(deliveryAliases.id, aliasId),
    eq(deliveryAliases.householdId, householdId),
  );
}

export async function listHouseholdAliases(householdId) {
  return db.select().from(deliveryAliases)
    .where(eq(deliveryAliases.householdId, householdId))
    .orderBy(asc(deliveryAliases.id))
    .all();
}

export async function listActiveBuildingAliases({ buildingId, excludeHouseholdId }) {
  const activeHouseholds = await db.select().from(households).where(and(
    eq(households.buildingId, buildingId),
    eq(households.status, 'active'),
  )).all();
  const visibleHouseholds = activeHouseholds.filter(
    (household) => household.id !== excludeHouseholdId,
  );
  if (visibleHouseholds.length === 0) return [];

  const householdIds = visibleHouseholds.map((household) => household.id);
  const aliases = await db.select().from(deliveryAliases)
    .where(inArray(deliveryAliases.householdId, householdIds))
    .orderBy(asc(deliveryAliases.id))
    .all();
  const householdMembers = await db.select().from(members).where(and(
    inArray(members.householdId, householdIds),
    eq(members.status, 'active'),
  )).all();
  const unpausedMemberIds = new Set(
    householdMembers
      .filter((member) => member.notificationsPausedAt === null)
      .map((member) => member.id),
  );
  const visibleAliases = aliases.filter(
    (alias) => isAliasVisible(alias, unpausedMemberIds),
  );
  if (visibleAliases.length === 0) return [];

  const apartmentIds = [...new Set(visibleHouseholds.map((household) => household.apartmentId))];
  const apartmentRows = await db.select({
    id: apartments.id,
    addressLabel: apartments.addressLabel,
  }).from(apartments)
    .where(inArray(apartments.id, apartmentIds))
    .all();
  const flatByApartment = new Map(
    apartmentRows.map((apartment) => [apartment.id, apartment.addressLabel]),
  );
  const householdById = new Map(
    visibleHouseholds.map((household) => [household.id, household]),
  );
  return visibleAliases.map((alias) => ({
    ...alias,
    flat: flatByApartment.get(householdById.get(alias.householdId)?.apartmentId) ?? null,
  }));
}

export async function getMemberAliasLabel(memberId, householdId) {
  const own = await db.select().from(deliveryAliases).where(and(
    eq(deliveryAliases.householdId, householdId),
    eq(deliveryAliases.memberId, memberId),
  )).get();
  return own?.displayLabel ?? null;
}

export async function createAlias({
  householdId,
  memberId = null,
  displayLabel,
  normalizedSearchLabel,
}) {
  const rows = await db.insert(deliveryAliases).values({
    householdId,
    memberId,
    displayLabel,
    normalizedSearchLabel,
  }).returning().run();
  return rows[0];
}

export async function updateAliasLabel({
  householdId,
  aliasId,
  displayLabel,
  normalizedSearchLabel,
}) {
  const rows = await db.update(deliveryAliases)
    .set({ displayLabel, normalizedSearchLabel })
    .where(aliasScope(aliasId, householdId))
    .returning().run();
  return rows[0] ?? null;
}

export async function deleteAlias({ householdId, aliasId }) {
  const removed = await db.delete(deliveryAliases).where(and(
    aliasScope(aliasId, householdId),
    isNull(deliveryAliases.memberId),
  )).returning().run();
  if (removed.length > 0) return { kind: 'removed', alias: removed[0] };

  const existing = await db.select().from(deliveryAliases)
    .where(aliasScope(aliasId, householdId)).get();
  if (!existing || canRemoveAlias(existing)) return { kind: 'not_found' };
  return { kind: 'member_alias', alias: existing };
}
