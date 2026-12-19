import test from 'node:test';
import assert from 'node:assert/strict';

const { deliverNotifications } = await import(
  '../tgcloud/lib/domain/notifications.js'
);
import { canNotifyMember } from '../tgcloud/lib/domain/auth.js';

test('direct-send failure is logged per recipient and the other recipients still receive', async () => {
  const first = { id: 1, householdId: 30, language: 'de', privateChatId: 101, notificationsPausedAt: null, status: 'active' };
  const second = { id: 2, householdId: 30, language: 'en', privateChatId: 102, notificationsPausedAt: null, status: 'active' };
  const packageRecord = { id: 7, status: 'waiting' };
  const outbox = [];
  const outcomes = [];

  await assert.doesNotReject(() => deliverNotifications({
    recipients: [first, second],
    send: async (recipient) => {
      if (recipient.id === first.id) throw Object.assign(new Error('blocked'), { name: 'BotApiError' });
      outbox.push(recipient.id);
    },
    onOutcome: (recipient, result) => outcomes.push({
      recipientId: recipient.id,
      outcome: result.outcome,
      errorName: result.error?.name,
    }),
  }));

  assert.deepEqual(outcomes, [
    { recipientId: 1, outcome: 'failed', errorName: 'BotApiError' },
    { recipientId: 2, outcome: 'sent', errorName: undefined },
  ]);
  assert.deepEqual(outbox, [2]);
  assert.equal(packageRecord.status, 'waiting');
});

test('paused, departed, and cross-household members are skipped before sending', async () => {
  const recipients = [
    { id: 1, householdId: 30, status: 'active', notificationsPausedAt: null },
    { id: 2, householdId: 30, status: 'active', notificationsPausedAt: new Date() },
    { id: 3, householdId: 30, status: 'revoked', notificationsPausedAt: null },
    { id: 4, householdId: 31, status: 'active', notificationsPausedAt: null },
  ];
  const sent = [];
  const outcomes = [];

  await deliverNotifications({
    recipients,
    isEligible: async (member) => canNotifyMember({ member, householdId: 30 }),
    send: async (member) => sent.push(member.id),
    onOutcome: (recipient, result) => outcomes.push([recipient.id, result.outcome]),
  });

  assert.deepEqual(sent, [1]);
  assert.deepEqual(outcomes, [
    [1, 'sent'],
    [2, 'skipped'],
    [3, 'skipped'],
    [4, 'skipped'],
  ]);
});

test('an eligibility re-check failure skips the send instead of leaking or throwing', async () => {
  const member = {
    id: 1,
    householdId: 30,
    status: 'active',
    notificationsPausedAt: null,
  };
  const sent = [];
  const outcomes = [];

  await assert.doesNotReject(() => deliverNotifications({
    recipients: [member],
    isEligible: async () => {
      throw new Error('database unavailable');
    },
    send: async () => sent.push(member.id),
    onOutcome: (recipient, result) => outcomes.push(result.outcome),
  }));

  assert.deepEqual(sent, []);
  assert.deepEqual(outcomes, ['failed']);
});
