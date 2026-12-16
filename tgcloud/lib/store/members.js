import db, { and, asc, eq } from 'sdk/db';

import { members } from '../../schema.js';

export async function findActiveMember(telegramUserId) {
  return db.select().from(members).where(and(
    eq(members.telegramUserId, telegramUserId),
    eq(members.status, 'active'),
  )).orderBy(asc(members.id)).limit(1).get();
}

export async function setMemberLanguage(memberId, language) {
  const rows = await db.update(members).set({ language }).where(and(
    eq(members.id, memberId),
    eq(members.status, 'active'),
  )).returning().run();
  return rows.length > 0;
}
