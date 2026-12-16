import { cache } from 'sdk';
import db, { and, eq, gt, isNull } from 'sdk/db';

import { households, invitations, members } from '../../schema.js';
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

export async function redeemInvitation({
  token,
  telegramUserId,
  privateChatId,
  language,
  now = new Date(),
  cryptoImpl = globalThis.crypto,
}) {
  if (!isValidInvitationToken(token)) return { ok: false };

  const digest = await sha256Hex(token, cryptoImpl);
  const lockKey = `redeem:${digest}`;
  const locked = await cache.add(lockKey, 1, { ttl: 30 });
  if (!locked) return { ok: false };

  let succeeded = false;
  try {
    const invitation = await db.select().from(invitations)
      .where(eq(invitations.tokenDigest, digest)).get();
    if (!invitation) return { ok: false };

    const household = await db.select().from(households)
      .where(eq(households.id, invitation.householdId)).get();
    const decision = classifyRedeemable({ invitation, household, now });
    if (!decision.ok) return { ok: false };

    const existing = await db.select().from(members).where(and(
      eq(members.telegramUserId, telegramUserId),
      eq(members.buildingId, household.buildingId),
      eq(members.status, 'active'),
    )).get();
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

    const activated = await db.update(households).set({ status: 'active' }).where(and(
      eq(households.id, household.id),
      eq(households.status, 'pending'),
    )).returning().run();
    if (activated.length === 0) {
      const current = await db.select().from(households)
        .where(eq(households.id, household.id)).get();
      if (current?.status !== 'active') {
        await db.delete(members).where(eq(members.id, inserted[0].id)).run();
        await releaseInvitation(invitation.id, nowSeconds);
        return { ok: false };
      }
    }

    succeeded = true;
    return { ok: true, householdId: household.id, memberId: inserted[0].id };
  } finally {
    if (!succeeded) await cache.delete(lockKey);
  }
}
