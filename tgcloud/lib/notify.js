import { api } from 'sdk';

import { canNotifyMember } from './domain/auth.js';
import {
  HTML_PARSE_MODE,
  translateHtml,
  translations,
} from './domain/i18n.js';
import { deliverNotifications } from './domain/notifications.js';
import { packageNotificationScreen } from './domain/screens.js';
import { writeLog } from './log.js';
import { findNotifiableMember, findOtherActiveMembers } from './store/members.js';
import { addPendingNotice, takePendingNotices } from './store/notices.js';
import { setPlanFileId } from './store/plans.js';
import { sendPlanPhoto } from './telegram.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
}

function visibleLength(html) {
  return String(html).replace(/<\/?[a-z][^>]*>/gi, '').length;
}

async function isStillNotifiable(member) {
  const fresh = await findNotifiableMember(member);
  return canNotifyMember({ member: fresh, householdId: member.householdId });
}

function notifyOutcomeLogger(event) {
  return (member, result) => {
    const fields = {
      chat_type: 'private',
      language: member.language,
      outcome: result.outcome,
    };
    if (result.error) fields.error_name = errorName(result.error);
    writeLog(event, fields);
  };
}

export async function notifyPackageWaiting({
  members,
  personName,
  holderName,
  holderFlat,
  holderTimes = null,
  holderNote = null,
  packageId,
  plan = null,
  ctx,
}) {
  if (!ctx?.update) return [];
  const planState = plan ? { ...plan } : null;
  return deliverNotifications({
    recipients: members,
    isEligible: isStillNotifiable,
    send: async (member) => {
      const screen = packageNotificationScreen(member.language, {
        personName,
        holderName,
        holderFlat,
        holderTimes,
        holderNote,
        packageId,
      });
      if (planState && visibleLength(screen.text) <= 1024) {
        try {
          const sent = await sendPlanPhoto({
            chatId: member.privateChatId,
            blob: planState.blob,
            fileId: planState.fileId,
            caption: screen.text,
            parseMode: HTML_PARSE_MODE,
            replyMarkup: screen.reply_markup,
          });
          if (!sent.ok) throw new Error('PLAN_UNAVAILABLE');
          if (sent.cacheFileId && sent.cacheFileId !== planState.fileId) {
            planState.fileId = sent.cacheFileId;
            try {
              await setPlanFileId({
                apartmentId: planState.apartmentId,
                fileId: sent.cacheFileId,
              });
            } catch (error) {
              writeLog('package_plan', {
                chat_type: 'private',
                language: member.language,
                outcome: 'failed',
                error_name: errorName(error),
              });
            }
          }
          return;
        } catch (error) {
          writeLog('package_notify_photo', {
            chat_type: 'private',
            language: member.language,
            outcome: 'failed',
            error_name: errorName(error),
          });
        }
      }
      const fallback = planState
        ? packageNotificationScreen(member.language, {
          personName,
          holderName,
          holderFlat,
          holderTimes,
          holderNote,
          packageId,
          planPackageId: packageId,
        })
        : screen;
      await api.sendMessage({
        chat_id: member.privateChatId,
        text: fallback.text,
        parse_mode: HTML_PARSE_MODE,
        reply_markup: fallback.reply_markup,
      });
    },
    onOutcome: notifyOutcomeLogger('package_notify'),
  });
}

async function sendStatusNotice(member, text) {
  const sent = await api.sendMessage({
    chat_id: member.privateChatId,
    text,
    parse_mode: HTML_PARSE_MODE,
  });
  if (!Number.isSafeInteger(sent?.message_id)
    || !Number.isSafeInteger(member.telegramUserId)
    || !Number.isSafeInteger(member.privateChatId)) return;
  try {
    await addPendingNotice(member.telegramUserId, {
      chatId: member.privateChatId,
      messageId: sent.message_id,
    });
  } catch (error) {
    writeLog('notice_record', {
      chat_type: 'private',
      language: member.language,
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
}

export async function clearPendingNotices(telegramUserId, ctx) {
  if (!ctx?.update) return;
  let messages;
  try {
    messages = await takePendingNotices(telegramUserId);
  } catch (error) {
    writeLog('notice_delete', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
    return;
  }
  for (const message of messages) {
    try {
      await api.deleteMessage({
        chat_id: message.chatId,
        message_id: message.messageId,
      });
    } catch (error) {
      writeLog('notice_delete', {
        chat_type: 'private',
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
  }
}

export async function notifyPackagePickedUp(members, personName, ctx) {
  if (!ctx?.update) return [];
  return deliverNotifications({
    recipients: members,
    isEligible: isStillNotifiable,
    send: async (member) => {
      await sendStatusNotice(
        member,
        translateHtml(member.language, 'package_picked_up_notify', translations, {
          person_name: personName,
        }),
      );
    },
    onOutcome: notifyOutcomeLogger('package_picked_up_notify'),
  });
}

export async function notifyPackageCancelledMembers(members) {
  return deliverNotifications({
    recipients: members,
    isEligible: isStillNotifiable,
    send: async (member) => {
      await sendStatusNotice(
        member,
        translateHtml(member.language, 'package_cancelled_text', translations),
      );
    },
    onOutcome: notifyOutcomeLogger('package_cancelled_notify'),
  });
}

export async function notifyPackageCancelled(members, ctx) {
  if (!ctx?.update) return [];
  return notifyPackageCancelledMembers(members);
}

export async function notifyMembersWithKey({
  members,
  key,
  params,
  event = 'member_notify',
}) {
  return deliverNotifications({
    recipients: members,
    isEligible: isStillNotifiable,
    send: async (member) => {
      await sendStatusNotice(
        member,
        translateHtml(member.language, key, translations, params),
      );
    },
    onOutcome: notifyOutcomeLogger(event),
  });
}

export async function notifyMemberJoined(householdId, memberId, ctx) {
  if (!ctx?.update) return [];
  let others;
  try {
    others = await findOtherActiveMembers(householdId, memberId);
  } catch (error) {
    writeLog('member_joined_notify', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
    return [];
  }

  return deliverNotifications({
    recipients: others,
    isEligible: isStillNotifiable,
    send: async (other) => {
      await sendStatusNotice(
        other,
        translateHtml(other.language, 'member_joined_notify', translations),
      );
    },
    onOutcome: notifyOutcomeLogger('member_joined_notify'),
  });
}

export async function notifyAliasChange(member, ctx, key, params) {
  if (!ctx?.update) return [];
  let others;
  try {
    others = await findOtherActiveMembers(member.householdId, member.id);
  } catch (error) {
    writeLog('alias_notify', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
    return [];
  }

  return notifyMembersWithKey({
    members: others,
    key,
    params,
    event: 'alias_notify',
  });
}
