import db, { eq } from 'sdk/db';

import { pickupPreferences } from '../../schema.js';

function nowSeconds(now) {
  return new Date(Math.floor(now.getTime() / 1000) * 1000);
}

export async function getPickupInfo(householdId) {
  const row = await db.select().from(pickupPreferences)
    .where(eq(pickupPreferences.householdId, householdId)).get();
  return {
    times: row?.timesText || null,
    note: row?.noteText || null,
  };
}

export async function setPickupTimes({ householdId, timesText, now = new Date() }) {
  const updatedAt = nowSeconds(now);
  await db.insert(pickupPreferences).values({
    householdId,
    timesText,
    noteText: null,
    updatedAt,
  }).onConflictDoUpdate({
    target: pickupPreferences.householdId,
    set: { timesText, updatedAt },
  }).run();
}

export async function clearPickupTimes(householdId, now = new Date()) {
  await db.update(pickupPreferences)
    .set({ timesText: null, updatedAt: nowSeconds(now) })
    .where(eq(pickupPreferences.householdId, householdId))
    .run();
}

export async function setPickupNote({ householdId, noteText, now = new Date() }) {
  const updatedAt = nowSeconds(now);
  await db.insert(pickupPreferences).values({
    householdId,
    timesText: null,
    noteText,
    updatedAt,
  }).onConflictDoUpdate({
    target: pickupPreferences.householdId,
    set: { noteText, updatedAt },
  }).run();
}

export async function removePickupNote(householdId, now = new Date()) {
  await db.update(pickupPreferences)
    .set({ noteText: null, updatedAt: nowSeconds(now) })
    .where(eq(pickupPreferences.householdId, householdId))
    .run();
}
