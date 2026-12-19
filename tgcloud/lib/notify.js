import { api } from 'sdk';

import { translate, translations } from './domain/i18n.js';
import { packageNotificationScreen } from './domain/screens.js';
import { writeLog } from './log.js';
import { findOtherActiveMembers } from './store/members.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
}

export async function notifyPackageWaiting({
  members,
  personName,
  holderName,
  holderFlat,
  packageId,
  ctx,
}) {
  if (!ctx?.update) return;

  for (const member of members) {
    const fields = { chat_type: 'private', language: member.language };
    const screen = packageNotificationScreen(member.language, {
      personName,
      holderName,
      holderFlat,
      packageId,
    });
    try {
      await api.sendMessage({
        chat_id: member.privateChatId,
        text: screen.text,
        reply_markup: screen.reply_markup,
      });
      writeLog('package_notify', { ...fields, outcome: 'sent' });
    } catch (error) {
      writeLog('package_notify', {
        ...fields,
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
  }
}

export async function notifyPackageCancelled(members, ctx) {
  if (!ctx?.update) return;

  for (const member of members) {
    const fields = { chat_type: 'private', language: member.language };
    try {
      await api.sendMessage({
        chat_id: member.privateChatId,
        text: translate(member.language, 'package_cancelled_text', translations),
      });
      writeLog('package_cancelled_notify', { ...fields, outcome: 'sent' });
    } catch (error) {
      writeLog('package_cancelled_notify', {
        ...fields,
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
  }
}

export async function notifyMemberJoined(householdId, memberId, ctx) {
  if (!ctx?.update) return;

  let others;
  try {
    others = await findOtherActiveMembers(householdId, memberId);
  } catch (error) {
    writeLog('member_joined_notify', {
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
        text: translate(other.language, 'member_joined_notify', translations),
      });
      writeLog('member_joined_notify', { ...fields, outcome: 'sent' });
    } catch (error) {
      writeLog('member_joined_notify', {
        ...fields,
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
  }
}

export async function notifyAliasChange(member, ctx, key, params) {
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
