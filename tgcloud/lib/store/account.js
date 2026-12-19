import db, { and, eq } from 'sdk/db';

import { deliveryAliases, members } from '../../schema.js';
import { unlinkTelegramUser } from './consents.js';
import { deactivateHouseholdIfEmpty } from './households.js';

export async function deleteMemberAccount({ member, now = new Date() }) {
  await db.delete(deliveryAliases).where(and(
    eq(deliveryAliases.householdId, member.householdId),
    eq(deliveryAliases.memberId, member.id),
  )).run();
  await db.delete(members).where(and(
    eq(members.id, member.id),
    eq(members.householdId, member.householdId),
  )).run();
  await unlinkTelegramUser(member.telegramUserId);

  return deactivateHouseholdIfEmpty({
    householdId: member.householdId,
    now,
  });
}
