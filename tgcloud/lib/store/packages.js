import db, { and, asc, desc, eq, isNotNull } from 'sdk/db';

import { apartments, deliveryAliases, households, members, packages } from '../../schema.js';
import { requireMember, requirePackageAccess } from '../auth.js';
import { addressLabelSource } from '../domain/address-label.js';
import { canSelectRecipientAlias, isAliasVisible } from '../domain/auth.js';
import {
  cancelWaitingPackageStatement,
  pickUpPackageStatement,
  reassignWaitingPackageStatement,
} from '../domain/concurrency.js';
import {
  authorizeHeldPackageManagement,
  authorizePackageCreation,
  classifyPackagePickup,
} from '../domain/packages.js';
import { findActiveUnpausedMembers } from './members.js';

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
    addressLabels: apartments.addressLabels,
  }).from(apartments)
    .where(eq(apartments.id, household.apartmentId)).get();
  if (!apartment) return null;

  return { alias, household, member, flat: addressLabelSource(apartment) };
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
    addressLabels: apartments.addressLabels,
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
    holderName: primaryAlias?.displayLabel ?? null,
    holderFlat: addressLabelSource(apartment),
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
    const plan = holding
      ? await db.select({ id: apartments.id }).from(apartments).where(and(
        eq(apartments.id, holding.household.apartmentId),
        isNotNull(apartments.planBlob),
      )).get()
      : null;
    result.push({
      ...row,
      holderName: holding?.holderName ?? null,
      holderFlat: holding?.holderFlat ?? null,
      hasPlan: Boolean(plan),
    });
  }
  return result;
}

async function getHistoryHolder({ buildingId, householdId }) {
  const active = await getHoldingContext({ buildingId, householdId });
  if (active) return { holderName: active.holderName, holderFlat: active.holderFlat };

  const household = await db.select().from(households)
    .where(eq(households.id, householdId)).get();
  if (!household || household.buildingId !== buildingId) {
    return { holderName: null, holderFlat: null };
  }
  const apartment = await db.select({
    id: apartments.id,
    addressLabel: apartments.addressLabel,
    addressLabels: apartments.addressLabels,
  }).from(apartments)
    .where(eq(apartments.id, household.apartmentId)).get();
  if (!apartment) return { holderName: null, holderFlat: null };
  const aliases = await db.select().from(deliveryAliases)
    .where(eq(deliveryAliases.householdId, householdId))
    .orderBy(asc(deliveryAliases.id))
    .all();
  return {
    holderName: aliases[0]?.displayLabel ?? null,
    holderFlat: addressLabelSource(apartment),
  };
}

export async function listPackageHistory({
  buildingId,
  householdId,
  role,
  page = 1,
  pageSize = 10,
}) {
  const householdColumn = role === 'holder'
    ? packages.holdingHouseholdId
    : packages.recipientHouseholdId;
  const rows = await db.select().from(packages).where(and(
    eq(packages.buildingId, buildingId),
    eq(householdColumn, householdId),
    eq(packages.status, 'picked_up'),
    isNotNull(packages.pickedUpAt),
  )).orderBy(desc(packages.pickedUpAt), desc(packages.id))
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize)
    .all();
  const hasMore = rows.length > pageSize;
  const items = [];
  for (const row of rows.slice(0, pageSize)) {
    if (role === 'holder') {
      items.push(row);
      continue;
    }
    const holder = await getHistoryHolder({
      buildingId: row.buildingId,
      householdId: row.holdingHouseholdId,
    });
    items.push({ ...row, ...holder });
  }
  return { items, page, hasMore };
}

export async function markPackagePickedUp({ packageId, telegramUserId, now = new Date() }) {
  const access = await requirePackageAccess(telegramUserId, packageId, { as: 'recipient' });
  if (!access.ok) return { kind: access.reason };

  const statement = pickUpPackageStatement({
    packageId,
    buildingId: access.member.buildingId,
    householdId: access.member.householdId,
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
  const classification = classifyPackagePickup({ member: access.member, packageRow: existing });
  return classification.kind === 'picked_up'
    ? { ...classification, package: existing }
    : classification;
}

export async function createPackage(member, recipientAliasId, { now = new Date() } = {}) {
  const auth = await requireMember(member?.telegramUserId);
  if (!auth.ok) return null;
  const activeMember = auth.member;

  const resolved = await resolveRecipientAlias({
    buildingId: activeMember.buildingId,
    aliasId: recipientAliasId,
  });
  if (!resolved) return null;

  const decision = authorizePackageCreation({
    member: activeMember,
    buildingId: activeMember.buildingId,
    holdingHouseholdId: activeMember.householdId,
    recipientHouseholdId: resolved.household.id,
  });
  if (!decision.ok) return null;

  const holdingHousehold = await db.select().from(households)
    .where(eq(households.id, activeMember.householdId)).get();
  if (!holdingHousehold || holdingHousehold.buildingId !== activeMember.buildingId
    || holdingHousehold.status !== 'active') return null;

  const createdAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const rows = await db.insert(packages).values({
    buildingId: activeMember.buildingId,
    holdingHouseholdId: activeMember.householdId,
    recipientHouseholdId: resolved.household.id,
    recipientAliasId: resolved.alias.id,
    recipientLabel: resolved.alias.displayLabel,
    status: 'waiting',
    createdAt,
  }).returning().run();
  return rows[0];
}

export async function listHeldWaitingPackages({
  buildingId,
  householdId,
  page = 1,
  pageSize = 10,
}) {
  const rows = await db.select().from(packages).where(and(
    eq(packages.buildingId, buildingId),
    eq(packages.holdingHouseholdId, householdId),
    eq(packages.status, 'waiting'),
  )).orderBy(desc(packages.createdAt), desc(packages.id))
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize)
    .all();
  return {
    items: rows.slice(0, pageSize),
    page,
    hasMore: rows.length > pageSize,
  };
}

export async function getHeldWaitingPackage({ buildingId, householdId, packageId }) {
  return (await db.select().from(packages).where(and(
    eq(packages.id, packageId),
    eq(packages.buildingId, buildingId),
    eq(packages.holdingHouseholdId, householdId),
    eq(packages.status, 'waiting'),
  )).get()) ?? null;
}

async function loadHeldPackageForManagement({ telegramUserId, packageId }) {
  const auth = await requireMember(telegramUserId);
  if (!auth.ok) return { kind: auth.reason };
  const packageRow = await db.select().from(packages)
    .where(eq(packages.id, packageId)).get();
  if (!packageRow) return { kind: 'not_found' };
  const decision = authorizeHeldPackageManagement({
    member: auth.member,
    buildingId: auth.member.buildingId,
    packageRow,
  });
  if (!decision.ok) {
    return {
      kind: decision.reason,
      package: packageRow,
      member: auth.member,
    };
  }
  return { ok: true, package: packageRow, member: auth.member };
}

function floorSeconds(now) {
  return new Date(Math.floor(now.getTime() / 1000) * 1000);
}

export async function cancelWaitingPackage({ packageId, telegramUserId, now = new Date() }) {
  const loaded = await loadHeldPackageForManagement({ telegramUserId, packageId });
  if (!loaded.ok) {
    return loaded.package ? { kind: loaded.kind, package: loaded.package } : { kind: loaded.kind };
  }
  const statement = cancelWaitingPackageStatement({
    packageId,
    buildingId: loaded.member.buildingId,
    householdId: loaded.member.householdId,
    now,
  });
  const result = await db.run(statement.sql, statement.params);
  if (result.rowsAffected > 0) {
    return {
      kind: 'cancelled',
      package: {
        ...loaded.package,
        status: 'cancelled',
        cancelledAt: floorSeconds(now),
      },
    };
  }
  const existing = await db.select().from(packages)
    .where(eq(packages.id, packageId)).get();
  return { kind: 'not_waiting', package: existing ?? loaded.package };
}

export async function reassignWaitingPackage({
  packageId,
  telegramUserId,
  aliasId,
  now = new Date(),
}) {
  const loaded = await loadHeldPackageForManagement({ telegramUserId, packageId });
  if (!loaded.ok) {
    return loaded.package ? { kind: loaded.kind, package: loaded.package } : { kind: loaded.kind };
  }
  const resolved = await resolveRecipientAlias({
    buildingId: loaded.member.buildingId,
    aliasId,
  });
  if (!resolved) return { kind: 'unavailable' };
  const decision = authorizePackageCreation({
    member: loaded.member,
    buildingId: loaded.member.buildingId,
    holdingHouseholdId: loaded.package.holdingHouseholdId,
    recipientHouseholdId: resolved.household.id,
  });
  if (!decision.ok) return { kind: decision.reason };
  if (loaded.package.recipientAliasId === resolved.alias.id
    && loaded.package.recipientHouseholdId === resolved.household.id) {
    return { kind: 'unchanged', package: loaded.package, resolved };
  }
  const statement = reassignWaitingPackageStatement({
    packageId,
    buildingId: loaded.member.buildingId,
    householdId: loaded.member.householdId,
    recipientHouseholdId: resolved.household.id,
    recipientAliasId: resolved.alias.id,
    recipientLabel: resolved.alias.displayLabel,
  });
  const result = await db.run(statement.sql, statement.params);
  if (result.rowsAffected > 0) {
    return {
      kind: 'reassigned',
      package: {
        ...loaded.package,
        recipientHouseholdId: resolved.household.id,
        recipientAliasId: resolved.alias.id,
        recipientLabel: resolved.alias.displayLabel,
      },
      previous: loaded.package,
      resolved,
    };
  }
  const existing = await db.select().from(packages)
    .where(eq(packages.id, packageId)).get();
  return { kind: 'not_waiting', package: existing ?? loaded.package };
}

export async function findPackageRecipientMembers(packageRow) {
  const alias = await db.select().from(deliveryAliases)
    .where(eq(deliveryAliases.id, packageRow.recipientAliasId)).get();
  if (alias && alias.memberId !== null && alias.memberId !== undefined) {
    const member = await db.select().from(members)
      .where(eq(members.id, alias.memberId)).get();
    return member ? [member] : [];
  }
  return findActiveUnpausedMembers(packageRow.recipientHouseholdId);
}
