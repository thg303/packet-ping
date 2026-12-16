import { api } from 'sdk';

import {
  ALIAS_VISIBILITY_PUBLISHED,
  ALIAS_VISIBILITY_UNPUBLISHED,
  formatAliasList,
  parseAliasCommand,
} from '../lib/domain/aliases.js';
import { translate, translations } from '../lib/domain/i18n.js';
import { parseLanguageCommand } from '../lib/domain/language.js';
import { normalizeAliasLabel } from '../lib/domain/normalize.js';
import { parsePickupCommand } from '../lib/domain/pickup.js';
import { isValidInvitationToken } from '../lib/domain/redemption.js';
import { getStartReply, parseStartMessage } from '../lib/domain/start.js';
import { writeLog } from '../lib/log.js';
import {
  createAlias,
  deleteAlias,
  listHouseholdAliases,
  updateAliasLabel,
  updateAliasVisibility,
} from '../lib/store/aliases.js';
import { findActiveMember, findOtherActiveMembers, setMemberLanguage } from '../lib/store/members.js';
import {
  clearPickupAvailability,
  getPickupAvailability,
  setPickupAvailability,
} from '../lib/store/pickup.js';
import { redeemInvitation } from '../lib/store/redemption.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
}

async function sendReply(reply, event, fields, ctx) {
  const payload = { chat_id: reply.chatId, text: reply.text };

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

async function notifyOtherMembers(member, ctx, key, params) {
  if (!ctx?.update) return;

  let others;
  try {
    others = await findOtherActiveMembers(member.householdId, member.id);
  } catch (error) {
    writeLog('alias_notify', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
    return;
  }

  for (const other of others) {
    const fields = { chat_type: 'private', language: other.language };
    try {
      await api.sendMessage({
        chat_id: other.privateChatId,
        text: translate(other.language, key, translations, params),
      });
      writeLog('alias_notify', { ...fields, outcome: 'sent' });
    } catch (error) {
      writeLog('alias_notify', {
        ...fields,
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
  }
}

async function handleRedemption(start, chatType, ctx) {
  const fields = { chat_type: chatType, language: start.language };
  let redeemed = false;

  if (isValidInvitationToken(start.token)) {
    try {
      const result = await redeemInvitation({
        token: start.token,
        telegramUserId: start.telegramUserId,
        privateChatId: start.chatId,
        language: start.language,
        now: new Date(),
      });
      redeemed = result.ok;
    } catch (error) {
      writeLog('redemption_failed', {
        ...fields,
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
  }

  const reply = {
    chatId: start.chatId,
    language: start.language,
    text: redeemed
      ? `${translate(start.language, 'joined')}\n\n${translate(start.language, 'onboarding')}`
      : translate(start.language, 'invitation_invalid'),
  };
  return sendReply(reply, redeemed ? 'redemption' : 'redemption_rejected', fields, ctx);
}

async function handleLanguage(command, chatType, ctx) {
  try {
    const member = await findActiveMember(command.telegramUserId);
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
    const member = await findActiveMember(command.telegramUserId);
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
      const removed = await deleteAlias({
        householdId: member.householdId,
        aliasId: command.id,
      });
      if (!removed) {
        text = translate(language, 'alias_not_found');
        event = 'alias_not_found';
      } else {
        text = translate(language, 'alias_removed', translations, {
          id: removed.id,
          label: removed.displayLabel,
        });
        event = 'alias_removed';
        notification = { key: 'alias_notify_removed', params: { label: removed.displayLabel } };
      }
    } else if (command.kind === 'publish' || command.kind === 'unpublish') {
      const published = command.kind === 'publish';
      const result = await updateAliasVisibility({
        householdId: member.householdId,
        aliasId: command.id,
        visibility: published ? ALIAS_VISIBILITY_PUBLISHED : ALIAS_VISIBILITY_UNPUBLISHED,
      });
      if (!result) {
        text = translate(language, 'alias_not_found');
        event = 'alias_not_found';
      } else {
        const updated = result.alias;
        text = translate(language, published ? 'alias_published' : 'alias_unpublished', translations, {
          id: updated.id,
          label: updated.displayLabel,
        });
        event = published ? 'alias_published' : 'alias_unpublished';
        if (result.changed) {
          notification = {
            key: published ? 'alias_notify_published' : 'alias_notify_unpublished',
            params: { label: updated.displayLabel },
          };
        }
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
    if (notification) await notifyOtherMembers(member, ctx, notification.key, notification.params);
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
    const member = await findActiveMember(command.telegramUserId);
    if (!member) {
      writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
      return null;
    }

    const language = member.language;
    fields.language = language;
    let text;
    let event;

    if (command.kind === 'show') {
      const availability = await getPickupAvailability(member.householdId);
      const status = availability
        ? translate(language, 'pickup_current', translations, { text: availability })
        : translate(language, 'pickup_unset');
      text = `${status}\n\n${translate(language, 'pickup_usage')}`;
      event = 'pickup_shown';
    } else if (command.kind === 'clear') {
      await clearPickupAvailability(member.householdId);
      text = translate(language, 'pickup_cleared');
      event = 'pickup_cleared';
    } else if (command.kind === 'set') {
      await setPickupAvailability({
        householdId: member.householdId,
        availabilityText: command.text,
        now: new Date(),
      });
      text = translate(language, 'pickup_set');
      event = 'pickup_set';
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

export default async function handleMessage(message, ctx = {}) {
  const chatType = typeof message?.chat?.type === 'string' ? message.chat.type : 'unknown';
  const start = parseStartMessage(message);

  if (start?.kind === 'welcome') {
    const reply = getStartReply(message);
    if (reply) {
      return sendReply(reply, 'welcome', { chat_type: chatType, language: reply.language }, ctx);
    }
  }

  if (start?.kind === 'redeem') {
    return handleRedemption(start, chatType, ctx);
  }

  const languageCommand = parseLanguageCommand(message);
  if (languageCommand) {
    return handleLanguage(languageCommand, chatType, ctx);
  }

  const aliasCommand = parseAliasCommand(message);
  if (aliasCommand) {
    return handleAlias(aliasCommand, chatType, ctx);
  }

  const pickupCommand = parsePickupCommand(message);
  if (pickupCommand) {
    return handlePickup(pickupCommand, chatType, ctx);
  }

  writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
  return null;
}
