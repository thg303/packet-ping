import { api } from 'sdk';

import { parseAdminCommand } from '../lib/domain/admin.js';
import {
  handleAdminCancel,
  handleAdminCommand,
  handleAdminPhoto,
  handleAdminText,
} from '../lib/adminFlow.js';
import { addressLabelFor } from '../lib/domain/address-label.js';
import { requireMember } from '../lib/auth.js';
import {
  HTML_PARSE_MODE,
  resolveLanguage,
  translate,
  translations,
} from '../lib/domain/i18n.js';
import { parseLanguageCommand } from '../lib/domain/language.js';
import { parseCancelCommand, parseMenuCommand } from '../lib/domain/navigation.js';
import { normalizeAliasLabel } from '../lib/domain/normalize.js';
import { validateMemberAlias } from '../lib/domain/onboarding.js';
import {
  validatePickupNote,
  validatePickupTimes,
} from '../lib/domain/pickup.js';
import { selectPlanPhotoSize } from '../lib/domain/plans.js';
import { matchAliases, validateSearchQuery } from '../lib/domain/search.js';
import {
  consentScreen,
  fallbackScreen,
  flatConfirmScreen,
  helpScreen,
  householdScreen,
  invitationInvalidScreen,
  mainMenuScreen,
  pickupScreen,
  privacyPolicyUnavailableScreen,
  searchResultsScreen,
  supportClosedScreen,
  supportPromptScreen,
  supportReplySentScreen,
  supportSentScreen,
  supportUnavailableScreen,
} from '../lib/domain/screens.js';
import { parseStartMessage } from '../lib/domain/start.js';
import {
  parseHelpCommand,
  parseSupportGroupCommand,
  parseSupportGroupInfoCommand,
  supportRequestItem,
  validateSupportMessage,
} from '../lib/domain/support.js';
import { isDuplicateUpdate } from '../lib/dedupe.js';
import { clearAdminState } from '../lib/store/adminState.js';
import { getHouseholdFlat } from '../lib/store/households.js';
import { writeLog } from '../lib/log.js';
import { clearPendingNotices, notifyAliasChange, notifyMemberJoined } from '../lib/notify.js';
import { checkActionRateLimit } from '../lib/ratelimit.js';
import {
  createAlias,
  getMemberAliasLabel,
  listActiveBuildingAliases,
  listHouseholdAliases,
  updateAliasLabel,
} from '../lib/store/aliases.js';
import { setMemberLanguage } from '../lib/store/members.js';
import {
  clearAwaiting,
  clearPendingInvitation,
  getAwaiting,
  savePendingInvitation,
} from '../lib/store/onboarding.js';
import {
  getPickupInfo,
  setPickupNote,
  setPickupTimes,
} from '../lib/store/pickup.js';
import { getHoldingContext } from '../lib/store/packages.js';
import { redeemPendingInvitation, validateInvitation } from '../lib/store/redemption.js';
import { saveSearchContext } from '../lib/store/searchContext.js';
import { getHoldingPlanForHousehold, setPlanFileId } from '../lib/store/plans.js';
import {
  getOrganizerContact,
  getOrganizerTelegramUsername,
  getOrganizerTelegramUserId,
} from '../lib/store/operatorSettings.js';
import { getPrivacyPolicyUrl } from '../lib/store/policySettings.js';
import {
  closeSupportThread,
  createSupportThread,
  getSupportThread,
  listSupportThreadsForMember,
  setSupportThreadGroupMessage,
} from '../lib/store/support.js';
import { getSupportGroupChatId } from '../lib/store/supportSettings.js';
import {
  configuredAdminOnlyGroup,
  handleSupportGroupCommand,
  handleSupportGroupInfoCommand,
  handleSupportGroupMessage,
  postSupportFollowupToGroup,
  postSupportRequestToGroup,
} from '../lib/supportFlow.js';
import { sendPlanPhoto } from '../lib/telegram.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
}

async function sendReply(reply, event, fields, ctx) {
  const payload = { chat_id: reply.chatId, text: reply.text };
  if (!reply.plain) payload.parse_mode = HTML_PARSE_MODE;
  if (reply.reply_markup) payload.reply_markup = reply.reply_markup;

  if (!ctx?.update) {
    writeLog(`${event}_previewed`, { ...fields, outcome: 'preview' });
    return payload;
  }

  try {
    await api.sendMessage(payload);
    writeLog(`${event}_sent`, { ...fields, outcome: 'sent' });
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

function photoScreenPayload(chatId, screen) {
  return {
    chat_id: chatId,
    caption: screen.text,
    parse_mode: HTML_PARSE_MODE,
    reply_markup: screen.reply_markup,
  };
}

async function sendFlatConfirm({
  chatId,
  language,
  flat,
  plan,
  organizerContact,
  organizerTelegramUsername,
  fields,
  ctx,
}) {
  if (plan) {
    const screen = flatConfirmScreen(language, flat, {
      hasPlan: true,
      organizerContact,
      organizerTelegramUsername,
    });
    if (!ctx?.update) {
      writeLog('flat_confirm_previewed', { ...fields, outcome: 'preview' });
      return photoScreenPayload(chatId, screen);
    }
    try {
      const sent = await sendPlanPhoto({
        chatId,
        blob: plan.blob,
        fileId: plan.fileId,
        caption: screen.text,
        parseMode: HTML_PARSE_MODE,
        replyMarkup: screen.reply_markup,
      });
      if (sent.ok) {
        if (sent.cacheFileId && sent.cacheFileId !== plan.fileId) {
          try {
            await setPlanFileId({ apartmentId: plan.apartmentId, fileId: sent.cacheFileId });
          } catch (error) {
            writeLog('flat_confirm', {
              ...fields,
              outcome: 'failed',
              error_name: errorName(error),
            });
          }
        }
        writeLog('flat_confirm', { ...fields, outcome: sent.via });
        return photoScreenPayload(chatId, screen);
      }
      writeLog('flat_confirm', { ...fields, outcome: 'unavailable' });
    } catch (error) {
      writeLog('flat_confirm', {
        ...fields,
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
  }
  return sendReply({
    chatId,
    ...flatConfirmScreen(language, flat, {
      organizerContact,
      organizerTelegramUsername,
    }),
  }, 'flat_confirm', fields, ctx);
}

async function sendFlatConfirmForHousehold({
  chatId,
  language,
  buildingId,
  householdId,
  flat,
  fields,
  ctx,
}) {
  const organizerContact = await getOrganizerContact();
  const organizerTelegramUsername = await getOrganizerTelegramUsername();
  let plan = null;
  try {
    plan = await getHoldingPlanForHousehold({ buildingId, householdId });
  } catch (error) {
    writeLog('flat_confirm', {
      ...fields,
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
  return sendFlatConfirm({
    chatId,
    language,
    flat,
    plan,
    organizerContact,
    organizerTelegramUsername,
    fields,
    ctx,
  });
}

async function sendInvitationInvalid(chatId, language, fields, ctx, event = 'invitation_invalid') {
  return sendReply({ chatId, language, ...invitationInvalidScreen(language) }, event, fields, ctx);
}

async function clearPromptKeyboard(awaiting, ctx) {
  if (!ctx?.update) return;
  if (!Number.isSafeInteger(awaiting?.promptChatId)
    || !Number.isSafeInteger(awaiting?.promptMessageId)) return;
  try {
    await api.editMessageReplyMarkup({
      chat_id: awaiting.promptChatId,
      message_id: awaiting.promptMessageId,
      reply_markup: { inline_keyboard: [] },
    });
  } catch (error) {
    writeLog('prompt_keyboard_clear', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
}

async function sendHouseholdUpdated({
  chatId,
  member,
  language,
  chatType,
  ctx,
  notificationKey,
  label,
}) {
  const aliases = await listHouseholdAliases(member.householdId);
  const reply = await sendReply({
    chatId,
    ...householdScreen(language, aliases, member.id),
  }, 'household_updated', {
    chat_type: chatType,
    language,
  }, ctx);
  await notifyAliasChange(member, ctx, notificationKey, { label });
  return reply;
}

async function showMainMenu(chatId, telegramUserId, fallbackLanguage, chatType, ctx, event) {
  await clearAwaiting(telegramUserId);
  const auth = await requireMember(telegramUserId);
  const member = auth.ok ? auth.member : null;
  if (!member) {
    return sendInvitationInvalid(chatId, fallbackLanguage, {
      chat_type: chatType,
      language: fallbackLanguage,
    }, ctx);
  }

  const aliasLabel = await getMemberAliasLabel(member.id, member.householdId);
  const flat = await getHouseholdFlat(member.householdId);
  return sendReply({
    chatId,
    ...mainMenuScreen(member.language, aliasLabel, flat),
  }, event, { chat_type: chatType, language: member.language }, ctx);
}

async function handleHelpCommand(command, chatType, ctx) {
  try {
    const auth = await requireMember(command.telegramUserId);
    if (!auth.ok) {
      return sendInvitationInvalid(command.chatId, command.language, {
        chat_type: chatType,
        language: command.language,
      }, ctx);
    }
    const language = auth.member.language;
    const configured = (await getSupportGroupChatId()) !== null;
    const result = await listSupportThreadsForMember({
      memberId: auth.member.id,
      buildingId: auth.member.buildingId,
      page: 1,
    });
    const requests = result.items.map((thread) => supportRequestItem(language, thread));
    return sendReply({
      chatId: command.chatId,
      ...helpScreen(language, {
        configured,
        requests,
        page: 1,
        hasMore: result.hasMore,
      }),
    }, 'help', { chat_type: chatType, language }, ctx);
  } catch (error) {
    writeLog('message_ignored', {
      chat_type: chatType,
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}

function parseSupportReplyThreadId(awaiting) {
  if (Number.isSafeInteger(awaiting?.threadId) && awaiting.threadId > 0) return awaiting.threadId;
  if (typeof awaiting?.state !== 'string') return null;
  const match = /^support_reply:([1-9][0-9]*)$/.exec(awaiting.state);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) ? id : null;
}

async function supportContentFromMessage(message) {
  const hasPhoto = Array.isArray(message?.photo) && message.photo.length > 0;
  let fileId = null;
  if (hasPhoto) {
    try {
      fileId = selectPlanPhotoSize(message.photo)?.fileId ?? null;
    } catch {
      return { invalid: true, hasPhoto, fileId: null, text: null };
    }
  }
  const text = hasPhoto ? (message.caption ?? null) : message.text;
  return { invalid: false, hasPhoto, fileId, text };
}

async function handleSupportAwaiting(message, chatType, ctx) {
  if (chatType !== 'private') return { handled: false, reply: null };
  const chatId = message?.chat?.id;
  const telegramUserId = message?.from?.id;
  if (!Number.isSafeInteger(chatId) || !Number.isSafeInteger(telegramUserId)) {
    return { handled: false, reply: null };
  }
  const awaiting = await getAwaiting(telegramUserId);
  const isNew = awaiting?.state === 'support_new';
  const threadId = isNew ? null : parseSupportReplyThreadId(awaiting);
  if (!isNew && threadId === null) return { handled: false, reply: null };

  const fallbackLanguage = resolveLanguage(message.from?.language_code);
  const auth = await requireMember(telegramUserId);
  if (!auth.ok) {
    await clearAwaiting(telegramUserId);
    return {
      handled: true,
      reply: await sendReply({
        chatId,
        ...fallbackScreen(fallbackLanguage),
      }, 'fallback', { chat_type: chatType, language: fallbackLanguage }, ctx),
    };
  }
  const member = auth.member;
  const language = member.language;
  const fields = { chat_type: chatType, language };

  const content = await supportContentFromMessage(message);
  if (content.invalid) {
    return {
      handled: true,
      reply: await sendReply({
        chatId,
        text: translate(language, 'support_invalid_text', translations),
      }, 'support_invalid', fields, ctx),
    };
  }
  if (!content.hasPhoto && typeof content.text !== 'string') {
    return {
      handled: true,
      reply: await sendReply({
        chatId,
        text: translate(language, 'support_invalid_text', translations),
      }, 'support_invalid', fields, ctx),
    };
  }
  const validation = validateSupportMessage({
    text: content.text,
    hasPhoto: content.hasPhoto,
  });
  if (!validation.ok) {
    return {
      handled: true,
      reply: await sendReply({
        chatId,
        text: translate(language, validation.errorKey, translations),
      }, 'support_invalid', fields, ctx),
    };
  }

  if (!ctx?.update) {
    const text = translate(
      language,
      isNew ? 'support_sent_text' : 'support_reply_sent_text',
      translations,
    );
    return {
      handled: true,
      reply: await sendReply({ chatId, text }, isNew ? 'support_sent' : 'support_reply_sent', fields, ctx),
    };
  }

  const limit = await checkActionRateLimit('support', member.id);
  if (!limit.allowed) {
    return {
      handled: true,
      reply: await sendReply({
        chatId,
        text: translate(language, 'support_rate_limited', translations),
      }, 'support_rate_limited', fields, ctx),
    };
  }

  const name = await getMemberAliasLabel(member.id, member.householdId);
  const flatSource = await getHouseholdFlat(member.householdId);
  const flat = addressLabelFor('en', flatSource);

  if (isNew) {
    const groupChatId = await configuredAdminOnlyGroup();
    if (groupChatId === null || !name || !flat) {
      await clearAwaiting(telegramUserId);
      return {
        handled: true,
        reply: await sendReply({
          chatId,
          ...supportUnavailableScreen(language),
        }, 'support_unavailable', fields, ctx),
      };
    }
    const thread = await createSupportThread({ member, language, groupChatId });
    if (!thread) {
      await clearAwaiting(telegramUserId);
      return {
        handled: true,
        reply: await sendReply({
          chatId,
          ...supportUnavailableScreen(language),
        }, 'support_unavailable', fields, ctx),
      };
    }
    const posted = await postSupportRequestToGroup({
      threadId: thread.id,
      groupChatId,
      name,
      flat,
      text: validation.value,
      fileId: content.fileId,
    });
    if (!posted.ok) {
      await closeSupportThread(thread.id, 'delivery_failed', new Date());
      await clearAwaiting(telegramUserId);
      return {
        handled: true,
        reply: await sendReply({
          chatId,
          ...supportUnavailableScreen(language),
        }, 'support_unavailable', fields, ctx),
      };
    }
    if (posted.messageId !== null) {
      await setSupportThreadGroupMessage({
        threadId: thread.id,
        groupMessageId: posted.messageId,
        groupThreadId: posted.groupThreadId ?? null,
      });
    }
    await clearAwaiting(telegramUserId);
    return {
      handled: true,
      reply: await sendReply({
        chatId,
        ...supportSentScreen(language, thread.id),
      }, 'support_sent', fields, ctx),
    };
  }

  const thread = await getSupportThread(threadId);
  if (!thread || thread.memberId !== member.id || thread.buildingId !== member.buildingId) {
    await clearAwaiting(telegramUserId);
    return {
      handled: true,
      reply: await sendReply({
        chatId,
        ...supportUnavailableScreen(language),
      }, 'support_unavailable', fields, ctx),
    };
  }
  if (thread.status !== 'open') {
    await clearAwaiting(telegramUserId);
    return {
      handled: true,
      reply: await sendReply({
        chatId,
        ...supportClosedScreen(language),
      }, 'support_closed', fields, ctx),
    };
  }
  if (!name || !flat) {
    return {
      handled: true,
      reply: await sendReply({
        chatId,
        ...supportUnavailableScreen(language),
      }, 'support_unavailable', fields, ctx),
    };
  }
  const posted = await postSupportFollowupToGroup({
    thread,
    groupChatId: thread.groupChatId,
    name,
    flat,
    text: validation.value,
    fileId: content.fileId,
  });
  if (!posted.ok) {
    return {
      handled: true,
      reply: await sendReply({
        chatId,
        ...supportUnavailableScreen(language),
      }, 'support_unavailable', fields, ctx),
    };
  }
  await clearAwaiting(telegramUserId);
  return {
    handled: true,
    reply: await sendReply({
      chatId,
      ...supportReplySentScreen(language, thread.id),
    }, 'support_reply_sent', fields, ctx),
  };
}

async function handleStart(start, chatType, ctx) {
  const fields = { chat_type: chatType, language: start.language };
  try {
    const auth = await requireMember(start.telegramUserId);
    const member = auth.ok ? auth.member : null;
    if (member) {
      return await showMainMenu(start.chatId, start.telegramUserId, start.language, chatType, ctx, 'menu');
    }

    if (!start.token) {
      writeLog('invitation_invalid', { ...fields, outcome: 'missing_token' });
      return sendInvitationInvalid(start.chatId, start.language, fields, ctx);
    }

    const limit = await checkActionRateLimit('redeem', start.telegramUserId);
    if (!limit.allowed) {
      writeLog('invitation_invalid', { ...fields, outcome: 'rate_limited' });
      return sendInvitationInvalid(start.chatId, start.language, fields, ctx);
    }

    const pending = await validateInvitation({
      token: start.token,
      telegramUserId: start.telegramUserId,
      now: new Date(),
    });
    if (!pending.ok) {
      writeLog('invitation_invalid', { ...fields, outcome: 'rejected' });
      return sendInvitationInvalid(start.chatId, start.language, fields, ctx);
    }

    const privacyPolicyUrl = await getPrivacyPolicyUrl();
    if (!privacyPolicyUrl) {
      writeLog('consent_unavailable', { ...fields, outcome: 'policy_url_missing' });
      return sendReply({
        chatId: start.chatId,
        ...privacyPolicyUnavailableScreen(start.language),
      }, 'consent_unavailable', fields, ctx);
    }

    await savePendingInvitation(start.telegramUserId, {
      tokenDigest: pending.tokenDigest,
      householdId: pending.householdId,
      buildingId: pending.buildingId,
      apartmentId: pending.apartmentId,
      addressLabel: pending.addressLabel,
      addressLabels: pending.addressLabels,
      language: start.language,
    });
    return sendReply({
      chatId: start.chatId,
      ...consentScreen(start.language, privacyPolicyUrl),
    }, 'consent', fields, ctx);
  } catch (error) {
    writeLog('onboarding_failed', {
      ...fields,
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}

async function handleLanguage(command, chatType, ctx) {
  try {
    const auth = await requireMember(command.telegramUserId);
    const member = auth.ok ? auth.member : null;
    if (!member) {
      writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
      return null;
    }

    if (command.kind === 'set') {
      const updated = await setMemberLanguage(member.id, command.language);
      if (!updated) {
        writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
        return null;
      }
    }
    const language = command.kind === 'set' ? command.language : member.language;
    const reply = {
      chatId: command.chatId,
      language,
      text: translate(language, command.kind === 'set' ? 'language_changed' : 'language_options'),
    };
    return sendReply(reply, 'language', { chat_type: chatType, language }, ctx);
  } catch (error) {
    writeLog('message_ignored', {
      chat_type: chatType,
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}

async function handleFreeText(message, chatType, ctx) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') {
    writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
    return null;
  }
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) {
    writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
    return null;
  }

  const chatId = message.chat.id;
  const telegramUserId = message.from.id;
  const fallbackLanguage = resolveLanguage(message.from?.language_code);

  try {
    const adminReply = await handleAdminText(message, chatType, ctx);
    if (adminReply.handled) return adminReply.reply;
    const supportReply = await handleSupportAwaiting(message, chatType, ctx);
    if (supportReply.handled) return supportReply.reply;
    const awaiting = await getAwaiting(telegramUserId);
    if (awaiting?.state === 'name') {
      const language = awaiting.language ?? fallbackLanguage;
      const validation = validateMemberAlias(message.text);
      if (!validation.ok) {
        return sendReply({
          chatId,
          text: translate(language, validation.errorKey, translations),
        }, 'name_invalid', {
          chat_type: chatType,
          language,
        }, ctx);
      }

      const limit = await checkActionRateLimit('redeem', telegramUserId);
      if (!limit.allowed) {
        writeLog('onboarding_retry', {
          chat_type: chatType,
          language,
          outcome: 'rate_limited',
        });
        return sendReply({
          chatId,
          text: translate(language, 'name_retry', translations),
        }, 'name_retry', {
          chat_type: chatType,
          language,
        }, ctx);
      }

      const result = await redeemPendingInvitation({
        tokenDigest: awaiting.tokenDigest,
        householdId: awaiting.householdId,
        buildingId: awaiting.buildingId,
        apartmentId: awaiting.apartmentId,
        telegramUserId,
        privateChatId: chatId,
        language,
        aliasLabel: validation.value,
        now: new Date(),
      });
      if (result.retry) {
        writeLog('onboarding_retry', {
          chat_type: chatType,
          language,
          outcome: 'retry',
        });
        return sendReply({
          chatId,
          text: translate(language, 'name_retry', translations),
        }, 'name_retry', {
          chat_type: chatType,
          language,
        }, ctx);
      }

      if (result.reason === 'duplicate_alias') {
        writeLog('name_duplicate', {
          chat_type: chatType,
          language,
          outcome: 'rejected',
        });
        return sendReply({
          chatId,
          text: translate(language, 'name_duplicate', translations),
        }, 'name_duplicate', {
          chat_type: chatType,
          language,
        }, ctx);
      }

      await clearAwaiting(telegramUserId);
      await clearPendingInvitation(telegramUserId);
      if (!result.ok) {
        writeLog('onboarding_failed', {
          chat_type: chatType,
          language,
          outcome: 'rejected',
        });
        return sendInvitationInvalid(chatId, language, {
          chat_type: chatType,
          language,
        }, ctx);
      }

      const reply = await sendFlatConfirmForHousehold({
        chatId,
        language,
        buildingId: awaiting.buildingId,
        householdId: awaiting.householdId,
        flat: {
          addressLabel: awaiting.addressLabel,
          addressLabels: awaiting.addressLabels,
        },
        fields: {
          chat_type: chatType,
          language,
        },
        ctx,
      });
      if (result.created) {
        await notifyMemberJoined(awaiting.householdId, result.memberId, ctx);
      }
      return reply;
    }

    if (awaiting?.state === 'onboarding_name') {
      const auth = await requireMember(telegramUserId);
      const member = auth.ok ? auth.member : null;
      if (!member) {
        await clearAwaiting(telegramUserId);
        return sendReply({
          chatId,
          ...fallbackScreen(fallbackLanguage),
        }, 'fallback', {
          chat_type: chatType,
          language: fallbackLanguage,
        }, ctx);
      }

      const language = member.language;
      const fields = { chat_type: chatType, language };
      const validation = validateMemberAlias(message.text);
      if (!validation.ok) {
        return sendReply({
          chatId,
          text: translate(language, validation.errorKey, translations),
        }, 'name_invalid', fields, ctx);
      }

      const aliases = await listHouseholdAliases(member.householdId);
      const ownAlias = aliases.find((alias) => alias.memberId === member.id);
      if (!ownAlias) {
        await clearAwaiting(telegramUserId);
        return sendReply({
          chatId,
          ...fallbackScreen(language),
        }, 'fallback', fields, ctx);
      }

      const updated = await updateAliasLabel({
        householdId: member.householdId,
        aliasId: ownAlias.id,
        displayLabel: validation.value,
        normalizedSearchLabel: normalizeAliasLabel(validation.value),
      });
      if (updated.kind === 'duplicate') {
        return sendReply({
          chatId,
          text: translate(language, 'name_duplicate', translations),
        }, 'name_duplicate', fields, ctx);
      }
      await clearAwaiting(telegramUserId);
      if (updated.kind !== 'updated') {
        return sendReply({
          chatId,
          ...fallbackScreen(language),
        }, 'fallback', fields, ctx);
      }
      if (ownAlias.displayLabel !== updated.alias.displayLabel) {
        await notifyAliasChange(member, ctx, 'alias_notify_updated', {
          label: updated.alias.displayLabel,
        });
      }

      let holding = null;
      try {
        holding = await getHoldingContext({
          buildingId: member.buildingId,
          householdId: member.householdId,
        });
      } catch (error) {
        writeLog('flat_confirm', {
          ...fields,
          outcome: 'failed',
          error_name: errorName(error),
        });
      }
      if (!holding) {
        return sendReply({
          chatId,
          ...fallbackScreen(language),
        }, 'fallback', fields, ctx);
      }
      return sendFlatConfirmForHousehold({
        chatId,
        language,
        buildingId: member.buildingId,
        householdId: member.householdId,
        flat: holding.holderFlat,
        fields,
        ctx,
      });
    }

    if (awaiting?.state === 'hh_add'
      || (typeof awaiting?.state === 'string' && awaiting.state.startsWith('hh_edit:'))) {
      const auth = await requireMember(telegramUserId);
      const member = auth.ok ? auth.member : null;
      if (!member) {
        await clearAwaiting(telegramUserId);
        return sendReply({
          chatId,
          ...fallbackScreen(fallbackLanguage),
        }, 'fallback', {
          chat_type: chatType,
          language: fallbackLanguage,
        }, ctx);
      }

      const language = member.language;
      const validation = validateMemberAlias(message.text);
      if (!validation.ok) {
        return sendReply({
          chatId,
          text: translate(language, validation.errorKey, translations),
        }, 'alias_invalid_name', {
          chat_type: chatType,
          language,
        }, ctx);
      }

      const label = validation.value;
      const normalizedSearchLabel = normalizeAliasLabel(label);

      if (awaiting.state === 'hh_add') {
        const created = await createAlias({
          householdId: member.householdId,
          displayLabel: label,
          normalizedSearchLabel,
        });
        if (created.kind === 'duplicate') {
          return sendReply({
            chatId,
            text: translate(language, 'name_duplicate', translations),
          }, 'alias_duplicate', {
            chat_type: chatType,
            language,
          }, ctx);
        }
        if (created.kind !== 'created') {
          await clearAwaiting(telegramUserId);
          return sendReply({
            chatId,
            text: translate(language, 'alias_not_found'),
          }, 'alias_not_found', {
            chat_type: chatType,
            language,
          }, ctx);
        }
        await clearPromptKeyboard(awaiting, ctx);
        await clearAwaiting(telegramUserId);
        return sendHouseholdUpdated({
          chatId,
          member,
          language,
          chatType,
          ctx,
          notificationKey: 'alias_notify_added',
          label: created.alias.displayLabel,
        });
      }

      const updated = await updateAliasLabel({
        householdId: member.householdId,
        aliasId: awaiting.aliasId,
        displayLabel: label,
        normalizedSearchLabel,
      });
      if (updated.kind === 'duplicate') {
        return sendReply({
          chatId,
          text: translate(language, 'name_duplicate', translations),
        }, 'alias_duplicate', {
          chat_type: chatType,
          language,
        }, ctx);
      }
      await clearPromptKeyboard(awaiting, ctx);
      await clearAwaiting(telegramUserId);
      if (updated.kind !== 'updated') {
        return sendReply({
          chatId,
          text: translate(language, 'alias_not_found'),
        }, 'alias_not_found', {
          chat_type: chatType,
          language,
        }, ctx);
      }

      return sendHouseholdUpdated({
        chatId,
        member,
        language,
        chatType,
        ctx,
        notificationKey: 'alias_notify_updated',
        label: updated.alias.displayLabel,
      });
    }

    if (awaiting?.state === 'times_edit' || awaiting?.state === 'note_edit') {
      const auth = await requireMember(telegramUserId);
      const member = auth.ok ? auth.member : null;
      if (!member) {
        await clearAwaiting(telegramUserId);
        return sendReply({
          chatId,
          ...fallbackScreen(fallbackLanguage),
        }, 'fallback', {
          chat_type: chatType,
          language: fallbackLanguage,
        }, ctx);
      }

      const language = member.language;
      const isTimes = awaiting.state === 'times_edit';
      const validation = isTimes
        ? validatePickupTimes(message.text)
        : validatePickupNote(message.text);
      if (!validation.ok) {
        return sendReply({
          chatId,
          text: translate(language, validation.errorKey, translations),
        }, 'pickup_invalid', {
          chat_type: chatType,
          language,
        }, ctx);
      }

      await clearPromptKeyboard(awaiting, ctx);
      if (isTimes) {
        await setPickupTimes({
          householdId: member.householdId,
          timesText: validation.value,
          now: new Date(),
        });
      } else {
        await setPickupNote({
          householdId: member.householdId,
          noteText: validation.value,
          now: new Date(),
        });
      }
      await clearAwaiting(telegramUserId);
      const info = await getPickupInfo(member.householdId);
      return sendReply({
        chatId,
        ...pickupScreen(language, info),
      }, 'pickup_updated', {
        chat_type: chatType,
        language,
      }, ctx);
    }

    if (awaiting?.state === 'search') {
      const auth = await requireMember(telegramUserId);
      const member = auth.ok ? auth.member : null;
      if (!member) {
        await clearAwaiting(telegramUserId);
        return sendReply({
          chatId,
          ...fallbackScreen(fallbackLanguage),
        }, 'fallback', {
          chat_type: chatType,
          language: fallbackLanguage,
        }, ctx);
      }

      const language = member.language;
      const validation = validateSearchQuery(message.text);
      if (!validation.ok) {
        return sendReply({
          chatId,
          text: translate(language, validation.errorKey, translations),
        }, 'search_invalid', {
          chat_type: chatType,
          language,
        }, ctx);
      }

      const limit = await checkActionRateLimit('search', member.id);
      if (!limit.allowed) {
        writeLog('search_rate_limited', {
          chat_type: chatType,
          language,
          outcome: 'rate_limited',
        });
        return sendReply({
          chatId,
          text: translate(language, 'search_rate_limited', translations),
        }, 'search_rate_limited', {
          chat_type: chatType,
          language,
        }, ctx);
      }

      const activeAliases = await listActiveBuildingAliases({
        buildingId: member.buildingId,
        excludeHouseholdId: member.householdId,
      });
      const matches = matchAliases(activeAliases, validation.value, { limit: 5 });
      const editPackageId = Number.isSafeInteger(awaiting.editPackageId)
        ? awaiting.editPackageId
        : null;
      const screen = searchResultsScreen(language, validation.value, matches, { editPackageId });
      await saveSearchContext(telegramUserId, { results: matches, editPackageId });
      const reply = await sendReply({
        chatId,
        ...screen,
      }, 'search_results', {
        chat_type: chatType,
        language,
      }, ctx);
      if (!reply) return null;
      await clearPromptKeyboard(awaiting, ctx);
      await clearAwaiting(telegramUserId);
      return reply;
    }

    const auth = await requireMember(telegramUserId);
    const member = auth.ok ? auth.member : null;
    const language = member?.language ?? fallbackLanguage;
    return sendReply({
      chatId,
      ...fallbackScreen(language),
    }, 'fallback', {
      chat_type: chatType,
      language,
    }, ctx);
  } catch (error) {
    writeLog('message_ignored', {
      chat_type: chatType,
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}

async function handleOrganizerPhoto(message, chatType, ctx) {
  const fields = { chat_type: chatType };
  const ignore = (outcome) => {
    writeLog('organizer_plan_file_id', { ...fields, outcome });
    return null;
  };
  if (chatType !== 'private') return ignore('ignored_non_private');
  const chatId = message.chat?.id;
  const senderId = message.from?.id;
  if (!Number.isSafeInteger(chatId) || !Number.isSafeInteger(senderId)) {
    return ignore('ignored_invalid_sender');
  }
  const organizerTelegramUserId = await getOrganizerTelegramUserId();
  if (organizerTelegramUserId === null) return ignore('ignored_unconfigured');
  if (senderId !== organizerTelegramUserId || chatId !== organizerTelegramUserId) {
    return ignore('ignored_not_organizer');
  }
  let selected;
  try {
    selected = selectPlanPhotoSize(message.photo);
  } catch {
    return ignore('ignored_invalid_photo');
  }
  if (!selected) return ignore('ignored_invalid_photo');
  return sendReply({ chatId, text: selected.fileId, plain: true }, 'organizer_plan_file_id', fields, ctx);
}

export default async function handleMessage(message, ctx = {}) {
  const chatType = typeof message?.chat?.type === 'string' ? message.chat.type : 'unknown';
  if (ctx?.update?.update_id !== undefined && await isDuplicateUpdate(ctx.update.update_id)) {
    writeLog('update_duplicate', { chat_type: chatType, outcome: 'ignored' });
    return null;
  }
  if (chatType === 'private'
    && Number.isSafeInteger(message?.chat?.id)
    && Number.isSafeInteger(message?.from?.id)) {
    await clearPendingNotices(message.from.id, ctx);
  }
  if (Array.isArray(message?.photo)) {
    const adminPhoto = await handleAdminPhoto(message, chatType, ctx);
    if (adminPhoto.handled) return adminPhoto.reply;
    const supportPhoto = await handleSupportAwaiting(message, chatType, ctx);
    if (supportPhoto.handled) return supportPhoto.reply;
    if (chatType === 'group' || chatType === 'supergroup') {
      await handleSupportGroupMessage(message, ctx);
      return null;
    }
    return handleOrganizerPhoto(message, chatType, ctx);
  }
  const supportGroupCommand = parseSupportGroupCommand(message);
  if (supportGroupCommand) return handleSupportGroupCommand(supportGroupCommand, ctx);
  const supportGroupInfo = parseSupportGroupInfoCommand(message);
  if (supportGroupInfo) return handleSupportGroupInfoCommand(supportGroupInfo, message, ctx);
  if (chatType === 'group' || chatType === 'supergroup') {
    await handleSupportGroupMessage(message, ctx);
    return null;
  }
  const start = parseStartMessage(message);
  if (start) {
    await clearAdminState(start.telegramUserId);
    return handleStart(start, chatType, ctx);
  }

  const adminCommand = parseAdminCommand(message);
  if (adminCommand) {
    const admin = await handleAdminCommand(adminCommand, chatType, ctx);
    if (admin.handled) return admin.reply;
  }

  const menu = parseMenuCommand(message);
  if (menu) {
    await clearAdminState(menu.telegramUserId);
    return showMainMenu(menu.chatId, menu.telegramUserId, menu.language, chatType, ctx, 'menu');
  }

  const cancel = parseCancelCommand(message);
  if (cancel) {
    const admin = await handleAdminCancel(cancel, chatType, ctx);
    if (admin.handled) return admin.reply;
    return showMainMenu(cancel.chatId, cancel.telegramUserId, cancel.language, chatType, ctx, 'cancel');
  }

  const languageCommand = parseLanguageCommand(message);
  if (languageCommand) {
    await clearAdminState(languageCommand.telegramUserId);
    return handleLanguage(languageCommand, chatType, ctx);
  }

  const helpCommand = parseHelpCommand(message);
  if (helpCommand) {
    await clearAdminState(helpCommand.telegramUserId);
    return handleHelpCommand(helpCommand, chatType, ctx);
  }

  return handleFreeText(message, chatType, ctx);
}
