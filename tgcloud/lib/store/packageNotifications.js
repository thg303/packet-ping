import db, { asc, eq } from 'sdk/db';

import { packageNotifications } from '../../schema.js';

function isValidRef(packageId, chatId, messageId) {
  return Number.isSafeInteger(packageId) && packageId > 0
    && Number.isSafeInteger(chatId)
    && Number.isSafeInteger(messageId);
}

export async function addPackageNotification({ packageId, chatId, messageId }) {
  if (!isValidRef(packageId, chatId, messageId)) return false;
  await db.insert(packageNotifications).values({
    packageId,
    chatId,
    messageId,
  }).run();
  return true;
}

export async function listPackageNotifications(packageId) {
  if (!Number.isSafeInteger(packageId) || packageId < 1) return [];
  return db.select().from(packageNotifications).where(
    eq(packageNotifications.packageId, packageId),
  ).orderBy(asc(packageNotifications.id)).all();
}

export async function clearPackageNotifications(packageId) {
  if (!Number.isSafeInteger(packageId) || packageId < 1) return;
  await db.delete(packageNotifications).where(
    eq(packageNotifications.packageId, packageId),
  ).run();
}
