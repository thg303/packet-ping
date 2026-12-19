import { api } from 'sdk';

import { requireMember } from '../lib/auth.js';
import {
  formatAliasList,
  parseAliasCommand,
} from '../lib/domain/aliases.js';
import { resolveLanguage, translate, translations } from '../lib/domain/i18n.js';
import { buildDeepLink } from '../lib/domain/invitations.js';
import { parseInviteCommand } from '../lib/domain/invite.js';
import { parseLanguageCommand } from '../lib/domain/language.js';
import { parseCancelCommand, parseMenuCommand } from '../lib/domain/navigation.js';
import { normalizeAliasLabel } from '../lib/domain/normalize.js';
import { validateMemberAlias } from '../lib/domain/onboarding.js';
import {
  formatPickupInfo,
  parsePickupCommand,
  validatePickupNote,
  validatePickupTimes,
} from '../lib/domain/pickup.js';
import { matchAliases, validateSearchQuery } from '../lib/domain/search.js';
import {
  consentScreen,
  fallbackScreen,
  flatConfirmScreen,
  householdScreen,
  invitationInvalidScreen,
  inviteScreen,
  mainMenuScreen,
  pickupScreen,
  searchResultsScreen,
} from '../lib/domain/screens.js';
import { parseStartMessage } from '../lib/domain/start.js';
import { PRIVACY_POLICY_URL } from '../lib/config.js';
import { isDuplicateUpdate } from '../lib/dedupe.js';
import { writeLog } from '../lib/log.js';
import { notifyAliasChange, notifyMemberJoined } from '../lib/notify.js';
import { checkActionRateLimit } from '../lib/ratelimit.js';
import {
  createAlias,
  deleteAlias,
  getMemberAliasLabel,
  listActiveBuildingAliases,
  listHouseholdAliases,
  updateAliasLabel,
} from '../lib/store/aliases.js';
import { issueDelegatedInvitation } from '../lib/store/invitations.js';
import { setMemberLanguage } from '../lib/store/members.js';
import {
  clearAwaiting,
  clearPendingInvitation,
  getAwaiting,
  savePendingInvitation,
} from '../lib/store/onboarding.js';
import {
  clearPickupTimes,
  getPickupInfo,
  removePickupNote,
  setPickupNote,
  setPickupTimes,
} from '../lib/store/pickup.js';
import { redeemPendingInvitation, validateInvitation } from '../lib/store/redemption.js';
import { saveSearchResults } from '../lib/store/searchContext.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
}

async function sendReply(reply, event, fields, ctx) {
  const payload = { chat_id: reply.chatId, text: reply.text };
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
  return sendReply({
    chatId,
    ...mainMenuScreen(member.language, aliasLabel),
  }, event, { chat_type: chatType, language: member.language }, ctx);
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

    await savePendingInvitation(start.telegramUserId, {
      tokenDigest: pending.tokenDigest,
      householdId: pending.householdId,
      buildingId: pending.buildingId,
      apartmentId: pending.apartmentId,
      addressLabel: pending.addressLabel,
      language: start.language,
    });
    return sendReply({
      chatId: start.chatId,
      ...consentScreen(start.language, PRIVACY_POLICY_URL),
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

async function botUsername() {
  const me = await api.getMe();
  if (typeof me?.username !== 'string') {
    throw new Error('Missing bot username');
  }
  return me.username;
}

async function handleInvite(command, chatType, ctx) {
  const fields = {
    chat_type: chatType,
    language: command.language,
  };
  const sendInviteFailed = (language) => sendReply({
    chatId: command.chatId,
    language,
    text: translate(language, 'invite_failed', translations),
  }, 'invite_failed', { ...fields, language }, ctx);

  try {
    const auth = await requireMember(command.telegramUserId);
    const member = auth.ok ? auth.member : null;
    if (!member) {
      writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
      return null;
    }

    const language = member.language;
    fields.language = language;
    const username = await botUsername();
    const issued = await issueDelegatedInvitation({ member, now: new Date() });
    if (!issued.ok) {
      writeLog('invite_failed', { ...fields, outcome: 'rejected' });
      return sendInviteFailed(language);
    }

    const link = buildDeepLink(username, issued.token);
    return sendReply({
      chatId: command.chatId,
      ...inviteScreen(language, link),
    }, 'invite', fields, ctx);
  } catch (error) {
    writeLog('invite_failed', {
      ...fields,
      outcome: 'failed',
      error_name: errorName(error),
    });
    return sendInviteFailed(fields.language);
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

async function handleAlias(command, chatType, ctx) {
  const fields = { chat_type: chatType };
  try {
    const auth = await requireMember(command.telegramUserId);
    const member = auth.ok ? auth.member : null;
    if (!member) {
      writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
      return null;
    }

    const language = member.language;
    fields.language = language;
    let text;
    let event = 'alias';
    let notification = null;

    if (command.kind === 'list') {
      const aliases = await listHouseholdAliases(member.householdId);
      text = formatAliasList(language, aliases);
      if (aliases.length === 0) {
        text = `${text}\n\n${translate(language, 'alias_usage')}`;
      }
      event = 'alias_list';
    } else if (command.kind === 'usage') {
      text = translate(language, 'alias_usage');
      event = 'alias_usage';
    } else if (command.kind === 'invalid') {
      text = translate(language, 'alias_invalid');
      event = 'alias_invalid';
    } else if (command.kind === 'add') {
      const created = await createAlias({
        householdId: member.householdId,
        displayLabel: command.label,
        normalizedSearchLabel: normalizeAliasLabel(command.label),
      });
      text = translate(language, 'alias_added', translations, {
        id: created.id,
        label: created.displayLabel,
      });
      event = 'alias_added';
      notification = { key: 'alias_notify_added', params: { label: created.displayLabel } };
    } else if (command.kind === 'edit') {
      const updated = await updateAliasLabel({
        householdId: member.householdId,
        aliasId: command.id,
        displayLabel: command.label,
        normalizedSearchLabel: normalizeAliasLabel(command.label),
      });
      if (!updated) {
        text = translate(language, 'alias_not_found');
        event = 'alias_not_found';
      } else {
        text = translate(language, 'alias_updated', translations, {
          id: updated.id,
          label: updated.displayLabel,
        });
        event = 'alias_updated';
        notification = { key: 'alias_notify_updated', params: { label: updated.displayLabel } };
      }
    } else if (command.kind === 'remove') {
      const result = await deleteAlias({
        householdId: member.householdId,
        aliasId: command.id,
      });
      if (result.kind === 'member_alias') {
        text = translate(language, 'alias_member_protected');
        event = 'alias_member_protected';
      } else if (result.kind !== 'removed') {
        text = translate(language, 'alias_not_found');
        event = 'alias_not_found';
      } else {
        const removed = result.alias;
        text = translate(language, 'alias_removed', translations, {
          id: removed.id,
          label: removed.displayLabel,
        });
        event = 'alias_removed';
        notification = { key: 'alias_notify_removed', params: { label: removed.displayLabel } };
      }
    } else {
      text = translate(language, 'alias_usage');
      event = 'alias_usage';
    }

    const reply = await sendReply({
      chatId: command.chatId,
      language,
      text,
    }, event, fields, ctx);
    if (notification) await notifyAliasChange(member, ctx, notification.key, notification.params);
    return reply;
  } catch (error) {
    writeLog('message_ignored', {
      chat_type: chatType,
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}

async function handlePickup(command, chatType, ctx) {
  const fields = { chat_type: chatType };
  try {
    const auth = await requireMember(command.telegramUserId);
    const member = auth.ok ? auth.member : null;
    if (!member) {
      writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
      return null;
    }

    const language = member.language;
    fields.language = language;
    let text;
    let event;

    if (command.kind === 'show') {
      const info = await getPickupInfo(member.householdId);
      text = `${formatPickupInfo(language, info)}\n\n${translate(language, 'pickup_usage')}`;
      event = 'pickup_shown';
    } else if (command.kind === 'clear_times') {
      await clearPickupTimes(member.householdId);
      text = translate(language, 'pickup_times_cleared');
      event = 'pickup_times_cleared';
    } else if (command.kind === 'set_times') {
      await setPickupTimes({
        householdId: member.householdId,
        timesText: command.text,
        now: new Date(),
      });
      text = translate(language, 'pickup_times_set');
      event = 'pickup_times_set';
    } else if (command.kind === 'clear_note') {
      await removePickupNote(member.householdId);
      text = translate(language, 'pickup_note_removed');
      event = 'pickup_note_removed';
    } else if (command.kind === 'set_note') {
      await setPickupNote({
        householdId: member.householdId,
        noteText: command.text,
        now: new Date(),
      });
      text = translate(language, 'pickup_note_set');
      event = 'pickup_note_set';
    } else {
      text = translate(language, 'pickup_invalid');
      event = 'pickup_invalid';
    }

    return sendReply({
      chatId: command.chatId,
      language,
      text,
    }, event, fields, ctx);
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

      const reply = await sendReply({
        chatId,
        ...flatConfirmScreen(language, awaiting.addressLabel),
      }, 'flat_confirm', {
        chat_type: chatType,
        language,
      }, ctx);
      if (result.created) {
        await notifyMemberJoined(awaiting.householdId, result.memberId, ctx);
      }
      return reply;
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

      await clearPromptKeyboard(awaiting, ctx);
      const label = validation.value;
      const normalizedSearchLabel = normalizeAliasLabel(label);

      if (awaiting.state === 'hh_add') {
        const created = await createAlias({
          householdId: member.householdId,
          displayLabel: label,
          normalizedSearchLabel,
        });
        await clearAwaiting(telegramUserId);
        return sendHouseholdUpdated({
          chatId,
          member,
          language,
          chatType,
          ctx,
          notificationKey: 'alias_notify_added',
          label: created.displayLabel,
        });
      }

      const updated = await updateAliasLabel({
        householdId: member.householdId,
        aliasId: awaiting.aliasId,
        displayLabel: label,
        normalizedSearchLabel,
      });
      await clearAwaiting(telegramUserId);
      if (!updated) {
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
        label: updated.displayLabel,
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

      await clearPromptKeyboard(awaiting, ctx);
      const activeAliases = await listActiveBuildingAliases({
        buildingId: member.buildingId,
        excludeHouseholdId: member.householdId,
      });
      const matches = matchAliases(activeAliases, validation.value, { limit: 5 });
      await saveSearchResults(telegramUserId, matches);
      await clearAwaiting(telegramUserId);
      return sendReply({
        chatId,
        ...searchResultsScreen(language, validation.value, matches),
      }, 'search_results', {
        chat_type: chatType,
        language,
      }, ctx);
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

export default async function handleMessage(message, ctx = {}) {
  const chatType = typeof message?.chat?.type === 'string' ? message.chat.type : 'unknown';
  if (ctx?.update?.update_id !== undefined && await isDuplicateUpdate(ctx.update.update_id)) {
    writeLog('update_duplicate', { chat_type: chatType, outcome: 'ignored' });
    return null;
  }
  const start = parseStartMessage(message);
  if (start) return handleStart(start, chatType, ctx);

  const menu = parseMenuCommand(message);
  if (menu) {
    return showMainMenu(menu.chatId, menu.telegramUserId, menu.language, chatType, ctx, 'menu');
  }

  const cancel = parseCancelCommand(message);
  if (cancel) {
    return showMainMenu(cancel.chatId, cancel.telegramUserId, cancel.language, chatType, ctx, 'cancel');
  }

  const languageCommand = parseLanguageCommand(message);
  if (languageCommand) {
    return handleLanguage(languageCommand, chatType, ctx);
  }

  const inviteCommand = parseInviteCommand(message);
  if (inviteCommand) {
    return handleInvite(inviteCommand, chatType, ctx);
  }

  const aliasCommand = parseAliasCommand(message);
  if (aliasCommand) {
    return handleAlias(aliasCommand, chatType, ctx);
  }

  const pickupCommand = parsePickupCommand(message);
  if (pickupCommand) {
    return handlePickup(pickupCommand, chatType, ctx);
  }

  return handleFreeText(message, chatType, ctx);
}
