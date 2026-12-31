import { cache } from 'sdk';
import db, { and, asc, eq, isNull } from 'sdk/db';

import { apartments, buildings, households, invitations, members } from '../../schema.js';
import {
  canIssueDelegatedInvitation,
  classifyApartmentInvitation,
  delegatedInvitationWindow,
  invitationWindow,
} from '../domain/invitations.js';
import { asOperatorError, OperatorError } from '../domain/operator-error.js';
import { generateInvitationToken } from '../tokens.js';

export const MAX_HOUSEHOLDS_PER_APARTMENT = 20;
export const MAX_HOUSEHOLDS_PER_BUILDING = 500;

function actionError(action) {
  if (action.kind !== 'error') return action;
  throw new OperatorError(action.code, action.code.replaceAll('_', ' ').toLowerCase());
}

async function requestRow(apartmentId, requestId) {
  return db.select().from(invitations).where(and(
    eq(invitations.apartmentId, apartmentId),
    eq(invitations.requestId, requestId),
  )).get();
}

async function historyCount(apartmentId) {
  const rows = await db.select().from(invitations).where(and(
    eq(invitations.apartmentId, apartmentId),
    eq(invitations.purpose, 'bootstrap'),
  )).all();
  return rows.length;
}

async function openBootstrapInvitations(apartmentId, now = new Date()) {
  const rows = await db.select().from(invitations).where(and(
    eq(invitations.apartmentId, apartmentId),
    eq(invitations.purpose, 'bootstrap'),
    isNull(invitations.consumedAt),
    isNull(invitations.revokedAt),
  )).orderBy(asc(invitations.id)).all();
  return rows.filter((row) => {
    const expiresAt = row.expiresAt instanceof Date ? row.expiresAt : new Date(row.expiresAt);
    return Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() > now.getTime();
  });
}

async function contextByApartment(buildingKey, apartmentKey) {
  const building = await db.select().from(buildings)
    .where(eq(buildings.provisioningKey, buildingKey)).get();
  if (!building) return { building: null, apartment: null };

  const apartment = await db.select().from(apartments).where(and(
    eq(apartments.buildingId, building.id),
    eq(apartments.provisioningKey, apartmentKey),
  )).get();
  return { building, apartment: apartment ?? null };
}

async function contextByIds(item) {
  const building = await db.select().from(buildings).where(eq(buildings.id, item.buildingId)).get();
  const apartment = await db.select().from(apartments).where(and(
    eq(apartments.id, item.apartmentId),
    eq(apartments.buildingId, item.buildingId),
  )).get();
  if (!building || !apartment) return { building: null, apartment: null };
  return { building, apartment };
}

async function classifiedContext(context, requestId, replace, now = new Date()) {
  const existingRequest = context.apartment
    ? await requestRow(context.apartment.id, requestId)
    : null;
  const count = context.apartment ? await historyCount(context.apartment.id) : 0;
  const openInvitations = context.apartment
    ? await openBootstrapInvitations(context.apartment.id, now)
    : [];
  const action = classifyApartmentInvitation({
    apartment: context.apartment,
    requestExists: Boolean(existingRequest),
    openInvitationExists: openInvitations.length > 0,
    historyCount: count,
    replace,
  });
  return {
    context,
    existingRequest,
    openInvitations,
    count,
    action: actionError(action),
  };
}

async function assertHouseholdCapacity({ buildingId, apartmentId }) {
  const apartmentHouseholds = await db.select().from(households).where(
    eq(households.apartmentId, apartmentId),
  ).all();
  const apartmentCount = apartmentHouseholds.filter(
    (household) => household.status !== 'inactive',
  ).length;
  if (apartmentCount >= MAX_HOUSEHOLDS_PER_APARTMENT) {
    throw new OperatorError('HOUSEHOLD_LIMIT_REACHED', 'Household limit reached');
  }

  const buildingHouseholds = await db.select().from(households).where(
    eq(households.buildingId, buildingId),
  ).all();
  const buildingCount = buildingHouseholds.filter(
    (household) => household.status !== 'inactive',
  ).length;
  if (buildingCount >= MAX_HOUSEHOLDS_PER_BUILDING) {
    throw new OperatorError('HOUSEHOLD_LIMIT_REACHED', 'Household limit reached');
  }
}

export async function prepareInvitations(input) {
  try {
    let apartmentKeys = input.apartmentKeys;
    if (apartmentKeys === null) {
      const building = await db.select().from(buildings)
        .where(eq(buildings.provisioningKey, input.buildingKey)).get();
      if (!building) throw new OperatorError('BUILDING_NOT_FOUND', 'Building not found');
      const rows = await db.select().from(apartments).where(and(
        eq(apartments.buildingId, building.id),
        eq(apartments.status, 'active'),
      )).orderBy(asc(apartments.id)).all();
      if (rows.length === 0) {
        throw new OperatorError('APARTMENT_NOT_FOUND', 'Building has no active apartments');
      }
      apartmentKeys = rows.map((apartment) => apartment.provisioningKey);
    }

    const prepared = [];
    for (const apartmentKey of apartmentKeys) {
      const context = await contextByApartment(input.buildingKey, apartmentKey);
      const state = await classifiedContext(context, input.requestId, input.replace);
      prepared.push({
        action: state.action.kind,
        buildingKey: input.buildingKey,
        buildingId: context.building?.id,
        apartmentKey,
        apartmentId: context.apartment?.id,
        addressLabel: context.apartment?.addressLabel,
      });
    }
    return prepared;
  } catch (error) {
    throw asOperatorError(error);
  }
}

async function insertCredential(item, options, now) {
  const lockKey = `households:${item.buildingId}`;
  const locked = await cache.add(lockKey, 1, { ttl: 30 });
  if (!locked) {
    throw new OperatorError('INVITATION_RACE', 'Household capacity is busy');
  }
  try {
    await assertHouseholdCapacity({
      buildingId: item.buildingId,
      apartmentId: item.apartmentId,
    });

    const { createdAt, expiresAt } = invitationWindow(now);
    const placeholder = await db.insert(households).values({
      buildingId: item.buildingId,
      apartmentId: item.apartmentId,
      status: 'pending',
    }).returning().run();
    if (placeholder.length === 0) {
      throw new OperatorError('INVITATION_RACE', 'Household reservation failed');
    }
    const householdId = placeholder[0].id;

    const generated = await generateInvitationToken(options.cryptoImpl ?? globalThis.crypto);
    const rows = await db.insert(invitations).values({
      householdId,
      apartmentId: item.apartmentId,
      requestId: options.requestId,
      tokenDigest: generated.digest,
      purpose: 'bootstrap',
      issuerMemberId: null,
      createdAt,
      expiresAt,
    }).onConflictDoNothing().returning().run();

    if (rows.length === 0) {
      await db.delete(households).where(and(
        eq(households.id, householdId),
        eq(households.status, 'pending'),
      )).run();
      const existing = await requestRow(item.apartmentId, options.requestId);
      if (existing) return { kind: 'already_processed' };
      throw new OperatorError('INVITATION_RACE', 'Invitation state changed concurrently');
    }

    const persisted = await db.select().from(invitations)
      .where(eq(invitations.id, rows[0].id)).get();
    if (!persisted || persisted.consumedAt != null || persisted.revokedAt != null) {
      await db.delete(invitations).where(eq(invitations.id, rows[0].id)).run();
      await db.delete(households).where(and(
        eq(households.id, householdId),
        eq(households.status, 'pending'),
      )).run();
      throw new OperatorError('INVITATION_RACE', 'Invitation was replaced before printing');
    }
    return { kind: options.replace ? 'replaced' : 'issued', token: generated.token, invitation: persisted };
  } finally {
    await cache.delete(lockKey);
  }
}

export async function issueDelegatedInvitation({
  member,
  now = new Date(),
  cryptoImpl = globalThis.crypto,
}) {
  if (!member || !Number.isSafeInteger(member.id) || !Number.isSafeInteger(member.householdId)) {
    return { ok: false };
  }

  const activeMember = await db.select().from(members).where(and(
    eq(members.id, member.id),
    eq(members.householdId, member.householdId),
    eq(members.status, 'active'),
  )).get();
  if (!activeMember) return { ok: false };

  const household = await db.select().from(households)
    .where(eq(households.id, activeMember.householdId)).get();
  if (!canIssueDelegatedInvitation({ member: activeMember, household })) return { ok: false };

  const generated = await generateInvitationToken(cryptoImpl);
  const { createdAt, expiresAt } = delegatedInvitationWindow(now);
  const rows = await db.insert(invitations).values({
    householdId: household.id,
    apartmentId: household.apartmentId,
    requestId: `delegated:${generated.digest}`,
    tokenDigest: generated.digest,
    purpose: 'delegated',
    issuerMemberId: activeMember.id,
    createdAt,
    expiresAt,
  }).onConflictDoNothing().returning().run();
  if (rows.length === 0) return { ok: false };

  const current = await db.select().from(households)
    .where(eq(households.id, household.id)).get();
  if (!current || current.status !== 'active') {
    await db.update(invitations).set({ revokedAt: createdAt }).where(and(
      eq(invitations.id, rows[0].id),
      isNull(invitations.consumedAt),
      isNull(invitations.revokedAt),
    )).run();
    return { ok: false };
  }

  return { ok: true, token: generated.token, invitation: rows[0] };
}

export async function processInvitation(item, options) {
  try {
    const now = options.now ? options.now() : new Date();
    const context = await contextByIds(item);
    const state = await classifiedContext(context, options.requestId, options.replace, now);
    const action = state.action.kind;
    if (action === 'already_processed' || action === 'already_issued') return { kind: action };

    if (action === 'replace') {
      for (const current of state.openInvitations) {
        const revoked = await db.update(invitations).set({ revokedAt: now }).where(and(
          eq(invitations.id, current.id),
          isNull(invitations.consumedAt),
          isNull(invitations.revokedAt),
        )).returning().run();
        if (revoked.length === 0) {
          const existing = await requestRow(item.apartmentId, options.requestId);
          if (existing) return { kind: 'already_processed' };
          throw new OperatorError('INVITATION_RACE', 'Invitation revocation changed concurrently');
        }
        await db.delete(invitations).where(eq(invitations.id, current.id)).run();
        await db.delete(households).where(and(
          eq(households.id, current.householdId),
          eq(households.status, 'pending'),
        )).run();
      }
    }

    return await insertCredential(item, options, now);
  } catch (error) {
    throw asOperatorError(error);
  }
}
