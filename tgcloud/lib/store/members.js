import db, { and, asc, eq, isNull, ne } from 'sdk/db';

import { members } from '../../schema.js';

export async function findActiveMember(telegramUserId) {
  return db.select().from(members).where(and(
    eq(members.telegramUserId, telegramUserId),
    eq(members.status, 'active'),
  )).orderBy(asc(members.id)).limit(1).get();
}

export async function revalidateActiveMember(member) {
  if (!member || !Number.isSafeInteger(member.id)
    || !Number.isSafeInteger(member.telegramUserId)) return null;
  return db.select().from(members).where(and(
    eq(members.id, member.id),
    eq(members.telegramUserId, member.telegramUserId),
    eq(members.status, 'active'),
  )).get();
}

export async function findOtherActiveMembers(householdId, excludeMemberId) {
  return db.select().from(members).where(and(
    eq(members.householdId, householdId),
    eq(members.status, 'active'),
    isNull(members.notificationsPausedAt),
    ne(members.id, excludeMemberId),
  )).orderBy(asc(members.id)).all();
}

export async function findActiveUnpausedMembers(householdId) {
  return db.select().from(members).where(and(
    eq(members.householdId, householdId),
    eq(members.status, 'active'),
    isNull(members.notificationsPausedAt),
  )).orderBy(asc(members.id)).all();
}

export async function findNotifiableMember(member) {
  if (!member || !Number.isSafeInteger(member.id)
    || !Number.isSafeInteger(member.householdId)) return null;
  return db.select().from(members).where(and(
    eq(members.id, member.id),
    eq(members.householdId, member.householdId),
    eq(members.status, 'active'),
    isNull(members.notificationsPausedAt),
  )).get();
}

export async function setMemberLanguage(memberId, language) {
  const rows = await db.update(members).set({ language }).where(and(
    eq(members.id, memberId),
    eq(members.status, 'active'),
  )).returning().run();
  return rows.length > 0;
}

export async function setMemberNotificationsPaused(memberId, paused, now = new Date()) {
  const pausedAt = paused ? new Date(Math.floor(now.getTime() / 1000) * 1000) : null;
  const rows = await db.update(members).set({
    notificationsPausedAt: pausedAt,
  }).where(and(
    eq(members.id, memberId),
    eq(members.status, 'active'),
  )).returning().run();
  return rows[0] ?? null;
}
