import db, { eq } from 'sdk/db';

import { supportSettings } from '../../schema.js';
import { isSupportGroupChatId } from '../domain/support.js';

const SETTINGS_ID = 1;

async function getSettingsRow() {
  return db.select().from(supportSettings)
    .where(eq(supportSettings.id, SETTINGS_ID))
    .get();
}

export async function getSupportGroupChatId() {
  const row = await getSettingsRow();
  return isSupportGroupChatId(row?.groupChatId) ? row.groupChatId : null;
}

export async function setSupportGroupChatId(groupChatId, now = new Date()) {
  const updatedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  await db.insert(supportSettings).values({
    id: SETTINGS_ID,
    groupChatId,
    updatedAt,
  }).onConflictDoUpdate({
    target: supportSettings.id,
    set: { groupChatId, updatedAt },
  }).run();
}
