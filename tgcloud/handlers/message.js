import { api } from 'sdk';

import { getStartReply } from '../lib/domain/start.js';
import { writeLog } from '../lib/log.js';

export default async function handleMessage(message, ctx = {}) {
  const chatType = typeof message?.chat?.type === 'string' ? message.chat.type : 'unknown';
  const reply = getStartReply(message);

  if (!reply) {
    writeLog('message_ignored', { chat_type: chatType, outcome: 'ignored' });
    return null;
  }

  const payload = { chat_id: reply.chatId, text: reply.text };
  const fields = { chat_type: chatType, language: reply.language };

  if (!ctx?.update) {
    writeLog('welcome_previewed', { ...fields, outcome: 'preview' });
    return payload;
  }

  try {
    await api.sendMessage(payload);
    writeLog('welcome_sent', { ...fields, outcome: 'sent' });
    return payload;
  } catch (error) {
    writeLog('welcome_failed', {
      ...fields,
      outcome: 'failed',
      error_name: typeof error?.name === 'string' ? error.name : 'Error',
    });
    return null;
  }
}
