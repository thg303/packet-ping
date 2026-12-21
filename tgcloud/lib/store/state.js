import db, { eq } from 'sdk/db';

import { stateEntries } from '../../schema.js';

function expiresAtFrom(now, ttlSeconds) {
  return new Date(Math.floor(now.getTime() / 1000) * 1000 + ttlSeconds * 1000);
}

function isExpired(row, now) {
  const expiresAt = row.expiresAt instanceof Date ? row.expiresAt : new Date(row.expiresAt);
  return !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime();
}

export async function getState(key, now = new Date()) {
  const row = await db.select().from(stateEntries)
    .where(eq(stateEntries.key, key)).get();
  if (!row || isExpired(row, now)) return null;
  return row.value;
}

export async function setState(key, value, ttlSeconds, now = new Date()) {
  const expiresAt = expiresAtFrom(now, ttlSeconds);
  await db.insert(stateEntries).values({
    key,
    value,
    expiresAt,
  }).onConflictDoUpdate({
    target: stateEntries.key,
    set: { value, expiresAt },
  }).run();
}

export async function deleteState(key) {
  await db.delete(stateEntries).where(eq(stateEntries.key, key)).run();
}

export async function claimState(key, value, ttlSeconds, now = new Date()) {
  const existing = await db.select().from(stateEntries)
    .where(eq(stateEntries.key, key)).get();
  if (existing) {
    if (!isExpired(existing, now)) return false;
    await db.delete(stateEntries).where(eq(stateEntries.key, key)).run();
  }
  const rows = await db.insert(stateEntries).values({
    key,
    value,
    expiresAt: expiresAtFrom(now, ttlSeconds),
  }).onConflictDoNothing().returning().run();
  return rows.length > 0;
}
