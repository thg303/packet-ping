import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import { resetRuntimeDb, runtimeTable } from './helpers/runtimeSdkDb.js';
import { resetRuntimeSdk, runtimeSdkState } from './helpers/runtimeSdk.js';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'sdk') {
      return { url: new URL('./helpers/runtimeSdk.js', import.meta.url).href, shortCircuit: true };
    }
    if (specifier === 'sdk/db') {
      return { url: new URL('./helpers/runtimeSdkDb.js', import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { default: handleMessage } = await import('../tgcloud/handlers/message.js');
const { default: handleCallbackQuery } = await import('../tgcloud/handlers/callback_query.js');
const {
  parseHelpCommand,
  parseSupportGroupCommand,
  supportTopicName,
  validateSupportMessage,
} = await import('../tgcloud/lib/domain/support.js');

const NOW = new Date('2026-12-30T12:00:00.000Z');
let nextUpdateId = 5000;
const update = () => ({ update: { update_id: (nextUpdateId += 1) } });

const member = {
  id: 1,
  telegramUserId: 501,
  privateChatId: 501,
  householdId: 10,
  buildingId: 1,
  status: 'active',
  language: 'en',
  notificationsPausedAt: null,
};

function tables(overrides = {}) {
  return {
    buildings: [{ id: 1, provisioningKey: 'b', status: 'active' }],
    apartments: [{
      id: 1,
      buildingId: 1,
      provisioningKey: 'a',
      floor: '1',
      addressLabel: 'Flat 1',
      addressLabels: null,
      status: 'active',
    }],
    households: [{ id: 10, buildingId: 1, apartmentId: 1, status: 'active' }],
    members: [member],
    delivery_aliases: [{
      id: 1,
      householdId: 10,
      apartmentId: 1,
      memberId: 1,
      displayLabel: 'Ada',
      normalizedSearchLabel: 'ada',
    }],
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer',
      organizerTelegramUsername: 'Organizer_1',
      organizerTelegramUserId: 900,
      updatedAt: NOW,
    }],
    support_settings: [{ id: 1, groupChatId: -1001, updatedAt: NOW }],
    support_threads: [],
    support_group_messages: [],
    support_messages: [],
    state_entries: [],
    ...overrides,
  };
}

function privateMessage(text, userId = 501, overrides = {}) {
  return {
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'en' },
    text,
    ...overrides,
  };
}

function privatePhoto(userId = 501, caption = 'Broken door') {
  return {
    chat: { id: userId, type: 'private' },
    from: { id: userId, language_code: 'en' },
    photo: [
      { file_id: 'small', file_unique_id: 'u1', width: 90, height: 90, file_size: 10 },
      { file_id: 'large', file_unique_id: 'u2', width: 800, height: 600, file_size: 20 },
    ],
    caption,
  };
}

function groupMessage(text, { userId = 900, chatId = -1001, replyTo = null, threadId = null } = {}) {
  return {
    chat: { id: chatId, type: 'group' },
    from: { id: userId },
    text,
    ...(replyTo ? { reply_to_message: { message_id: replyTo } } : {}),
    ...(threadId ? { message_thread_id: threadId, is_topic_message: true } : {}),
  };
}

function privateCallback(data, userId = 501) {
  return {
    id: `cb-${nextUpdateId += 1}`,
    from: { id: userId, language_code: 'en' },
    data,
    message: { message_id: 50, chat: { id: userId, type: 'private' }, text: 'screen' },
  };
}

function helpCommandChecks() {
  assert.deepEqual(parseHelpCommand(privateMessage('/help')), {
    chatId: 501,
    telegramUserId: 501,
    language: 'en',
  });
  assert.equal(parseHelpCommand({ ...privateMessage('/help'), chat: { id: 501, type: 'group' } }), null);
  assert.deepEqual(parseSupportGroupCommand(groupMessage('/support_group')), {
    chatId: -1001,
    senderId: 900,
  });
  assert.equal(parseSupportGroupCommand(groupMessage('/support_group', { chatId: 501 }) && {
    ...groupMessage('/support_group'),
    chat: { id: 501, type: 'private' },
  }), null);
  assert.deepEqual(validateSupportMessage({ text: '  help  ', hasPhoto: false }), { ok: true, value: 'help' });
  assert.equal(validateSupportMessage({ text: '', hasPhoto: true }).ok, true);
  assert.equal(validateSupportMessage({ text: '', hasPhoto: false }).ok, false);
  assert.equal(validateSupportMessage({ text: 'x'.repeat(601), hasPhoto: false }).ok, false);
  assert.equal(supportTopicName({ name: 'Ada', flat: 'Flat 1' }), 'Support: Ada (Flat 1)');
  assert.equal(supportTopicName({ name: 'x'.repeat(300), flat: 'Flat 1' }).length, 128);
  assert.equal(supportTopicName({ name: 'Ada\nLovelace', flat: 'Flat 1' }), 'Support: Ada Lovelace (Flat 1)');
}

test('parses help and support group commands and validates messages', () => {
  helpCommandChecks();
});

test('only the organizer can bind a two-member support group', async () => {
  resetRuntimeDb(tables({ support_settings: [] }));
  resetRuntimeSdk();

  await handleMessage(groupMessage('/support_group', { userId: 501 }), update());
  assert.deepEqual(runtimeTable('support_settings'), []);

  await handleMessage(groupMessage('/support_group'), update());
  assert.equal(runtimeTable('support_settings')[0].groupChatId, -1001);

  resetRuntimeSdk({ supportGroupMemberCount: 3 });
  resetRuntimeDb(tables({ support_settings: [] }));
  await handleMessage(groupMessage('/support_group'), update());
  assert.deepEqual(runtimeTable('support_settings'), []);
  assert.match(runtimeSdkState().sentMessages.at(-1).text, /must contain only you and the bot/);
});

test('help starts a text ticket that only the organizer sees in the configured group', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  const help = await handleMessage(privateMessage('/help'), update());
  assert.match(help.reply_markup.inline_keyboard.flat().map((b) => b.callback_data).join(','), /support:new/);

  await handleCallbackQuery(privateCallback('support:new'), update());
  const prompt = runtimeSdkState().editedMessages.at(-1);
  assert.match(prompt.text, /Write your question/);
  assert.equal(
    runtimeTable('state_entries').find((row) => row.key === 'awaiting:501').value.state,
    'support_new',
  );

  const reply = await handleMessage(privateMessage('My parcel is missing'), update());
  assert.match(reply.text, /Your request was sent/);
  const [thread] = runtimeTable('support_threads');
  assert.equal(thread.status, 'open');
  assert.equal(thread.memberId, 1);
  const posted = runtimeSdkState().sentMessages.find((msg) => msg.chat_id === -1001);
  assert.match(posted.text, /Support request from <b>Ada<\/b> \(flat Flat 1\):/);
  assert.match(posted.text, /My parcel is missing/);
  assert.equal(posted.reply_markup.inline_keyboard[0][0].callback_data, `support:close:${thread.id}`);
  assert.equal(runtimeTable('support_group_messages')[0].groupMessageId, thread.groupMessageId);
  assert.equal(runtimeSdkState().createdTopics.length, 0);
  assert.equal(posted.message_thread_id, undefined);
  assert.equal(runtimeTable('support_messages').length, 1);
  assert.equal(runtimeTable('support_messages')[0].threadId, thread.id);
  assert.equal(runtimeTable('support_messages')[0].authorRole, 'resident');
  assert.equal(runtimeTable('support_messages')[0].kind, 'text');
  assert.equal(runtimeTable('support_messages')[0].text, 'My parcel is missing');
  assert.equal(runtimeTable('support_messages')[0].photoFileId, null);
});

test('photo tickets relay the Telegram file id and group replies relay back privately', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  await handleCallbackQuery(privateCallback('support:new'), update());
  await handleMessage(privatePhoto(501, 'Photo of the label'), update());
  const posted = runtimeSdkState().photoMessages.find((msg) => msg.chat_id === -1001);
  assert.equal(posted.photo, 'large');
  assert.match(posted.caption, /Photo of the label/);
  assert.equal(posted.chat_id, -1001);
  assert.equal(runtimeTable('support_messages')[0].kind, 'photo');
  assert.equal(runtimeTable('support_messages')[0].photoFileId, 'large');
  assert.equal(runtimeTable('support_messages')[0].text, 'Photo of the label');

  const ticketMessageId = runtimeTable('support_threads')[0].groupMessageId;
  await handleMessage(groupMessage('Non-organizer reply', { userId: 501, replyTo: ticketMessageId }), update());
  assert.equal(runtimeSdkState().sentMessages.filter((msg) => msg.chat_id === 501 && /Support replied/.test(msg.text ?? '')).length, 0);

  await handleMessage(groupMessage('We will check the label', { replyTo: ticketMessageId }), update());
  const relayed = runtimeSdkState().sentMessages.find((msg) => msg.chat_id === 501 && /Support replied/.test(msg.text ?? ''));
  assert.ok(relayed);
  assert.match(relayed.text, /We will check the label/);
  assert.equal(relayed.reply_markup.inline_keyboard[0][0].callback_data, 'support:reply:1');
  const organizerMessages = runtimeTable('support_messages').filter((row) => row.authorRole === 'organizer');
  assert.equal(organizerMessages.length, 1);
  assert.equal(organizerMessages[0].text, 'We will check the label');
});

test('resident reply posts a follow-up and replies to it route to the same thread', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  await handleCallbackQuery(privateCallback('support:new'), update());
  await handleMessage(privateMessage('First question'), update());
  const ticketMessageId = runtimeTable('support_threads')[0].groupMessageId;

  await handleCallbackQuery(privateCallback('support:reply:1'), update());
  const prompt = runtimeSdkState().editedMessages.at(-1);
  assert.match(prompt.text, /Write your reply/);
  await handleMessage(privateMessage('Follow-up question'), update());
  const followup = runtimeSdkState().sentMessages.find((msg) => msg.chat_id === -1001 && /Reply from/.test(msg.text ?? ''));
  assert.ok(followup);
  assert.equal(followup.reply_to_message_id, ticketMessageId);
  assert.equal(runtimeTable('support_group_messages').length, 2);

  const followupMessageId = runtimeTable('support_group_messages')[1].groupMessageId;
  await handleMessage(groupMessage('Answer to follow-up', { replyTo: followupMessageId }), update());
  assert.ok(runtimeSdkState().sentMessages.some((msg) => msg.chat_id === 501 && /Answer to follow-up/.test(msg.text ?? '')));
});

test('closing a ticket stops replies and extra group members block delivery', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  await handleCallbackQuery(privateCallback('support:new'), update());
  await handleMessage(privateMessage('Question'), update());
  const ticketMessageId = runtimeTable('support_threads')[0].groupMessageId;

  await handleCallbackQuery(privateCallback('support:close:1'), update());
  assert.equal(runtimeTable('support_threads')[0].status, 'closed');

  const before = runtimeSdkState().sentMessages.length;
  await handleMessage(groupMessage('Late reply', { replyTo: ticketMessageId }), update());
  assert.equal(runtimeSdkState().sentMessages.length, before);

  resetRuntimeDb(tables());
  resetRuntimeSdk({ supportGroupMemberCount: 3 });
  await handleCallbackQuery(privateCallback('support:new'), update());
  const reply = await handleMessage(privateMessage('Question'), update());
  assert.match(reply.text, /Support is temporarily unavailable/);
  assert.equal(runtimeTable('support_threads').length, 0);
  assert.ok(runtimeSdkState().sentMessages.some((msg) => msg.chat_id === 900 && /Support paused/.test(msg.text ?? '')));
});

test('organizer photo replies relay by file id and organizers can close from the group', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  await handleCallbackQuery(privateCallback('support:new'), update());
  await handleMessage(privateMessage('Question'), update());
  const ticketMessageId = runtimeTable('support_threads')[0].groupMessageId;

  await handleMessage({
    chat: { id: -1001, type: 'group' },
    from: { id: 900 },
    photo: [
      { file_id: 'reply-small', file_unique_id: 'r1', width: 90, height: 90, file_size: 10 },
      { file_id: 'reply-large', file_unique_id: 'r2', width: 800, height: 600, file_size: 20 },
    ],
    caption: 'See attached',
    reply_to_message: { message_id: ticketMessageId },
  }, update());
  const relayedPhoto = runtimeSdkState().photoMessages.find((msg) => msg.chat_id === 501);
  assert.ok(relayedPhoto);
  assert.equal(relayedPhoto.photo, 'reply-large');
  assert.match(relayedPhoto.caption, /See attached/);
  const storedReply = runtimeTable('support_messages').find((row) => row.authorRole === 'organizer');
  assert.equal(storedReply.kind, 'photo');
  assert.equal(storedReply.photoFileId, 'reply-large');
  assert.equal(storedReply.text, 'See attached');

  await handleCallbackQuery({
    id: `cb-${nextUpdateId += 1}`,
    from: { id: 900, language_code: 'en' },
    data: 'support:close:1',
    message: { message_id: ticketMessageId, chat: { id: -1001, type: 'group' } },
  }, update());
  assert.equal(runtimeTable('support_threads')[0].status, 'closed');
  assert.equal(runtimeTable('support_threads')[0].closedReason, 'organizer');
});

test('organizer diagnostics report member count and administrator names privately', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk({
    supportGroupMemberCount: 3,
    supportGroupAdministrators: [
      {
        status: 'creator',
        user: { id: 900, first_name: 'Organizer', username: 'Organizer_1', is_bot: false },
      },
      {
        status: 'administrator',
        user: { id: 777, first_name: 'Unexpected', last_name: 'Admin', is_bot: false },
      },
    ],
  });

  await handleMessage({ ...groupMessage('/support_group_info'), chat: { id: -1001, type: 'group', title: 'Support' } }, update());
  const diagnostics = runtimeSdkState().sentMessages.find((msg) => msg.chat_id === 900 && /Support group diagnostics/.test(msg.text ?? ''));
  assert.ok(diagnostics);
  assert.match(diagnostics.text, /Member count: 3/);
  assert.match(diagnostics.text, /Expected: 2 members \(organizer \+ bot\)/);
  assert.match(diagnostics.text, /Unexpected Admin/);
  assert.match(diagnostics.text, /Organizer @Organizer_1 id=900/);
  assert.match(diagnostics.text, /cannot list regular non-admin members/);
  assert.match(diagnostics.text, /Is forum: no/);
  assert.ok(runtimeSdkState().sentMessages.some((msg) => msg.chat_id === -1001 && /sent privately/.test(msg.text ?? '')));

  resetRuntimeSdk();
  await handleMessage(groupMessage('/support_group_info', { userId: 501 }), update());
  assert.equal(runtimeSdkState().sentMessages.length, 0);
});

test('requires exactly two members and an active organizer', async () => {
  resetRuntimeDb(tables({ support_settings: [] }));
  resetRuntimeSdk({ supportGroupMemberCount: 2, supportGroupOrganizerStatus: 'administrator' });

  await handleMessage(groupMessage('/support_group'), update());
  assert.equal(runtimeTable('support_settings')[0].groupChatId, -1001);

  for (const scenario of [
    { supportGroupMemberCount: 1, supportGroupOrganizerStatus: 'administrator' },
    { supportGroupMemberCount: 3, supportGroupOrganizerStatus: 'administrator' },
    { supportGroupMemberCount: 2, supportGroupOrganizerStatus: 'left' },
  ]) {
    resetRuntimeDb(tables({ support_settings: [] }));
    resetRuntimeSdk(scenario);
    await handleMessage(groupMessage('/support_group'), update());
    assert.deepEqual(runtimeTable('support_settings'), [], JSON.stringify(scenario));
  }
});



test('forum support groups create a topic per ticket and relay organizer messages in that topic', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk({ supportGroupIsForum: true });

  await handleCallbackQuery(privateCallback('support:new'), update());
  await handleMessage(privateMessage('Topic question'), update());

  const [thread] = runtimeTable('support_threads');
  const [topic] = runtimeSdkState().createdTopics;
  assert.equal(topic.chat_id, -1001);
  assert.equal(topic.name, 'Support: Ada (Flat 1)');
  assert.equal(thread.groupThreadId, topic.message_thread_id);
  const posted = runtimeSdkState().sentMessages.find((msg) => msg.chat_id === -1001);
  assert.equal(posted.message_thread_id, topic.message_thread_id);

  await handleMessage(groupMessage('Answer in topic', { threadId: thread.groupThreadId }), update());
  const direct = runtimeSdkState().sentMessages.find((msg) => msg.chat_id === 501 && /Answer in topic/.test(msg.text ?? ''));
  assert.ok(direct);

  await handleMessage(groupMessage('Answer to side message', {
    threadId: thread.groupThreadId,
    replyTo: 7777,
  }), update());
  const fallback = runtimeSdkState().sentMessages.find((msg) => msg.chat_id === 501 && /Answer to side message/.test(msg.text ?? ''));
  assert.ok(fallback);

  await handleCallbackQuery(privateCallback('support:reply:1'), update());
  await handleMessage(privateMessage('Follow-up in topic'), update());
  const followup = runtimeSdkState().sentMessages.find((msg) => msg.chat_id === -1001 && /Reply from/.test(msg.text ?? ''));
  assert.equal(followup.message_thread_id, thread.groupThreadId);
  assert.equal(followup.reply_to_message_id, thread.groupMessageId);

  await handleCallbackQuery(privateCallback('support:close:1'), update());
  const before = runtimeSdkState().sentMessages.length;
  await handleMessage(groupMessage('Late topic answer', { threadId: thread.groupThreadId }), update());
  assert.equal(runtimeSdkState().sentMessages.length, before);
});

test('forum tickets fail closed when topic creation fails', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk({ supportGroupIsForum: true, forumTopicError: new Error('forbidden') });

  await handleCallbackQuery(privateCallback('support:new'), update());
  const reply = await handleMessage(privateMessage('Question'), update());

  assert.match(reply.text, /Support is temporarily unavailable/);
  assert.equal(runtimeTable('support_threads')[0].status, 'closed');
  assert.equal(runtimeTable('support_threads')[0].closedReason, 'delivery_failed');
  assert.equal(runtimeSdkState().sentMessages.filter((msg) => msg.chat_id === -1001).length, 0);
  assert.ok(runtimeSdkState().sentMessages.some((msg) => msg.chat_id === 900 && /could not create a forum topic/.test(msg.text ?? '')));
});

test('failed deliveries store no support messages', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk({ supportGroupMemberCount: 3 });

  await handleCallbackQuery(privateCallback('support:new'), update());
  await handleMessage(privateMessage('Should not be stored'), update());

  assert.equal(runtimeTable('support_messages').length, 0);
});

test('a failed forum ticket photo deletes the empty topic and closes the ticket', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk({ supportGroupIsForum: true, photoError: new Error('send failed') });

  await handleCallbackQuery(privateCallback('support:new'), update());
  const reply = await handleMessage(privatePhoto(501, 'Photo of the label'), update());

  assert.match(reply.text, /Support is temporarily unavailable/);
  const [topic] = runtimeSdkState().createdTopics;
  const [deleted] = runtimeSdkState().deletedTopics;
  assert.equal(deleted.chat_id, -1001);
  assert.equal(deleted.message_thread_id, topic.message_thread_id);
  assert.equal(runtimeTable('support_threads')[0].closedReason, 'delivery_failed');
});

test('help lists requests and opens the transcript for the owning member', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  await handleCallbackQuery(privateCallback('support:new'), update());
  await handleMessage(privateMessage('My <parcel> & label'), update());
  const ticketMessageId = runtimeTable('support_threads')[0].groupMessageId;
  await handleMessage(groupMessage('We will check it', { replyTo: ticketMessageId }), update());

  const help = await handleCallbackQuery(privateCallback('support:open'), update());
  assert.match(help.text, /Your support requests:/);
  const buttons = help.reply_markup.inline_keyboard.flat();
  assert.ok(buttons.some((button) => button.callback_data === 'support:view:1_1'));
  assert.ok(buttons.some((button) => button.callback_data === 'support:new'));

  const transcript = await handleCallbackQuery(privateCallback('support:view:1_1'), update());
  assert.match(transcript.text, /<b>Support request<\/b> · open/);
  assert.match(transcript.text, /<b>You<\/b> · /);
  assert.match(transcript.text, /My &lt;parcel&gt; &amp; label/);
  assert.match(transcript.text, /<b>Support<\/b> · /);
  assert.match(transcript.text, /We will check it/);
  const transcriptButtons = transcript.reply_markup.inline_keyboard.flat();
  assert.ok(transcriptButtons.some((button) => button.callback_data === 'support:reply:1'));
  assert.ok(transcriptButtons.some((button) => button.callback_data === 'support:close:1'));
  assert.ok(transcriptButtons.some((button) => button.callback_data === 'support:open'));
});

test('closed transcripts are read-only and other members cannot open them', async () => {
  resetRuntimeDb(tables());
  resetRuntimeSdk();

  await handleCallbackQuery(privateCallback('support:new'), update());
  await handleMessage(privateMessage('Question'), update());
  await handleCallbackQuery(privateCallback('support:close:1'), update());

  const closed = await handleCallbackQuery(privateCallback('support:view:1_1'), update());
  const closedButtons = closed.reply_markup.inline_keyboard.flat();
  assert.ok(!closedButtons.some((button) => button.callback_data?.startsWith('support:reply')));
  assert.ok(!closedButtons.some((button) => button.callback_data?.startsWith('support:close')));
  assert.ok(closedButtons.some((button) => button.callback_data === 'support:open'));

  resetRuntimeDb(tables({
    support_threads: [{
      id: 9,
      memberId: 2,
      householdId: 20,
      buildingId: 1,
      telegramUserId: 502,
      privateChatId: 502,
      language: 'en',
      status: 'closed',
      groupChatId: -1001,
      groupMessageId: 99,
      groupThreadId: null,
      createdAt: NOW,
      updatedAt: NOW,
      closedAt: NOW,
      closedReason: 'resident',
    }],
    support_messages: [],
  }));
  const denied = await handleCallbackQuery(privateCallback('support:view:9_1'), update());
  assert.match(denied.text, /Support is temporarily unavailable/);
});

test('legacy requests show an empty transcript and unconfigured support hides new and reply', async () => {
  resetRuntimeDb(tables({
    support_settings: [],
    support_threads: [{
      id: 1,
      memberId: 1,
      householdId: 10,
      buildingId: 1,
      telegramUserId: 501,
      privateChatId: 501,
      language: 'en',
      status: 'open',
      groupChatId: -1001,
      groupMessageId: 10,
      groupThreadId: null,
      createdAt: NOW,
      updatedAt: NOW,
      closedAt: null,
      closedReason: null,
    }],
    support_messages: [],
  }));
  resetRuntimeSdk();

  const help = await handleCallbackQuery(privateCallback('support:open'), update());
  assert.ok(!help.reply_markup.inline_keyboard.flat().some((button) => button.callback_data === 'support:new'));
  assert.ok(help.reply_markup.inline_keyboard.flat().some((button) => button.callback_data === 'support:view:1_1'));

  const transcript = await handleCallbackQuery(privateCallback('support:view:1_1'), update());
  assert.match(transcript.text, /No messages are saved for this request\./);
  const buttons = transcript.reply_markup.inline_keyboard.flat();
  assert.ok(!buttons.some((button) => button.callback_data?.startsWith('support:reply')));
  assert.ok(buttons.some((button) => button.callback_data === 'support:close:1'));

  const directReply = await handleCallbackQuery(privateCallback('support:reply:1'), update());
  assert.match(directReply.text, /Support is temporarily unavailable/);
});

test('transcript pagination shows older and newer pages', async () => {
  const rows = [1, 2, 3, 4, 5, 6].map((id) => ({
    id,
    threadId: 1,
    authorRole: id % 2 === 0 ? 'organizer' : 'resident',
    kind: 'text',
    text: `Message ${id}`,
    photoFileId: null,
    createdAt: NOW,
  }));
  resetRuntimeDb(tables({
    support_threads: [{
      id: 1,
      memberId: 1,
      householdId: 10,
      buildingId: 1,
      telegramUserId: 501,
      privateChatId: 501,
      language: 'en',
      status: 'open',
      groupChatId: -1001,
      groupMessageId: 10,
      groupThreadId: null,
      createdAt: NOW,
      updatedAt: NOW,
      closedAt: null,
      closedReason: null,
    }],
    support_messages: rows,
  }));
  resetRuntimeSdk();

  const first = await handleCallbackQuery(privateCallback('support:view:1_1'), update());
  assert.match(first.text, /Message 6/);
  assert.doesNotMatch(first.text, /Message 1/);
  const older = first.reply_markup.inline_keyboard.flat()
    .find((button) => button.callback_data === 'support:view:1_2');
  assert.ok(older);

  const second = await handleCallbackQuery(privateCallback('support:view:1_2'), update());
  assert.match(second.text, /Message 1/);
  assert.doesNotMatch(second.text, /Message 2/);
  assert.ok(second.reply_markup.inline_keyboard.flat()
    .some((button) => button.callback_data === 'support:view:1_1'));
});

test('/help lists previous requests for the member', async () => {
  resetRuntimeDb(tables({
    support_threads: [{
      id: 1,
      memberId: 1,
      householdId: 10,
      buildingId: 1,
      telegramUserId: 501,
      privateChatId: 501,
      language: 'en',
      status: 'closed',
      groupChatId: -1001,
      groupMessageId: 10,
      groupThreadId: null,
      createdAt: NOW,
      updatedAt: NOW,
      closedAt: NOW,
      closedReason: 'resident',
    }],
    support_messages: [],
  }));
  resetRuntimeSdk();

  const help = await handleMessage(privateMessage('/help'), update());
  assert.ok(help.reply_markup.inline_keyboard.flat()
    .some((button) => button.callback_data === 'support:view:1_1'));
});
