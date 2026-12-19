import db, { and, eq, isNull } from 'sdk/db';

import { apartments, buildings, households, invitations, members } from '../../schema.js';
import {
  canIssueDelegatedInvitation,
  classifyInvitation,
  delegatedInvitationWindow,
  invitationWindow,
} from '../domain/invitations.js';
import { asOperatorError, OperatorError } from '../domain/operator-error.js';
import { generateInvitationToken } from '../tokens.js';

function actionError(action) {
  if (action.kind !== 'error') return action;
  throw new OperatorError(action.code, action.code.replaceAll('_', ' ').toLowerCase());
}

async function requestRow(householdId, requestId) {
  return db.select().from(invitations).where(and(
    eq(invitations.householdId, householdId),
    eq(invitations.requestId, requestId),
  )).get();
}

async function historyCount(householdId) {
  return db.$count(invitations, and(
    eq(invitations.householdId, householdId),
    eq(invitations.purpose, 'bootstrap'),
  ));
}

async function contextByMailbox(buildingKey, mailboxKey) {
  const building = await db.select().from(buildings)
    .where(eq(buildings.provisioningKey, buildingKey)).get();
  if (!building) return { household: null };

  const household = await db.select().from(households).where(and(
    eq(households.buildingId, building.id),
    eq(households.mailboxKey, mailboxKey),
  )).get();
  if (!household) return { household: null };

  const apartment = await db.select().from(apartments)
    .where(eq(apartments.id, household.apartmentId)).get();
  if (!apartment) return { household: null };

  return {
    building,
    apartment,
    household,
    buildingKey,
    mailboxKey,
  };
}

async function contextByIds(item) {
  const building = await db.select().from(buildings).where(eq(buildings.id, item.buildingId)).get();
  const apartment = await db.select().from(apartments).where(eq(apartments.id, item.apartmentId)).get();
  const household = await db.select().from(households).where(and(
    eq(households.id, item.householdId),
    eq(households.buildingId, item.buildingId),
    eq(households.apartmentId, item.apartmentId),
  )).get();
  if (!building || !apartment || !household) return { household: null };
  return {
    building,
    apartment,
    household,
    buildingKey: building.provisioningKey,
    mailboxKey: household.mailboxKey,
  };
}

async function classifiedContext(context, requestId, replace) {
  const existingRequest = context.household
    ? await requestRow(context.household.id, requestId)
    : null;
  const count = context.household ? await historyCount(context.household.id) : 0;
  const action = classifyInvitation({
    household: context.household,
    requestExists: Boolean(existingRequest),
    historyCount: count,
    replace,
  });
  return { context, existingRequest, count, action: actionError(action) };
}

export async function prepareInvitations(input) {
  try {
    const prepared = [];
    for (const mailboxKey of input.mailboxKeys) {
      const context = await contextByMailbox(input.buildingKey, mailboxKey);
      const state = await classifiedContext(context, input.requestId, input.replace);
      prepared.push({
        action: state.action.kind,
        buildingKey: input.buildingKey,
        buildingId: context.building?.id,
        apartmentKey: context.apartment?.provisioningKey,
        apartmentId: context.apartment?.id,
        addressLabel: context.apartment?.addressLabel,
        mailboxKey,
        householdId: context.household?.id,
      });
    }
    return prepared;
  } catch (error) {
    throw asOperatorError(error);
  }
}

async function insertCredential(item, options, now) {
  const { createdAt, expiresAt } = invitationWindow(now);
  const generated = await generateInvitationToken(options.cryptoImpl ?? globalThis.crypto);
  const rows = await db.insert(invitations).values({
    householdId: item.householdId,
    requestId: options.requestId,
    tokenDigest: generated.digest,
    purpose: 'bootstrap',
    issuerMemberId: null,
    createdAt,
    expiresAt,
  }).onConflictDoNothing().returning().run();

  if (rows.length === 0) {
    const existing = await requestRow(item.householdId, options.requestId);
    if (existing) return { kind: 'already_processed' };
    throw new OperatorError('INVITATION_RACE', 'Invitation state changed concurrently');
  }

  const persisted = await db.select().from(invitations)
    .where(eq(invitations.id, rows[0].id)).get();
  if (!persisted || persisted.consumedAt !== null || persisted.revokedAt !== null) {
    throw new OperatorError('INVITATION_RACE', 'Invitation was replaced before printing');
  }
  return { kind: options.replace ? 'replaced' : 'issued', token: generated.token, invitation: persisted };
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
    const context = await contextByIds(item);
    const state = await classifiedContext(context, options.requestId, options.replace);
    const action = state.action.kind;
    if (action === 'already_processed' || action === 'already_issued') return { kind: action };

    const now = options.now ? options.now() : new Date();
    if (action === 'replace') {
      const current = await db.select().from(invitations).where(and(
        eq(invitations.householdId, item.householdId),
        eq(invitations.purpose, 'bootstrap'),
        isNull(invitations.consumedAt),
        isNull(invitations.revokedAt),
      )).get();

      if (current) {
        const revoked = await db.update(invitations).set({ revokedAt: now }).where(and(
          eq(invitations.id, current.id),
          isNull(invitations.consumedAt),
          isNull(invitations.revokedAt),
        )).returning().run();
        if (revoked.length === 0) {
          const existing = await requestRow(item.householdId, options.requestId);
          if (existing) return { kind: 'already_processed' };
          throw new OperatorError('INVITATION_RACE', 'Invitation revocation changed concurrently');
        }
      } else if (state.count === 0) {
        throw new OperatorError('INVITATION_NOT_FOUND', 'No bootstrap invitation to replace');
      }
    }

    return await insertCredential(item, options, now);
  } catch (error) {
    throw asOperatorError(error);
  }
}
