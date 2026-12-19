import { api } from 'sdk';

import { CONSENT_POLICY_VERSION } from '../lib/config.js';
import { parseCallbackData } from '../lib/domain/callbacks.js';
import { resolveLanguage } from '../lib/domain/i18n.js';
import {
  invitationInvalidScreen,
  mainMenuScreen,
  nameScreen,
} from '../lib/domain/screens.js';
import { writeLog } from '../lib/log.js';
import { getMemberAliasLabel } from '../lib/store/aliases.js';
import { recordConsent } from '../lib/store/consents.js';
import { findActiveMember } from '../lib/store/members.js';
import {
  clearAwaiting,
  getPendingInvitation,
  setAwaiting,
} from '../lib/store/onboarding.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
}

async function answerCallback(query, ctx, fields) {
  if (!ctx?.update) {
    writeLog('callback_answered_previewed', { ...fields, outcome: 'preview' });
    return;
  }
  try {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    writeLog('callback_answered', { ...fields, outcome: 'answered' });
  } catch (error) {
    writeLog('callback_answer_failed', {
      ...fields,
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
}

async function editScreen(query, ctx, screen, event, fields) {
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  const payload = {
    chat_id: chatId,
    message_id: messageId,
    text: screen.text,
    reply_markup: screen.reply_markup ?? { inline_keyboard: [] },
  };

  if (!ctx?.update) {
    writeLog(`${event}_previewed`, { ...fields, outcome: 'preview' });
    return payload;
  }

  try {
    await api.editMessageText(payload);
    writeLog(`${event}_sent`, { ...fields, outcome: 'edited' });
    return payload;
  } catch (error) {
    writeLog(`${event}_failed`, {
      ...fields,
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}

async function showMemberMenu(query, ctx, member, fallbackLanguage, fields) {
  if (!member) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }
  const aliasLabel = await getMemberAliasLabel(member.id, member.householdId);
  return editScreen(query, ctx, mainMenuScreen(member.language, aliasLabel), 'menu', {
    ...fields,
    language: member.language,
  });
}

async function handleConsent(query, ctx, telegramUserId, fallbackLanguage, fields) {
  const member = await findActiveMember(telegramUserId);
  if (member) return showMemberMenu(query, ctx, member, fallbackLanguage, fields);

  const pending = await getPendingInvitation(telegramUserId);
  if (!pending) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }

  const language = pending.language ?? fallbackLanguage;
  await recordConsent({
    telegramUserId,
    policyVersion: CONSENT_POLICY_VERSION,
    now: new Date(),
  });
  await setAwaiting(telegramUserId, {
    state: 'name',
    tokenDigest: pending.tokenDigest,
    householdId: pending.householdId,
    buildingId: pending.buildingId,
    apartmentId: pending.apartmentId,
    addressLabel: pending.addressLabel,
    language,
  });
  return editScreen(query, ctx, nameScreen(language), 'name', {
    ...fields,
    language,
  });
}

export default async function handleCallbackQuery(query, ctx = {}) {
  const chatType = typeof query?.message?.chat?.type === 'string'
    ? query.message.chat.type
    : 'unknown';
  const fallbackLanguage = resolveLanguage(query?.from?.language_code);
  const fields = { chat_type: chatType, language: fallbackLanguage };
  if (query?.id !== undefined) await answerCallback(query, ctx, fields);

  if (chatType !== 'private') {
    writeLog('callback_ignored', { chat_type: chatType, outcome: 'ignored' });
    return null;
  }

  const chatId = query.message.chat.id;
  const messageId = query.message.message_id;
  const telegramUserId = query.from?.id;
  if (!Number.isSafeInteger(chatId)
    || !Number.isSafeInteger(messageId)
    || !Number.isSafeInteger(telegramUserId)) {
    writeLog('callback_ignored', { chat_type: chatType, outcome: 'ignored' });
    return null;
  }

  const parsed = parseCallbackData(query.data);
  if (!parsed) {
    writeLog('callback_invalid', { ...fields, outcome: 'ignored' });
    return ctx?.update ? null : { ignored: true };
  }

  try {
    await clearAwaiting(telegramUserId);

    if (parsed.key === 'consent:yes') {
      return await handleConsent(query, ctx, telegramUserId, fallbackLanguage, fields);
    }
    if (parsed.key === 'onboarding:flat:confirm' || parsed.key === 'menu:main') {
      const member = await findActiveMember(telegramUserId);
      return await showMemberMenu(query, ctx, member, fallbackLanguage, fields);
    }

    writeLog('callback_unhandled', { ...fields, outcome: 'ignored' });
    return ctx?.update ? null : { ignored: true };
  } catch (error) {
    writeLog('callback_failed', {
      ...fields,
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}
