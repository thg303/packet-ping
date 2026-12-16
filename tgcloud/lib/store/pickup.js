import db, { eq } from 'sdk/db';

import { pickupPreferences } from '../../schema.js';

export async function getPickupAvailability(householdId) {
  const row = await db.select().from(pickupPreferences)
    .where(eq(pickupPreferences.householdId, householdId)).get();
  return row?.availabilityText ? row.availabilityText : null;
}

export async function setPickupAvailability({ householdId, availabilityText, now = new Date() }) {
  const updatedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  await db.insert(pickupPreferences).values({
    householdId,
    availabilityText,
    updatedAt,
  }).onConflictDoUpdate({
    target: pickupPreferences.householdId,
    set: { availabilityText, updatedAt },
  }).run();
}

export async function clearPickupAvailability(householdId) {
  await db.delete(pickupPreferences).where(eq(pickupPreferences.householdId, householdId)).run();
}
