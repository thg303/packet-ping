import db, { eq } from 'sdk/db';

import { operatorSettings } from '../../schema.js';

const SETTINGS_ID = 1;

export async function getOrganizerContact() {
  const row = await db.select({ organizerContact: operatorSettings.organizerContact })
    .from(operatorSettings)
    .where(eq(operatorSettings.id, SETTINGS_ID))
    .get();
  return typeof row?.organizerContact === 'string' && row.organizerContact.length > 0
    ? row.organizerContact
    : null;
}

export async function getOwnerTelegramUserId() {
  const row = await db.select({ ownerTelegramUserId: operatorSettings.ownerTelegramUserId })
    .from(operatorSettings)
    .where(eq(operatorSettings.id, SETTINGS_ID))
    .get();
  return Number.isSafeInteger(row?.ownerTelegramUserId) && row.ownerTelegramUserId > 0
    ? row.ownerTelegramUserId
    : null;
}

export async function setOwnerTelegramUserId(ownerTelegramUserId, now = new Date()) {
  const updatedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  await db.insert(operatorSettings).values({
    id: SETTINGS_ID,
    organizerContact: '',
    ownerTelegramUserId,
    updatedAt,
  }).onConflictDoUpdate({
    target: operatorSettings.id,
    set: { ownerTelegramUserId, updatedAt },
  }).run();
}

export async function setOrganizerContact(organizerContact, now = new Date()) {
  const updatedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  await db.insert(operatorSettings).values({
    id: SETTINGS_ID,
    organizerContact,
    updatedAt,
  }).onConflictDoUpdate({
    target: operatorSettings.id,
    set: { organizerContact, updatedAt },
  }).run();
}
