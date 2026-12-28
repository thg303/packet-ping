import db, { eq } from 'sdk/db';

import { operatorSettings } from '../../schema.js';
import { isOrganizerTelegramUsername } from '../domain/organizer-username.js';
import { isOrganizerTelegramUserId } from '../domain/organizer.js';

const SETTINGS_ID = 1;

async function getSettingsRow() {
  return db.select().from(operatorSettings)
    .where(eq(operatorSettings.id, SETTINGS_ID))
    .get();
}

async function upsertSettings(values, now = new Date()) {
  const updatedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  await db.insert(operatorSettings).values({
    id: SETTINGS_ID,
    organizerContact: '',
    ...values,
    updatedAt,
  }).onConflictDoUpdate({
    target: operatorSettings.id,
    set: { ...values, updatedAt },
  }).run();
}

export async function getOrganizerContact() {
  const row = await getSettingsRow();
  return typeof row?.organizerContact === 'string' && row.organizerContact.length > 0
    ? row.organizerContact
    : null;
}

export async function getOrganizerTelegramUsername() {
  const row = await getSettingsRow();
  return isOrganizerTelegramUsername(row?.organizerTelegramUsername)
    ? row.organizerTelegramUsername
    : null;
}

export async function getOrganizerTelegramUserId() {
  const row = await getSettingsRow();
  return isOrganizerTelegramUserId(row?.organizerTelegramUserId) ? row.organizerTelegramUserId : null;
}

export async function setOrganizerContact(organizerContact, now = new Date()) {
  await upsertSettings({ organizerContact }, now);
}

export async function setOrganizerSettings(values, now = new Date()) {
  await upsertSettings(values, now);
}
