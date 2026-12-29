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
import {
  addPackageNotification,
  clearPackageNotifications,
  listPackageNotifications,
} from './store/packageNotifications.js';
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

async function trackPackageNotification({ packageId, member, messageId }) {
  try {
    await addPackageNotification({
      packageId,
      chatId: member.privateChatId,
      messageId,
    });
  } catch (error) {
    writeLog('package_notification_track', {
      chat_type: 'private',
      language: member.language,
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
}

export async function removeWaitingPackageNotifications(packageId, {
  ctx,
  exclude = null,
} = {}) {
  if (ctx !== undefined && !ctx?.update) {
    return { attempted: 0, deleted: 0, failed: 0 };
  }
  let rows;
  try {
    rows = await listPackageNotifications(packageId);
  } catch (error) {
    writeLog('package_notification_delete', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
    return { attempted: 0, deleted: 0, failed: 0 };
  }
  let deleted = 0;
  let failed = 0;
  for (const row of rows) {
    if (exclude && exclude.chatId === row.chatId && exclude.messageId === row.messageId) {
      continue;
    }
    try {
      await api.deleteMessage({
        chat_id: row.chatId,
        message_id: row.messageId,
      });
      deleted += 1;
    } catch (error) {
      failed += 1;
      writeLog('package_notification_delete', {
        chat_type: 'private',
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
  }
  try {
    await clearPackageNotifications(packageId);
  } catch (error) {
    writeLog('package_notification_clear', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
  return { attempted: rows.length, deleted, failed };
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
          await trackPackageNotification({
            packageId,
            member,
            messageId: sent.messageId,
          });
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
      const sent = await api.sendMessage({
        chat_id: member.privateChatId,
        text: fallback.text,
        parse_mode: HTML_PARSE_MODE,
        reply_markup: fallback.reply_markup,
      });
      await trackPackageNotification({
        packageId,
        member,
        messageId: sent?.message_id,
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

export async function notifyPackageNoLongerWaiting(members, ctx) {
  if (!ctx?.update) return [];
  return deliverNotifications({
    recipients: members,
    isEligible: isStillNotifiable,
    send: async (member) => {
      await sendStatusNotice(
        member,
        translateHtml(member.language, 'package_no_longer_waiting_text', translations),
      );
    },
    onOutcome: notifyOutcomeLogger('package_no_longer_waiting_notify'),
  });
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
