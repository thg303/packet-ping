import { api } from 'sdk';

import { escapeHtml } from './domain/i18n.js';
import { selectPlanPhotoSize } from './domain/plans.js';
import { supportClosedScreen, supportReplyScreen } from './domain/screens.js';
import { supportTopicName, validateSupportMessage } from './domain/support.js';
import { writeLog } from './log.js';
import { findActiveMember } from './store/members.js';
import { getOrganizerTelegramUserId } from './store/operatorSettings.js';
import {
  addSupportGroupMessage,
  addSupportMessage,
  closeSupportThread,
  findSupportThreadByGroupMessage,
  findSupportThreadByGroupThread,
  getSupportThread,
  touchSupportThread,
} from './store/support.js';
import { getSupportGroupChatId, setSupportGroupChatId } from './store/supportSettings.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
}

async function organizerId() {
  try {
    return await getOrganizerTelegramUserId();
  } catch {
    return null;
  }
}

async function supportGroupMemberCount(chatId) {
  try {
    const count = await api.getChatMemberCount({ chat_id: chatId });
    return Number.isSafeInteger(count) ? count : null;
  } catch (error) {
    writeLog('support_group_check', {
      chat_type: 'group',
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}

async function groupMemberStatus(chatId, userId) {
  try {
    const member = await api.getChatMember({ chat_id: chatId, user_id: userId });
    return typeof member?.status === 'string' ? member.status : null;
  } catch (error) {
    writeLog('support_group_check', {
      chat_type: 'group',
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}

function organizerIsActive(status) {
  return status === 'creator'
    || status === 'administrator'
    || status === 'member'
    || status === 'restricted';
}

async function supportGroupState(chatId, organizer) {
  const count = await supportGroupMemberCount(chatId);
  const organizerStatus = await groupMemberStatus(chatId, organizer);
  return {
    count,
    organizerStatus,
    expected: 2,
    safe: count === 2 && organizerIsActive(organizerStatus),
  };
}

function memberCountSuffix(count) {
  return Number.isSafeInteger(count)
    ? ` (currently ${count} counted member(s))`
    : '';
}

async function notifyOrganizerGroupNotAdminOnly(count = null) {
  const organizer = await organizerId();
  if (organizer === null) return;
  try {
    await api.sendMessage({
      chat_id: organizer,
      text: `Support paused: the support group must contain only you and the bot${memberCountSuffix(count)}. Remove other members, or run /support_group_info in the group for details, then /support_group again.`,
    });
    writeLog('support_group_paused', { chat_type: 'private', outcome: 'sent' });
  } catch (error) {
    writeLog('support_group_paused', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
}

async function notifyOrganizerTopicUnavailable() {
  const organizer = await organizerId();
  if (organizer === null) return;
  try {
    await api.sendMessage({
      chat_id: organizer,
      text: 'Support paused: the bot could not create a forum topic in the support group. Make the bot an administrator with the Manage Topics permission, then retry.',
    });
    writeLog('support_topic_paused', { chat_type: 'private', outcome: 'sent' });
  } catch (error) {
    writeLog('support_topic_paused', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
}

async function configuredAdminOnlyGroup() {
  const chatId = await getSupportGroupChatId();
  if (chatId === null) return null;
  const organizer = await organizerId();
  if (organizer === null) return null;
  const state = await supportGroupState(chatId, organizer);
  if (!state.safe) {
    await notifyOrganizerGroupNotAdminOnly(state.count);
    return null;
  }
  return chatId;
}

function ticketKeyboard(threadId) {
  return {
    inline_keyboard: [[{
      text: 'Close request',
      callback_data: `support:close:${threadId}`,
    }]],
  };
}

function requestGroupText({ name, flat, text, prefix = 'Support request from' }) {
  const header = `${prefix} <b>${escapeHtml(name)}</b> (flat ${escapeHtml(flat)}):`;
  return text ? `${header}\n\n${escapeHtml(text)}` : header;
}

function supportPhotoFileId(message) {
  if (!Array.isArray(message?.photo)) return null;
  try {
    return selectPlanPhotoSize(message.photo)?.fileId ?? null;
  } catch {
    return null;
  }
}

async function recordSupportMessage({
  threadId,
  authorRole,
  text,
  fileId,
}) {
  try {
    await addSupportMessage({
      threadId,
      authorRole,
      kind: fileId ? 'photo' : 'text',
      text: text ?? null,
      photoFileId: fileId ?? null,
    });
  } catch (error) {
    writeLog('support_message_store', {
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
}

export async function postSupportRequestToGroup({
  threadId,
  groupChatId,
  name,
  flat,
  text,
  fileId,
}) {
  const group = await configuredAdminOnlyGroup();
  if (group === null || group !== groupChatId) return { ok: false, messageId: null };
  let chat;
  try {
    chat = await api.getChat({ chat_id: group });
  } catch (error) {
    writeLog('support_group_check', {
      chat_type: 'group',
      outcome: 'failed',
      error_name: errorName(error),
    });
    return { ok: false, messageId: null };
  }
  let topicId = null;
  if (chat?.is_forum === true) {
    try {
      const topic = await api.createForumTopic({
        chat_id: group,
        name: supportTopicName({ name, flat }),
      });
      if (!Number.isSafeInteger(topic?.message_thread_id)) {
        writeLog('support_topic_create', { chat_type: 'group', outcome: 'failed' });
        await notifyOrganizerTopicUnavailable();
        return { ok: false, messageId: null };
      }
      topicId = topic.message_thread_id;
    } catch (error) {
      writeLog('support_topic_create', {
        chat_type: 'group',
        outcome: 'failed',
        error_name: errorName(error),
      });
      await notifyOrganizerTopicUnavailable();
      return { ok: false, messageId: null };
    }
  }
  const body = requestGroupText({ name, flat, text });
  const replyMarkup = ticketKeyboard(threadId);
  const topicPayload = topicId === null ? {} : { message_thread_id: topicId };
  try {
    const sent = fileId
      ? await api.sendPhoto({
        chat_id: group,
        ...topicPayload,
        photo: fileId,
        caption: body,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      })
      : await api.sendMessage({
        chat_id: group,
        ...topicPayload,
        text: body,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
    const messageId = Number.isSafeInteger(sent?.message_id) ? sent.message_id : null;
    if (messageId === null) {
      writeLog('support_ticket_post', { chat_type: 'group', outcome: 'failed' });
      if (topicId !== null) await deleteForumTopic(group, topicId);
      return { ok: false, messageId: null };
    }
    await addSupportGroupMessage({ threadId, groupChatId: group, groupMessageId: messageId });
    await recordSupportMessage({
      threadId,
      authorRole: 'resident',
      text,
      fileId,
    });
    writeLog('support_ticket_post', { chat_type: 'group', outcome: 'sent' });
    return { ok: true, messageId, groupThreadId: topicId };
  } catch (error) {
    writeLog('support_ticket_post', {
      chat_type: 'group',
      outcome: 'failed',
      error_name: errorName(error),
    });
    if (topicId !== null) await deleteForumTopic(group, topicId);
    return { ok: false, messageId: null };
  }
}

async function deleteForumTopic(groupChatId, groupThreadId) {
  try {
    await api.deleteForumTopic({
      chat_id: groupChatId,
      message_thread_id: groupThreadId,
    });
  } catch (error) {
    writeLog('support_topic_delete', {
      chat_type: 'group',
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
}

export async function postSupportFollowupToGroup({
  thread,
  groupChatId,
  name,
  flat,
  text,
  fileId,
}) {
  const group = await configuredAdminOnlyGroup();
  if (group === null || group !== groupChatId) return { ok: false, messageId: null };
  const body = requestGroupText({
    name,
    flat,
    text,
    prefix: 'Reply from',
  });
  const replyTo = Number.isSafeInteger(thread.groupMessageId) ? thread.groupMessageId : undefined;
  const topicPayload = Number.isSafeInteger(thread.groupThreadId)
    ? { message_thread_id: thread.groupThreadId }
    : {};
  try {
    const sent = fileId
      ? await api.sendPhoto({
        chat_id: group,
        ...topicPayload,
        photo: fileId,
        caption: body,
        parse_mode: 'HTML',
        ...(replyTo ? { reply_to_message_id: replyTo } : {}),
      })
      : await api.sendMessage({
        chat_id: group,
        ...topicPayload,
        text: body,
        parse_mode: 'HTML',
        ...(replyTo ? { reply_to_message_id: replyTo } : {}),
      });
    const messageId = Number.isSafeInteger(sent?.message_id) ? sent.message_id : null;
    if (messageId === null) return { ok: false, messageId: null };
    await addSupportGroupMessage({
      threadId: thread.id,
      groupChatId: group,
      groupMessageId: messageId,
    });
    await touchSupportThread(thread.id, new Date());
    await recordSupportMessage({
      threadId: thread.id,
      authorRole: 'resident',
      text,
      fileId,
    });
    writeLog('support_followup_post', { chat_type: 'group', outcome: 'sent' });
    return { ok: true, messageId };
  } catch (error) {
    writeLog('support_followup_post', {
      chat_type: 'group',
      outcome: 'failed',
      error_name: errorName(error),
    });
    return { ok: false, messageId: null };
  }
}

export async function handleSupportGroupCommand(parsed, ctx) {
  const organizer = await organizerId();
  if (organizer === null || parsed.senderId !== organizer) {
    writeLog('support_group_command', { chat_type: 'group', outcome: 'ignored_not_organizer' });
    return null;
  }
  if (!ctx?.update) {
    writeLog('support_group_command', { chat_type: 'group', outcome: 'preview' });
    return {
      chat_id: parsed.chatId,
      text: 'Support group linked.',
      reply_markup: { inline_keyboard: [] },
    };
  }
  const state = await supportGroupState(parsed.chatId, organizer);
  if (!state.safe) {
    const payload = {
      chat_id: parsed.chatId,
      text: Number.isSafeInteger(state.count)
        ? `Support group not linked: Telegram reports ${state.count} counted member(s), expected ${state.expected}. The group must contain only you and the bot, with you still a member. Run /support_group_info for details.`
        : 'Support group not linked: the bot could not check the group members.',
      reply_markup: { inline_keyboard: [] },
    };
    try {
      await api.sendMessage(payload);
    } catch (error) {
      writeLog('support_group_command', {
        chat_type: 'group',
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
    writeLog('support_group_command', {
      chat_type: 'group',
      outcome: 'rejected_group_size',
      member_count: String(state.count ?? 'unknown'),
      expected_members: String(state.expected),
      organizer_status: state.organizerStatus ?? 'unknown',
    });
    return payload;
  }
  await setSupportGroupChatId(parsed.chatId);
  const payload = {
    chat_id: parsed.chatId,
    text: 'Support group linked.',
    reply_markup: { inline_keyboard: [] },
  };
  try {
    await api.sendMessage(payload);
    writeLog('support_group_command', { chat_type: 'group', outcome: 'linked' });
  } catch (error) {
    writeLog('support_group_command', {
      chat_type: 'group',
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
  return payload;
}

export async function handleSupportGroupMessage(message, ctx) {
  if (!ctx?.update) return null;
  const chatId = message.chat.id;
  const configured = await getSupportGroupChatId();
  if (configured === null || configured !== chatId) return null;
  const organizer = await organizerId();
  if (organizer === null || message.from?.id !== organizer) {
    writeLog('support_group_reply', { chat_type: 'group', outcome: 'ignored_not_organizer' });
    return null;
  }
  const replyTo = message.reply_to_message?.message_id;
  const hasReplyTo = Number.isSafeInteger(replyTo);
  const topicId = message.is_topic_message === true && Number.isSafeInteger(message.message_thread_id)
    ? message.message_thread_id
    : null;
  if (!hasReplyTo && topicId === null) {
    writeLog('support_group_reply', { chat_type: 'group', outcome: 'ignored_not_reply' });
    return null;
  }
  const fileId = supportPhotoFileId(message);
  const hasPhoto = Array.isArray(message.photo) && message.photo.length > 0;
  if (hasPhoto && fileId === null) {
    writeLog('support_group_reply', { chat_type: 'group', outcome: 'ignored_invalid' });
    return null;
  }
  if (!hasPhoto && typeof message.text !== 'string') {
    writeLog('support_group_reply', { chat_type: 'group', outcome: 'ignored_unsupported' });
    return null;
  }
  const validation = validateSupportMessage({
    text: hasPhoto ? message.caption ?? null : message.text,
    hasPhoto,
  });
  if (!validation.ok) {
    writeLog('support_group_reply', { chat_type: 'group', outcome: 'ignored_invalid' });
    return null;
  }
  let thread = null;
  if (hasReplyTo) {
    thread = await findSupportThreadByGroupMessage({
      groupChatId: chatId,
      groupMessageId: replyTo,
    });
  }
  if (!thread && topicId !== null) {
    thread = await findSupportThreadByGroupThread({
      groupChatId: chatId,
      groupThreadId: topicId,
    });
  }
  if (!thread || thread.status !== 'open') {
    writeLog('support_group_reply', { chat_type: 'group', outcome: 'ignored_closed_or_missing' });
    return null;
  }
  const state = await supportGroupState(chatId, organizer);
  if (!state.safe) {
    await notifyOrganizerGroupNotAdminOnly(state.count);
    writeLog('support_group_reply', { chat_type: 'group', outcome: 'group_not_admin_only' });
    return null;
  }
  return relaySupportReplyToResident({ thread, text: validation.value, fileId });
}

async function relaySupportReplyToResident({ thread, text, fileId }) {
  const member = await findActiveMember(thread.telegramUserId);
  if (!member || member.id !== thread.memberId || member.status !== 'active') {
    await closeSupportThread(thread.id, 'member_inactive', new Date());
    writeLog('support_reply_relay', { chat_type: 'private', outcome: 'ignored_member_inactive' });
    return null;
  }
  const screen = supportReplyScreen(thread.language, text ?? '', thread.id);
  try {
    if (fileId) {
      await api.sendPhoto({
        chat_id: thread.privateChatId,
        photo: fileId,
        caption: screen.text,
        parse_mode: 'HTML',
        reply_markup: screen.reply_markup,
      });
    } else {
      await api.sendMessage({
        chat_id: thread.privateChatId,
        text: screen.text,
        parse_mode: 'HTML',
        reply_markup: screen.reply_markup,
      });
    }
    await touchSupportThread(thread.id, new Date());
    await recordSupportMessage({
      threadId: thread.id,
      authorRole: 'organizer',
      text,
      fileId,
    });
    writeLog('support_reply_relay', {
      chat_type: 'private',
      language: thread.language,
      outcome: 'sent',
    });
    return { delivered: true };
  } catch (error) {
    writeLog('support_reply_relay', {
      chat_type: 'private',
      language: thread.language,
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}

export async function handleSupportGroupCloseCallback(query, parsed, ctx) {
  if (!ctx?.update) {
    writeLog('support_group_close', { chat_type: 'group', outcome: 'preview' });
    return null;
  }
  const chatId = query.message?.chat?.id;
  const configured = await getSupportGroupChatId();
  if (configured === null || configured !== chatId) return null;
  const organizer = await organizerId();
  if (organizer === null || query.from?.id !== organizer) {
    writeLog('support_group_close', { chat_type: 'group', outcome: 'ignored_not_organizer' });
    return null;
  }
  const thread = await getSupportThread(parsed.id);
  if (!thread || thread.groupChatId !== chatId) return null;
  const closed = await closeSupportThread(thread.id, 'organizer', new Date());
  if (closed) {
    try {
      await api.editMessageReplyMarkup({
        chat_id: chatId,
        message_id: query.message.message_id,
        reply_markup: { inline_keyboard: [] },
      });
    } catch (error) {
      writeLog('support_group_close_edit', {
        chat_type: 'group',
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
    try {
      const screen = supportClosedScreen(thread.language);
      await api.sendMessage({
        chat_id: thread.privateChatId,
        text: screen.text,
        parse_mode: 'HTML',
        reply_markup: screen.reply_markup,
      });
    } catch (error) {
      writeLog('support_close_notify', {
        chat_type: 'private',
        language: thread.language,
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
    writeLog('support_group_close', { chat_type: 'group', outcome: 'closed' });
  }
  return null;
}

export async function clearSupportGroupTicketKeyboard(thread) {
  if (!Number.isSafeInteger(thread?.groupMessageId)) return;
  try {
    await api.editMessageReplyMarkup({
      chat_id: thread.groupChatId,
      message_id: thread.groupMessageId,
      reply_markup: { inline_keyboard: [] },
    });
  } catch (error) {
    writeLog('support_group_keyboard_clear', {
      chat_type: 'group',
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
}

function adminLines(admins) {
  if (!Array.isArray(admins) || admins.length === 0) return ['Administrators: none reported'];
  return [
    `Administrators (${admins.length}):`,
    ...admins.map((admin) => {
      const user = admin?.user ?? {};
      const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || '(no name)';
      const username = user.username ? ` @${user.username}` : '';
      const kind = user.is_bot ? 'bot' : 'user';
      return `- ${name}${username} id=${user.id ?? 'unknown'} status=${admin.status ?? 'unknown'} (${kind})`;
    }),
  ];
}

export async function handleSupportGroupInfoCommand(parsed, message, ctx) {
  const organizer = await organizerId();
  if (organizer === null || parsed.senderId !== organizer) {
    writeLog('support_group_info', { chat_type: 'group', outcome: 'ignored_not_organizer' });
    return null;
  }
  if (!ctx?.update) {
    writeLog('support_group_info', { chat_type: 'group', outcome: 'preview' });
    return {
      chat_id: organizer,
      text: 'Support group diagnostics',
      reply_markup: { inline_keyboard: [] },
    };
  }
  const state = await supportGroupState(parsed.chatId, organizer);
  let chat = null;
  try {
    chat = await api.getChat({ chat_id: parsed.chatId });
  } catch (error) {
    writeLog('support_group_info', {
      chat_type: 'group',
      outcome: 'chat_failed',
      error_name: errorName(error),
    });
  }
  let me = null;
  try {
    me = await api.getMe();
  } catch (error) {
    writeLog('support_group_info', {
      chat_type: 'group',
      outcome: 'me_failed',
      error_name: errorName(error),
    });
  }
  let botStatus = null;
  if (Number.isSafeInteger(me?.id)) {
    botStatus = await groupMemberStatus(parsed.chatId, me.id);
  }
  let admins = [];
  try {
    admins = await api.getChatAdministrators({ chat_id: parsed.chatId });
  } catch (error) {
    writeLog('support_group_info', {
      chat_type: 'group',
      outcome: 'admins_failed',
      error_name: errorName(error),
    });
  }
  const configured = await getSupportGroupChatId();
  const title = typeof message?.chat?.title === 'string' && message.chat.title
    ? message.chat.title
    : '(no title)';
  const lines = [
    'Support group diagnostics',
    `Chat: ${title} (${parsed.chatId}, ${message?.chat?.type ?? 'unknown'})`,
    `Is forum: ${chat === null ? 'unknown' : (chat.is_forum === true ? 'yes' : 'no')}`,
    `Configured chat ID: ${configured ?? '(not set)'}`,
    `Organizer ID: ${organizer}`,
    `Bot: ${me?.username ? `@${me.username}` : '(unknown)'} id=${me?.id ?? 'unknown'}`,
    `Member count: ${state.count ?? 'unavailable'}`,
    'Expected: 2 members (organizer + bot)',
    `Organizer membership: ${state.organizerStatus ?? 'unknown'}`,
    `Bot membership: ${botStatus ?? 'unknown'}`,
    ...adminLines(admins),
    'Note: Telegram Bot API cannot list regular non-admin members by name; only administrators are shown above. Check the group member list in Telegram if the count is unexpected.',
  ];
  try {
    await api.sendMessage({ chat_id: organizer, text: lines.join('\n') });
    writeLog('support_group_info', {
      chat_type: 'group',
      outcome: 'sent_private',
      member_count: String(state.count ?? 'unknown'),
      expected_members: String(state.expected),
      organizer_status: state.organizerStatus ?? 'unknown',
      bot_status: botStatus ?? 'unknown',
    });
  } catch (error) {
    writeLog('support_group_info', {
      chat_type: 'group',
      outcome: 'failed',
      error_name: errorName(error),
    });
    const failure = {
      chat_id: parsed.chatId,
      text: 'Could not send diagnostics privately. Start a private chat with the bot and try again.',
      reply_markup: { inline_keyboard: [] },
    };
    try {
      await api.sendMessage(failure);
    } catch {}
    return failure;
  }
  const ack = {
    chat_id: parsed.chatId,
    text: 'Support group diagnostics sent privately.',
    reply_markup: { inline_keyboard: [] },
  };
  try {
    await api.sendMessage(ack);
  } catch (error) {
    writeLog('support_group_info', {
      chat_type: 'group',
      outcome: 'ack_failed',
      error_name: errorName(error),
    });
  }
  return ack;
}

export { configuredAdminOnlyGroup };
