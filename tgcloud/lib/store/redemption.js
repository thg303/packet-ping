import { cache } from 'sdk';
import db, { and, eq, gt, isNull } from 'sdk/db';

import { apartments, deliveryAliases, households, invitations, members } from '../../schema.js';
import { normalizeAliasLabel } from '../domain/normalize.js';
import { classifyRedeemable, isValidInvitationToken } from '../domain/redemption.js';
import { sha256Hex } from '../tokens.js';

async function releaseInvitation(invitationId, nowSeconds) {
  const claimed = await db.select().from(members)
    .where(eq(members.consumedInvitationId, invitationId)).get();
  if (claimed) return;
  await db.update(invitations).set({ consumedAt: null }).where(and(
    eq(invitations.id, invitationId),
    eq(invitations.consumedAt, nowSeconds),
  )).run();
}

async function activeMemberForBuilding(telegramUserId, buildingId) {
  return db.select().from(members).where(and(
    eq(members.telegramUserId, telegramUserId),
    eq(members.buildingId, buildingId),
    eq(members.status, 'active'),
  )).get();
}

export async function validateInvitation({
  token,
  telegramUserId,
  now = new Date(),
  cryptoImpl = globalThis.crypto,
}) {
  if (!isValidInvitationToken(token)) return { ok: false };

  const tokenDigest = await sha256Hex(token, cryptoImpl);
  const invitation = await db.select().from(invitations)
    .where(eq(invitations.tokenDigest, tokenDigest)).get();
  if (!invitation) return { ok: false };

  const household = await db.select().from(households)
    .where(eq(households.id, invitation.householdId)).get();
  const decision = classifyRedeemable({ invitation, household, now });
  if (!decision.ok) return { ok: false };

  const existing = await activeMemberForBuilding(telegramUserId, household.buildingId);
  if (existing) return { ok: false };

  const apartment = await db.select().from(apartments)
    .where(eq(apartments.id, household.apartmentId)).get();
  if (!apartment || apartment.buildingId !== household.buildingId) return { ok: false };

  return {
    ok: true,
    tokenDigest,
    householdId: household.id,
    buildingId: household.buildingId,
    apartmentId: apartment.id,
    addressLabel: apartment.addressLabel,
  };
}

export async function redeemPendingInvitation({
  tokenDigest,
  householdId,
  buildingId,
  apartmentId,
  telegramUserId,
  privateChatId,
  language,
  aliasLabel,
  now = new Date(),
}) {
  if (typeof tokenDigest !== 'string' || !tokenDigest) return { ok: false };
  const label = typeof aliasLabel === 'string' ? aliasLabel.trim() : '';
  if (!label) return { ok: false };

  const lockKey = `redeem:${tokenDigest}`;
  const locked = await cache.add(lockKey, 1, { ttl: 30 });
  if (!locked) return { ok: false, retry: true };

  let succeeded = false;
  try {
    const invitation = await db.select().from(invitations)
      .where(eq(invitations.tokenDigest, tokenDigest)).get();
    if (!invitation || invitation.householdId !== householdId) return { ok: false };

    const household = await db.select().from(households)
      .where(eq(households.id, householdId)).get();
    if (!household || household.buildingId !== buildingId || household.apartmentId !== apartmentId) {
      return { ok: false };
    }

    if (invitation.consumedAt) {
      const claimed = await db.select().from(members).where(and(
        eq(members.consumedInvitationId, invitation.id),
        eq(members.telegramUserId, telegramUserId),
        eq(members.status, 'active'),
      )).get();
      if (!claimed) return { ok: false };
      const alias = await db.select().from(deliveryAliases)
        .where(eq(deliveryAliases.memberId, claimed.id)).get();
      succeeded = true;
      return {
        ok: true,
        householdId: household.id,
        memberId: claimed.id,
        aliasId: alias?.id ?? null,
        purpose: invitation.purpose,
        created: false,
      };
    }

    const decision = classifyRedeemable({ invitation, household, now });
    if (!decision.ok) return { ok: false };

    const existing = await activeMemberForBuilding(telegramUserId, buildingId);
    if (existing) return { ok: false };

    const nowSeconds = Math.floor(now.getTime() / 1000);
    const consumed = await db.update(invitations).set({ consumedAt: now }).where(and(
      eq(invitations.id, invitation.id),
      isNull(invitations.consumedAt),
      isNull(invitations.revokedAt),
      gt(invitations.expiresAt, nowSeconds),
    )).returning().run();
    if (consumed.length === 0) return { ok: false };

    let inserted;
    try {
      inserted = await db.insert(members).values({
        telegramUserId,
        privateChatId,
        householdId: household.id,
        buildingId: household.buildingId,
        status: 'active',
        language,
        joinedAt: now,
        consumedInvitationId: invitation.id,
      }).onConflictDoNothing().returning().run();
    } catch (error) {
      await releaseInvitation(invitation.id, nowSeconds);
      throw error;
    }
    if (inserted.length === 0) {
      await releaseInvitation(invitation.id, nowSeconds);
      return { ok: false };
    }

    const memberId = inserted[0].id;
    let alias;
    try {
      const aliasRows = await db.insert(deliveryAliases).values({
        householdId: household.id,
        memberId,
        displayLabel: label,
        normalizedSearchLabel: normalizeAliasLabel(label),
      }).onConflictDoNothing().returning().run();
      if (aliasRows.length === 0) {
        await db.delete(members).where(eq(members.id, memberId)).run();
        await releaseInvitation(invitation.id, nowSeconds);
        return { ok: false };
      }
      alias = aliasRows[0];
    } catch (error) {
      await db.delete(members).where(eq(members.id, memberId)).run();
      await releaseInvitation(invitation.id, nowSeconds);
      throw error;
    }

    const activated = await db.update(households).set({ status: 'active' }).where(and(
      eq(households.id, household.id),
      eq(households.status, 'pending'),
    )).returning().run();
    if (activated.length === 0) {
      const current = await db.select().from(households)
        .where(eq(households.id, household.id)).get();
      if (current?.status !== 'active') {
        await db.delete(deliveryAliases).where(eq(deliveryAliases.id, alias.id)).run();
        await db.delete(members).where(eq(members.id, memberId)).run();
        await releaseInvitation(invitation.id, nowSeconds);
        return { ok: false };
      }
    }

    succeeded = true;
    return {
      ok: true,
      householdId: household.id,
      memberId,
      aliasId: alias.id,
      purpose: invitation.purpose,
      created: true,
    };
  } finally {
    if (!succeeded) await cache.delete(lockKey);
  }
}
