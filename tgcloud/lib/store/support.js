import db, { and, eq } from 'sdk/db';

import { supportGroupMessages, supportThreads } from '../../schema.js';

function nowDate(now) {
  return new Date(Math.floor(now.getTime() / 1000) * 1000);
}

export async function createSupportThread({
  member,
  language,
  groupChatId,
  now = new Date(),
}) {
  const timestamp = nowDate(now);
  const rows = await db.insert(supportThreads).values({
    memberId: member.id,
    householdId: member.householdId,
    buildingId: member.buildingId,
    telegramUserId: member.telegramUserId,
    privateChatId: member.privateChatId,
    language,
    status: 'open',
    groupChatId,
    groupMessageId: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    closedAt: null,
    closedReason: null,
  }).returning().run();
  return rows[0] ?? null;
}

export async function getSupportThread(threadId) {
  if (!Number.isSafeInteger(threadId) || threadId < 1) return null;
  return db.select().from(supportThreads)
    .where(eq(supportThreads.id, threadId))
    .get();
}

export async function setSupportThreadGroupMessage({
  threadId,
  groupMessageId,
  groupThreadId = null,
  now = new Date(),
}) {
  const rows = await db.update(supportThreads).set({
    groupMessageId,
    groupThreadId,
    updatedAt: nowDate(now),
  }).where(and(
    eq(supportThreads.id, threadId),
    eq(supportThreads.status, 'open'),
  )).returning().run();
  return rows[0] ?? null;
}

export async function addSupportGroupMessage({
  threadId,
  groupChatId,
  groupMessageId,
  now = new Date(),
}) {
  await db.insert(supportGroupMessages).values({
    threadId,
    groupChatId,
    groupMessageId,
    createdAt: nowDate(now),
  }).onConflictDoNothing().run();
}

export async function findSupportThreadByGroupMessage({
  groupChatId,
  groupMessageId,
}) {
  const mapping = await db.select().from(supportGroupMessages).where(and(
    eq(supportGroupMessages.groupChatId, groupChatId),
    eq(supportGroupMessages.groupMessageId, groupMessageId),
  )).get();
  if (!mapping) return null;
  return getSupportThread(mapping.threadId);
}

export async function findSupportThreadByGroupThread({
  groupChatId,
  groupThreadId,
}) {
  return db.select().from(supportThreads).where(and(
    eq(supportThreads.groupChatId, groupChatId),
    eq(supportThreads.groupThreadId, groupThreadId),
  )).get();
}

export async function touchSupportThread(threadId, now = new Date()) {
  const rows = await db.update(supportThreads).set({
    updatedAt: nowDate(now),
  }).where(and(
    eq(supportThreads.id, threadId),
    eq(supportThreads.status, 'open'),
  )).returning().run();
  return rows[0] ?? null;
}

export async function closeSupportThread(threadId, reason, now = new Date()) {
  const timestamp = nowDate(now);
  const rows = await db.update(supportThreads).set({
    status: 'closed',
    closedAt: timestamp,
    closedReason: reason,
    updatedAt: timestamp,
  }).where(and(
    eq(supportThreads.id, threadId),
    eq(supportThreads.status, 'open'),
  )).returning().run();
  return rows[0] ?? null;
}

export async function closeSupportThreadsForMember(memberId, reason, now = new Date()) {
  const timestamp = nowDate(now);
  const open = await db.select().from(supportThreads).where(and(
    eq(supportThreads.memberId, memberId),
    eq(supportThreads.status, 'open'),
  )).all();
  const closed = [];
  for (const thread of open) {
    const rows = await db.update(supportThreads).set({
      status: 'closed',
      closedAt: timestamp,
      closedReason: reason,
      updatedAt: timestamp,
    }).where(and(
      eq(supportThreads.id, thread.id),
      eq(supportThreads.status, 'open'),
    )).returning().run();
    if (rows[0]) closed.push(rows[0]);
  }
  return closed;
}
