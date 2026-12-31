import { formatHistoryTime } from './format.js';
import { resolveLanguage } from './i18n.js';
import { invalidInput } from './operator-error.js';
import { object } from './operator-input.js';

export const SUPPORT_MESSAGE_MAX = 600;
export const SUPPORT_TOPIC_NAME_MAX = 128;
export const SUPPORT_PAGE_SIZE = 5;
const SUPPORT_CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const TOPIC_CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;

export function supportRequestItem(language, thread) {
  return {
    id: thread.id,
    status: thread.status,
    when: formatHistoryTime(language, thread.updatedAt ?? thread.createdAt),
  };
}

export function supportMessageItem(language, message) {
  return {
    id: message.id,
    authorRole: message.authorRole,
    kind: message.kind,
    text: message.text ?? null,
    when: formatHistoryTime(language, message.createdAt),
  };
}

export function isSupportGroupChatId(value) {
  return Number.isSafeInteger(value) && value < 0;
}

export function validateSupportGroupInput(input) {
  object(input, ['supportGroupChatId'], 'input');
  if (!Object.hasOwn(input, 'supportGroupChatId')) throw invalidInput('supportGroupChatId');
  const value = input.supportGroupChatId;
  if (value !== null && !isSupportGroupChatId(value)) {
    throw invalidInput('supportGroupChatId');
  }
  return { supportGroupChatId: value };
}

export function parseSupportGroupChatIdText(rawText) {
  const trimmed = typeof rawText === 'string' ? rawText.trim() : '';
  if (trimmed === '0') return { supportGroupChatId: null };
  if (!/^-[1-9][0-9]*$/.test(trimmed)) throw invalidInput('supportGroupChatId');
  return validateSupportGroupInput({ supportGroupChatId: Number(trimmed) });
}

export function validateSupportMessage({ text = null, hasPhoto = false }) {
  if (text !== null && text !== undefined && typeof text !== 'string') {
    return { ok: false, errorKey: 'support_invalid_text' };
  }
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (trimmed.length === 0 && !hasPhoto) {
    return { ok: false, errorKey: 'support_invalid_text' };
  }
  if (trimmed.length > SUPPORT_MESSAGE_MAX || SUPPORT_CONTROL_CHARACTERS.test(trimmed)) {
    return { ok: false, errorKey: 'support_invalid_text' };
  }
  return { ok: true, value: trimmed.length > 0 ? trimmed : null };
}

export function supportTopicName({ name = '', flat = '' } = {}) {
  const cleaned = `Support: ${name} (${flat})`
    .replace(TOPIC_CONTROL_CHARACTERS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, SUPPORT_TOPIC_NAME_MAX).join('');
}

export function parseHelpCommand(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) return null;
  if (message.text.trim() !== '/help') return null;
  return {
    chatId: message.chat.id,
    telegramUserId: message.from.id,
    language: resolveLanguage(message.from?.language_code),
  };
}

function parseGroupOrganizerCommand(message, command) {
  const chatType = message?.chat?.type;
  if (chatType !== 'group' && chatType !== 'supergroup') return null;
  if (typeof message?.text !== 'string' || message.text.trim() !== command) return null;
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) return null;
  if (!isSupportGroupChatId(message.chat.id)) return null;
  return {
    chatId: message.chat.id,
    senderId: message.from.id,
  };
}

export function parseSupportGroupCommand(message) {
  return parseGroupOrganizerCommand(message, '/support_group');
}

export function parseSupportGroupInfoCommand(message) {
  return parseGroupOrganizerCommand(message, '/support_group_info');
}
