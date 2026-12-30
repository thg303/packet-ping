import db, { eq } from 'sdk/db';

import { provisioningDrafts } from '../../schema.js';

function draftFromRow(row) {
  if (!row || typeof row.buildingKey !== 'string' || !Array.isArray(row.apartments)) return null;
  return { buildingKey: row.buildingKey, apartments: row.apartments };
}

export async function getProvisioningDraft(telegramUserId) {
  const row = await db.select().from(provisioningDrafts)
    .where(eq(provisioningDrafts.telegramUserId, telegramUserId)).get();
  return draftFromRow(row);
}

export async function saveProvisioningDraft(telegramUserId, draft, now = new Date()) {
  const updatedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const values = {
    buildingKey: draft.buildingKey,
    apartments: draft.apartments,
    updatedAt,
  };
  await db.insert(provisioningDrafts).values({
    telegramUserId,
    ...values,
  }).onConflictDoUpdate({
    target: provisioningDrafts.telegramUserId,
    set: values,
  }).run();
}

export async function deleteProvisioningDraft(telegramUserId) {
  await db.delete(provisioningDrafts)
    .where(eq(provisioningDrafts.telegramUserId, telegramUserId)).run();
}
