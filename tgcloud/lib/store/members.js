import db, { and, asc, eq, ne } from 'sdk/db';

import { members } from '../../schema.js';

export async function findActiveMember(telegramUserId) {
  return db.select().from(members).where(and(
    eq(members.telegramUserId, telegramUserId),
    eq(members.status, 'active'),
  )).orderBy(asc(members.id)).limit(1).get();
}

export async function findOtherActiveMembers(householdId, excludeMemberId) {
  return db.select().from(members).where(and(
    eq(members.householdId, householdId),
    eq(members.status, 'active'),
    ne(members.id, excludeMemberId),
  )).orderBy(asc(members.id)).all();
}

export async function setMemberLanguage(memberId, language) {
  const rows = await db.update(members).set({ language }).where(and(
    eq(members.id, memberId),
    eq(members.status, 'active'),
  )).returning().run();
  return rows.length > 0;
}
