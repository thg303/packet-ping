import db, { and, asc, eq, inArray, isNull } from 'sdk/db';

import { apartments, deliveryAliases, households, members } from '../../schema.js';
import { addressLabelSource } from '../domain/address-label.js';
import { canRemoveAlias } from '../domain/aliases.js';
import { isAliasVisible } from '../domain/auth.js';

function aliasScope(aliasId, householdId) {
  return and(
    eq(deliveryAliases.id, aliasId),
    eq(deliveryAliases.householdId, householdId),
  );
}

function isUniqueConstraintError(error) {
  return /UNIQUE constraint failed|SQLITE_CONSTRAINT/i.test(
    `${error?.code ?? ''} ${error?.message ?? ''}`,
  );
}

async function householdApartmentId(householdId) {
  const household = await db.select().from(households)
    .where(eq(households.id, householdId)).get();
  return household?.apartmentId ?? null;
}

async function duplicateAliasInApartment({ apartmentId, normalizedSearchLabel, excludeAliasId = null }) {
  const rows = await db.select().from(deliveryAliases).where(and(
    eq(deliveryAliases.apartmentId, apartmentId),
    eq(deliveryAliases.normalizedSearchLabel, normalizedSearchLabel),
  )).all();
  return rows.find((alias) => alias.id !== excludeAliasId) ?? null;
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
    addressLabels: apartments.addressLabels,
  }).from(apartments)
    .where(inArray(apartments.id, apartmentIds))
    .all();
  const flatByApartment = new Map(
    apartmentRows.map((apartment) => [apartment.id, addressLabelSource(apartment)]),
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
  const apartmentId = await householdApartmentId(householdId);
  if (apartmentId === null) return { kind: 'not_found' };
  const duplicate = await duplicateAliasInApartment({ apartmentId, normalizedSearchLabel });
  if (duplicate) return { kind: 'duplicate' };

  let rows;
  try {
    rows = await db.insert(deliveryAliases).values({
      householdId,
      apartmentId,
      memberId,
      displayLabel,
      normalizedSearchLabel,
    }).onConflictDoNothing().returning().run();
  } catch (error) {
    if (isUniqueConstraintError(error)) return { kind: 'duplicate' };
    throw error;
  }
  if (rows.length === 0) return { kind: 'duplicate' };
  return { kind: 'created', alias: rows[0] };
}

export async function updateAliasLabel({
  householdId,
  aliasId,
  displayLabel,
  normalizedSearchLabel,
}) {
  const existing = await db.select().from(deliveryAliases)
    .where(aliasScope(aliasId, householdId)).get();
  if (!existing) return { kind: 'not_found' };
  const apartmentId = existing.apartmentId ?? await householdApartmentId(householdId);
  if (apartmentId === null) return { kind: 'not_found' };
  const duplicate = await duplicateAliasInApartment({
    apartmentId,
    normalizedSearchLabel,
    excludeAliasId: aliasId,
  });
  if (duplicate) return { kind: 'duplicate' };

  let rows;
  try {
    rows = await db.update(deliveryAliases)
      .set({ displayLabel, normalizedSearchLabel })
      .where(aliasScope(aliasId, householdId))
      .returning().run();
  } catch (error) {
    if (isUniqueConstraintError(error)) return { kind: 'duplicate' };
    throw error;
  }
  if (rows.length === 0) return { kind: 'not_found' };
  return { kind: 'updated', alias: rows[0] };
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
