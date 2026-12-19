import db, { and, eq } from 'sdk/db';

import { consentRecords } from '../../schema.js';

export async function unlinkTelegramUser(telegramUserId) {
  await db.update(consentRecords).set({ telegramUserId: null }).where(
    eq(consentRecords.telegramUserId, telegramUserId),
  ).run();
}

export async function recordConsent({ telegramUserId, policyVersion, now = new Date() }) {
  const existing = await db.select().from(consentRecords).where(and(
    eq(consentRecords.telegramUserId, telegramUserId),
    eq(consentRecords.policyVersion, policyVersion),
  )).get();
  if (existing) return existing;

  const consentedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const rows = await db.insert(consentRecords).values({
    telegramUserId,
    policyVersion,
    consentedAt,
  }).returning().run();
  return rows[0];
}
