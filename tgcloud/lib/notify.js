import { api } from 'sdk';

import { translate, translations } from './domain/i18n.js';
import { writeLog } from './log.js';
import { findOtherActiveMembers } from './store/members.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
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
