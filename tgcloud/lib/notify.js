import { api } from 'sdk';

import { canNotifyMember } from './domain/auth.js';
import { translate, translations } from './domain/i18n.js';
import { deliverNotifications } from './domain/notifications.js';
import { packageNotificationScreen } from './domain/screens.js';
import { writeLog } from './log.js';
import { findNotifiableMember, findOtherActiveMembers } from './store/members.js';
import { setPlanFileId } from './store/plans.js';
import { sendPlanPhoto } from './telegram.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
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
      if (planState && screen.text.length <= 1024) {
        try {
          const sent = await sendPlanPhoto({
            chatId: member.privateChatId,
            blob: planState.blob,
            fileId: planState.fileId,
            caption: screen.text,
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
        reply_markup: fallback.reply_markup,
      });
    },
    onOutcome: notifyOutcomeLogger('package_notify'),
  });
}

export async function notifyPackagePickedUp(members, personName, ctx) {
  if (!ctx?.update) return [];
  return deliverNotifications({
    recipients: members,
    isEligible: isStillNotifiable,
    send: async (member) => {
      await api.sendMessage({
        chat_id: member.privateChatId,
        text: translate(member.language, 'package_picked_up_notify', translations, {
          person_name: personName,
        }),
      });
    },
    onOutcome: notifyOutcomeLogger('package_picked_up_notify'),
  });
}

export async function notifyPackageCancelledMembers(members) {
  return deliverNotifications({
    recipients: members,
    isEligible: isStillNotifiable,
    send: async (member) => {
      await api.sendMessage({
        chat_id: member.privateChatId,
        text: translate(member.language, 'package_cancelled_text', translations),
      });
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
      await api.sendMessage({
        chat_id: member.privateChatId,
        text: translate(member.language, key, translations, params),
      });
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
      await api.sendMessage({
        chat_id: other.privateChatId,
        text: translate(other.language, 'member_joined_notify', translations),
      });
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
