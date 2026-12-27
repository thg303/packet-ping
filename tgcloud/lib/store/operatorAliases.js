import db, { and, asc, eq, inArray } from 'sdk/db';

import { apartments, buildings, deliveryAliases, households, members } from '../../schema.js';
import { OperatorError } from '../domain/operator-error.js';
import { createAlias, deleteAlias, updateAliasLabel } from './aliases.js';

function isMemberBacked(alias) {
  return alias.memberId !== null && alias.memberId !== undefined;
}

async function resolveApartment(buildingKey, apartmentKey) {
  const building = await db.select().from(buildings)
    .where(eq(buildings.provisioningKey, buildingKey)).get();
  if (!building) throw new OperatorError('BUILDING_NOT_FOUND', 'Building not found');

  const apartment = await db.select().from(apartments).where(and(
    eq(apartments.buildingId, building.id),
    eq(apartments.provisioningKey, apartmentKey),
  )).get();
  if (!apartment) throw new OperatorError('APARTMENT_NOT_FOUND', 'Apartment not found');

  return { building, apartment };
}

function formatAliasRow({ buildingKey, apartmentKey, alias, household, telegramUserId }) {
  return {
    buildingKey,
    apartmentKey,
    householdId: alias.householdId,
    householdStatus: household?.status ?? null,
    aliasId: alias.id,
    alias: alias.displayLabel,
    normalizedAlias: alias.normalizedSearchLabel,
    memberBacked: isMemberBacked(alias),
    telegramUserId: isMemberBacked(alias) ? telegramUserId : null,
  };
}

async function findByNormalizedLabel({ buildingKey, apartmentKey, normalizedAlias }) {
  const context = await resolveApartment(buildingKey, apartmentKey);
  const matches = await db.select().from(deliveryAliases).where(and(
    eq(deliveryAliases.apartmentId, context.apartment.id),
    eq(deliveryAliases.normalizedSearchLabel, normalizedAlias),
  )).all();
  if (matches.length === 0) throw new OperatorError('ALIAS_NOT_FOUND', 'Alias not found');
  if (matches.length > 1) throw new OperatorError('ALIAS_AMBIGUOUS', 'Alias is ambiguous');
  return { ...context, alias: matches[0] };
}

async function memberTelegramUserId(memberId) {
  if (memberId === null || memberId === undefined) return null;
  const member = await db.select().from(members).where(eq(members.id, memberId)).get();
  return member?.telegramUserId ?? null;
}

export async function listOperatorAliases() {
  const aliases = await db.select().from(deliveryAliases)
    .orderBy(asc(deliveryAliases.id))
    .all();
  if (aliases.length === 0) return [];

  const householdRows = await db.select().from(households).all();
  const apartmentRows = await db.select().from(apartments).all();
  const buildingRows = await db.select().from(buildings).all();
  const householdById = new Map(householdRows.map((household) => [household.id, household]));
  const apartmentById = new Map(apartmentRows.map((apartment) => [apartment.id, apartment]));
  const buildingById = new Map(buildingRows.map((building) => [building.id, building]));

  const memberIds = [...new Set(
    aliases.filter(isMemberBacked).map((alias) => alias.memberId),
  )];
  const memberRows = memberIds.length === 0
    ? []
    : await db.select().from(members).where(inArray(members.id, memberIds)).all();
  const memberById = new Map(memberRows.map((member) => [member.id, member]));

  return aliases.map((alias) => {
    const household = householdById.get(alias.householdId);
    const apartment = apartmentById.get(alias.apartmentId ?? household?.apartmentId);
    const building = buildingById.get(household?.buildingId ?? apartment?.buildingId);
    return formatAliasRow({
      buildingKey: building?.provisioningKey ?? null,
      apartmentKey: apartment?.provisioningKey ?? null,
      alias,
      household,
      telegramUserId: isMemberBacked(alias)
        ? memberById.get(alias.memberId)?.telegramUserId ?? null
        : null,
    });
  });
}

export async function createOperatorAlias({
  buildingKey,
  apartmentKey,
  householdId,
  displayLabel,
  normalizedSearchLabel,
}) {
  const { building, apartment } = await resolveApartment(buildingKey, apartmentKey);
  const household = await db.select().from(households)
    .where(eq(households.id, householdId)).get();
  if (!household
    || household.buildingId !== building.id
    || household.apartmentId !== apartment.id) {
    throw new OperatorError('HOUSEHOLD_NOT_FOUND', 'Household not found');
  }
  if (household.status !== 'active') {
    throw new OperatorError('HOUSEHOLD_NOT_ACTIVE', 'Household is not active');
  }

  const created = await createAlias({
    householdId: household.id,
    displayLabel,
    normalizedSearchLabel,
  });
  if (created.kind === 'duplicate') {
    throw new OperatorError('ALIAS_DUPLICATE', 'Alias already exists in this apartment');
  }
  if (created.kind !== 'created') {
    throw new OperatorError('HOUSEHOLD_NOT_FOUND', 'Household not found');
  }
  return {
    alias: formatAliasRow({
      buildingKey,
      apartmentKey,
      alias: created.alias,
      household,
      telegramUserId: null,
    }),
    householdId: household.id,
  };
}

export async function updateOperatorAlias({
  buildingKey,
  apartmentKey,
  normalizedAlias,
  displayLabel,
  normalizedSearchLabel,
}) {
  const target = await findByNormalizedLabel({ buildingKey, apartmentKey, normalizedAlias });
  const updated = await updateAliasLabel({
    householdId: target.alias.householdId,
    aliasId: target.alias.id,
    displayLabel,
    normalizedSearchLabel,
  });
  if (updated.kind === 'duplicate') {
    throw new OperatorError('ALIAS_DUPLICATE', 'Alias already exists in this apartment');
  }
  if (updated.kind !== 'updated') {
    throw new OperatorError('ALIAS_NOT_FOUND', 'Alias not found');
  }
  const household = await db.select().from(households)
    .where(eq(households.id, target.alias.householdId)).get();
  return {
    alias: formatAliasRow({
      buildingKey,
      apartmentKey,
      alias: updated.alias,
      household,
      telegramUserId: await memberTelegramUserId(updated.alias.memberId),
    }),
    householdId: target.alias.householdId,
  };
}

export async function deleteOperatorAlias({ buildingKey, apartmentKey, normalizedAlias }) {
  const target = await findByNormalizedLabel({ buildingKey, apartmentKey, normalizedAlias });
  if (isMemberBacked(target.alias)) {
    return { kind: 'member_alias', householdId: target.alias.householdId };
  }
  const removed = await deleteAlias({
    householdId: target.alias.householdId,
    aliasId: target.alias.id,
  });
  if (removed.kind === 'removed') {
    return {
      kind: 'removed',
      householdId: target.alias.householdId,
      aliasLabel: removed.alias.displayLabel,
    };
  }
  if (removed.kind === 'member_alias') {
    return { kind: 'member_alias', householdId: target.alias.householdId };
  }
  throw new OperatorError('ALIAS_NOT_FOUND', 'Alias not found');
}
