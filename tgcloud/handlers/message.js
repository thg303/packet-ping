import { api } from 'sdk';

import { parseLanguageCommand } from '../lib/domain/language.js';
import { isValidInvitationToken } from '../lib/domain/redemption.js';
import { getStartReply, parseStartMessage } from '../lib/domain/start.js';
import { translate } from '../lib/domain/i18n.js';
import { writeLog } from '../lib/log.js';
import { redeemInvitation } from '../lib/store/redemption.js';
import { findActiveMember, setMemberLanguage } from '../lib/store/members.js';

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
    text: translate(start.language, redeemed ? 'joined' : 'invitation_invalid'),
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

  writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
  return null;
}
