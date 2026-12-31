import { api } from 'sdk';

import { handleAdminCallback } from '../lib/adminFlow.js';
import { requireMember } from '../lib/auth.js';
import { CONSENT_POLICY_VERSION } from '../lib/config.js';
import { isDuplicateUpdate } from '../lib/dedupe.js';
import { addressLabelFor } from '../lib/domain/address-label.js';
import { canRemoveAlias } from '../lib/domain/aliases.js';
import { parseCallbackData } from '../lib/domain/callbacks.js';
import { formatHistoryTime, formatReceivedTime } from '../lib/domain/format.js';
import {
  HTML_PARSE_MODE,
  htmlText,
  resolveLanguage,
  translate,
  translations,
} from '../lib/domain/i18n.js';
import { buildDeepLink } from '../lib/domain/invitations.js';
import {
  accountDeleteConfirmScreen,
  accountDeletedScreen,
  accountScreen,
  helpScreen,
  historyMenuScreen,
  historyScreen,
  heldPackagesScreen,
  cancelPackageConfirmScreen,
  holderPackageCancelledScreen,
  recipientUpdatedScreen,
  householdAddScreen,
  householdEditScreen,
  householdRemoveScreen,
  householdRenameScreen,
  householdScreen,
  invitationInvalidScreen,
  inviteForwardScreen,
  inviteScreen,
  isMineScreenText,
  legalScreen,
  mainMenuScreen,
  mineScreen,
  packagesHubScreen,
  nameScreen,
  packageMarkedScreen,
  packageMarkedToastText,
  pickupNoteEditScreen,
  pickupScreen,
  pickupTimesEditScreen,
  receivedScreen,
  sentScreen,
  supportClosedScreen,
  supportPromptScreen,
  supportThreadScreen,
  supportUnavailableScreen,
} from '../lib/domain/screens.js';
import {
  SUPPORT_PAGE_SIZE,
  supportMessageItem,
  supportRequestItem,
} from '../lib/domain/support.js';
import { writeLog } from '../lib/log.js';
import {
  clearPendingNotices,
  notifyAliasChange,
  notifyPackageCancelled,
  notifyPackageNoLongerWaiting,
  notifyPackagePickedUp,
  notifyPackageWaiting,
  removeWaitingPackageNotifications,
} from '../lib/notify.js';
import { checkActionRateLimit } from '../lib/ratelimit.js';
import { deleteMemberAccount } from '../lib/store/account.js';
import { clearAdminState } from '../lib/store/adminState.js';
import {
  deleteAlias,
  getMemberAliasLabel,
  listHouseholdAliases,
} from '../lib/store/aliases.js';
import { recordConsent } from '../lib/store/consents.js';
import { getHouseholdFlat } from '../lib/store/households.js';
import { issueDelegatedInvitation } from '../lib/store/invitations.js';
import {
  findActiveUnpausedMembers,
  setMemberNotificationsPaused,
} from '../lib/store/members.js';
import {
  cancelWaitingPackage,
  createPackage,
  findPackageRecipientMembers,
  getHeldWaitingPackage,
  getHoldingContext,
  listHeldWaitingPackages,
  listPackageHistory,
  listWaitingPackagesForHousehold,
  markPackagePickedUp,
  reassignWaitingPackage,
  resolveRecipientAlias,
} from '../lib/store/packages.js';
import { getPickupInfo, removePickupNote } from '../lib/store/pickup.js';
import { getPrivacyPolicyUrl } from '../lib/store/policySettings.js';
import {
  closeSupportThread,
  closeSupportThreadsForMember,
  getSupportThread,
  listSupportMessages,
  listSupportThreadsForMember,
} from '../lib/store/support.js';
import { getSupportGroupChatId } from '../lib/store/supportSettings.js';
import {
  clearSupportGroupTicketKeyboard,
  handleSupportGroupCloseCallback,
} from '../lib/supportFlow.js';
import {
  getHoldingPlanForHousehold,
  getPlanForPackage,
  setPlanFileId,
} from '../lib/store/plans.js';
import {
  clearSearchContext,
  clearSearchResults,
  getSearchContext,
} from '../lib/store/searchContext.js';
import { sendPlanPhoto } from '../lib/telegram.js';
import {
  clearAwaiting,
  clearPendingInvitation,
  getPendingInvitation,
  setAwaiting,
} from '../lib/store/onboarding.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
}

async function answerCallback(query, ctx, fields, text = null) {
  if (!ctx?.update) {
    writeLog('callback_answered_previewed', { ...fields, outcome: 'preview' });
    return;
  }
  try {
    const payload = { callback_query_id: query.id };
    if (text) payload.text = text.slice(0, 200);
    await api.answerCallbackQuery(payload);
    writeLog('callback_answered', { ...fields, outcome: 'answered' });
  } catch (error) {
    writeLog('callback_answer_failed', {
      ...fields,
      outcome: 'failed',
      error_name: errorName(error),
    });
  }
}

async function editScreen(query, ctx, screen, event, fields) {
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  const payload = {
    chat_id: chatId,
    message_id: messageId,
    text: screen.text,
    parse_mode: HTML_PARSE_MODE,
    reply_markup: screen.reply_markup ?? { inline_keyboard: [] },
  };

  if (!ctx?.update) {
    writeLog(`${event}_previewed`, { ...fields, outcome: 'preview' });
    return payload;
  }

  try {
    await api.editMessageText(payload);
    writeLog(`${event}_sent`, { ...fields, outcome: 'edited' });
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

async function editPhotoCaption(query, ctx, screen, event, fields) {
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  const payload = {
    chat_id: chatId,
    message_id: messageId,
    caption: screen.text,
    parse_mode: HTML_PARSE_MODE,
    reply_markup: screen.reply_markup ?? { inline_keyboard: [] },
  };

  if (!ctx?.update) {
    writeLog(`${event}_previewed`, { ...fields, outcome: 'preview' });
    return payload;
  }

  try {
    await api.editMessageCaption(payload);
    writeLog(`${event}_sent`, { ...fields, outcome: 'edited' });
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

async function deleteMessage(query, ctx, event, fields) {
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  const payload = { chat_id: chatId, message_id: messageId };

  if (!ctx?.update) {
    writeLog(`${event}_previewed`, { ...fields, outcome: 'preview' });
    return payload;
  }

  try {
    await api.deleteMessage(payload);
    writeLog(`${event}_deleted`, { ...fields, outcome: 'deleted' });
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

async function sendScreenMessage(query, ctx, screen, event, fields) {
  const payload = {
    chat_id: query.message?.chat?.id,
    text: screen.text,
    parse_mode: HTML_PARSE_MODE,
  };
  if (screen.reply_markup) payload.reply_markup = screen.reply_markup;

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

async function handleOnboardingNameBack(query, ctx, telegramUserId, fallbackLanguage, fields) {
  const auth = await requireMember(telegramUserId);
  if (!auth.ok) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }
  const member = auth.member;
  const language = member.language;
  const memberFields = { ...fields, language };
  await setAwaiting(telegramUserId, { state: 'onboarding_name' });
  const screen = nameScreen(language);
  const photoMessage = Array.isArray(query.message?.photo) && query.message.photo.length > 0;
  if (photoMessage) {
    await deleteMessage(query, ctx, 'onboarding_name_back', memberFields);
    return sendScreenMessage(query, ctx, screen, 'name', memberFields);
  }
  return editScreen(query, ctx, screen, 'name', memberFields);
}

async function showMemberMenu(query, ctx, member, fallbackLanguage, fields) {
  if (!member) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }
  const aliasLabel = await getMemberAliasLabel(member.id, member.householdId);
  const flat = await getHouseholdFlat(member.householdId);
  const screen = mainMenuScreen(member.language, aliasLabel, flat);
  const memberFields = {
    ...fields,
    language: member.language,
  };
  const photoMessage = Array.isArray(query.message?.photo) && query.message.photo.length > 0;
  if (photoMessage) {
    await deleteMessage(query, ctx, 'flat_confirm_replace', memberFields);
    return sendScreenMessage(query, ctx, screen, 'menu', memberFields);
  }
  return editScreen(query, ctx, screen, 'menu', memberFields);
}

async function editHouseholdScreen(query, ctx, member, fields) {
  const aliases = await listHouseholdAliases(member.householdId);
  return editScreen(query, ctx, householdScreen(member.language, aliases, member.id), 'household', {
    ...fields,
    language: member.language,
  });
}

async function handleHouseholdCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields) {
  const auth = await requireMember(telegramUserId);
  if (!auth.ok) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }
  const member = auth.member;

  const language = member.language;
  const memberFields = { ...fields, language };
  const prompt = {
    promptChatId: query.message.chat.id,
    promptMessageId: query.message.message_id,
  };

  if (parsed.key === 'hh:open') {
    return editHouseholdScreen(query, ctx, member, memberFields);
  }

  if (parsed.key === 'hh:add') {
    await setAwaiting(telegramUserId, { state: 'hh_add', ...prompt });
    return editScreen(query, ctx, householdAddScreen(language), 'household_add', memberFields);
  }

  if (parsed.key === 'hh:invite') {
    await clearAwaiting(telegramUserId);
    try {
      const me = await api.getMe();
      if (typeof me?.username !== 'string') throw new Error('Missing bot username');
      const issued = await issueDelegatedInvitation({ member, now: new Date() });
      if (!issued.ok) {
        writeLog('invite_failed', { ...memberFields, outcome: 'rejected' });
        return editScreen(query, ctx, { text: translate(language, 'invite_failed', translations) }, 'invite_failed', memberFields);
      }
      const link = buildDeepLink(me.username, issued.token);
      const instruction = await editScreen(query, ctx, inviteScreen(language), 'invite', memberFields);
      const invite = await sendScreenMessage(
        query,
        ctx,
        inviteForwardScreen(language, link),
        'invite_forward',
        memberFields,
      );
      return [instruction, invite];
    } catch (error) {
      writeLog('invite_failed', {
        ...memberFields,
        outcome: 'failed',
        error_name: errorName(error),
      });
      return editScreen(query, ctx, { text: translate(language, 'invite_failed', translations) }, 'invite_failed', memberFields);
    }
  }

  if (parsed.key === 'hh:edit') {
    const aliases = await listHouseholdAliases(member.householdId);
    if (parsed.id !== undefined) {
      const alias = aliases.find((candidate) => candidate.id === parsed.id);
      if (!alias) return editHouseholdScreen(query, ctx, member, memberFields);
      await setAwaiting(telegramUserId, {
        state: `hh_edit:${alias.id}`,
        aliasId: alias.id,
        ...prompt,
      });
      return editScreen(query, ctx, householdEditScreen(language, alias.displayLabel), 'household_edit', memberFields);
    }
    return editScreen(query, ctx, householdRenameScreen(language, aliases, member.id), 'household_rename', memberFields);
  }

  if (parsed.key === 'hh:remove') {
    const aliases = await listHouseholdAliases(member.householdId);
    const removable = aliases.filter(canRemoveAlias);
    return editScreen(query, ctx, householdRemoveScreen(language, removable), 'household_remove', memberFields);
  }

  if (parsed.key === 'hh:rm') {
    const result = await deleteAlias({
      householdId: member.householdId,
      aliasId: parsed.id,
    });
    if (result.kind === 'removed') {
      await notifyAliasChange(member, ctx, 'alias_notify_removed', {
        label: result.alias.displayLabel,
      });
    } else {
      writeLog('household_action_rejected', {
        chat_type: 'private',
        language,
        outcome: result.kind === 'member_alias' ? 'member_protected' : 'not_found',
      });
    }
    return editHouseholdScreen(query, ctx, member, memberFields);
  }

  writeLog('callback_unhandled', { ...memberFields, outcome: 'ignored' });
  return ctx?.update ? null : { ignored: true };
}

async function editPickupScreen(query, ctx, member, fields) {
  const info = await getPickupInfo(member.householdId);
  return editScreen(query, ctx, pickupScreen(member.language, info), 'pickup', {
    ...fields,
    language: member.language,
  });
}

async function handlePickupCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields) {
  const auth = await requireMember(telegramUserId);
  if (!auth.ok) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }
  const member = auth.member;

  const language = member.language;
  const memberFields = { ...fields, language };
  const prompt = {
    promptChatId: query.message.chat.id,
    promptMessageId: query.message.message_id,
  };

  if (parsed.key === 'times:open') {
    return editPickupScreen(query, ctx, member, memberFields);
  }
  if (parsed.key === 'times:edit') {
    const info = await getPickupInfo(member.householdId);
    await setAwaiting(telegramUserId, { state: 'times_edit', ...prompt });
    return editScreen(query, ctx, pickupTimesEditScreen(language, info.times), 'pickup_times_edit', memberFields);
  }
  if (parsed.key === 'times:note') {
    const info = await getPickupInfo(member.householdId);
    await setAwaiting(telegramUserId, { state: 'note_edit', ...prompt });
    return editScreen(query, ctx, pickupNoteEditScreen(language, info.note), 'pickup_note_edit', memberFields);
  }
  if (parsed.key === 'times:note:rm') {
    await removePickupNote(member.householdId);
    return editPickupScreen(query, ctx, member, memberFields);
  }

  writeLog('callback_unhandled', { ...memberFields, outcome: 'ignored' });
  return ctx?.update ? null : { ignored: true };
}

async function mineScreenFor(member) {
  const waiting = await listWaitingPackagesForHousehold(member.householdId);
  return mineScreen(member.language, waiting.map((pkg) => ({
    id: pkg.id,
    holderName: pkg.holderName,
    holderFlat: pkg.holderFlat,
    receivedTime: formatReceivedTime(member.language, pkg.createdAt),
    hasPlan: pkg.hasPlan,
  })));
}

async function editMineScreen(query, ctx, member, fields) {
  const screen = await mineScreenFor(member);
  return editScreen(query, ctx, screen, 'mine', {
    ...fields,
    language: member.language,
  });
}

async function resetToReceivedSearch(query, ctx, telegramUserId, member, fields, editPackageId = null) {
  await setAwaiting(telegramUserId, {
    state: 'search',
    promptChatId: query.message.chat.id,
    promptMessageId: query.message.message_id,
    ...(editPackageId === null ? {} : { editPackageId }),
  });
  return editScreen(query, ctx, receivedScreen(member.language), 'received', {
    ...fields,
    language: member.language,
  });
}


async function heldPackagesScreenFor(member, page = 1) {
  const result = await listHeldWaitingPackages({
    buildingId: member.buildingId,
    householdId: member.householdId,
    page,
  });
  const items = result.items.map((row) => ({
    id: row.id,
    recipientLabel: row.recipientLabel,
    receivedTime: formatReceivedTime(member.language, row.createdAt),
  }));
  return heldPackagesScreen(member.language, items, {
    page: result.page,
    hasMore: result.hasMore,
  });
}

async function renderHeldList(query, ctx, member, fields, page = 1) {
  return editScreen(
    query,
    ctx,
    await heldPackagesScreenFor(member, page),
    'package_held',
    { ...fields, language: member.language },
  );
}
async function deliverPackagePlan(query, ctx, member, packageId, fields) {
  try {
    const plan = await getPlanForPackage({
      telegramUserId: member.telegramUserId,
      packageId,
    });
    if (plan.kind !== 'ok') {
      writeLog('package_plan', { ...fields, outcome: plan.kind });
      return { kind: plan.kind };
    }
    if (!ctx?.update) {
      writeLog('package_plan', { ...fields, outcome: 'preview' });
      return { kind: 'preview' };
    }
    const sent = await sendPlanPhoto({
      chatId: member.privateChatId,
      blob: plan.blob,
      fileId: plan.fileId,
      caption: htmlText(member.language, addressLabelFor(member.language, plan.addressLabel)),
      parseMode: HTML_PARSE_MODE,
      replyMarkup: {
        inline_keyboard: [[{
          text: translate(member.language, 'mine_back_button', translations),
          callback_data: 'pkg:planback',
        }]],
      },
    });
    if (sent.ok && sent.cacheFileId && sent.cacheFileId !== plan.fileId) {
      await setPlanFileId({ apartmentId: plan.apartmentId, fileId: sent.cacheFileId });
    }
    if (sent.ok) {
      await deleteMessage(query, ctx, 'package_plan_replace', {
        ...fields,
        language: member.language,
      });
    }
    writeLog('package_plan', {
      ...fields,
      outcome: sent.ok ? sent.via : 'unavailable',
    });
    return { kind: sent.ok ? 'sent' : 'unavailable' };
  } catch (error) {
    writeLog('package_plan', {
      ...fields,
      outcome: 'failed',
      error_name: errorName(error),
    });
    return { kind: 'failed' };
  }
}

async function handlePackageCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields, answer) {
  const auth = await requireMember(telegramUserId);
  if (!auth.ok) {
    if (parsed.key === 'pkg:picked') await answer();
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }
  const member = auth.member;
  const photoMessage = Array.isArray(query.message?.photo) && query.message.photo.length > 0;

  if (parsed.key === 'pkg:new') {
    await clearSearchResults(telegramUserId);
    return resetToReceivedSearch(query, ctx, telegramUserId, member, fields);
  }

  if (parsed.key === 'pkg:home') {
    return editScreen(
      query,
      ctx,
      packagesHubScreen(member.language),
      'package_home',
      { ...fields, language: member.language },
    );
  }

  if (parsed.key === 'pkg:held') {
    return renderHeldList(query, ctx, member, fields, parsed.id ?? 1);
  }

  if (parsed.key === 'pkg:edit') {
    const limit = await checkActionRateLimit('packageManage', member.id);
    if (!limit.allowed) {
      writeLog('package_edit_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: 'rate_limited',
      });
      return renderHeldList(query, ctx, member, fields);
    }
    const held = await getHeldWaitingPackage({
      buildingId: member.buildingId,
      householdId: member.householdId,
      packageId: parsed.id,
    });
    if (!held) {
      writeLog('package_edit_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: 'not_waiting',
      });
      return renderHeldList(query, ctx, member, fields);
    }
    await clearSearchResults(telegramUserId);
    return resetToReceivedSearch(query, ctx, telegramUserId, member, fields, held.id);
  }

  if (parsed.key === 'pkg:cancel') {
    const limit = await checkActionRateLimit('packageManage', member.id);
    if (!limit.allowed) {
      writeLog('package_cancel_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: 'rate_limited',
      });
      return renderHeldList(query, ctx, member, fields);
    }
    const held = await getHeldWaitingPackage({
      buildingId: member.buildingId,
      householdId: member.householdId,
      packageId: parsed.id,
    });
    if (!held) {
      writeLog('package_cancel_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: 'not_waiting',
      });
      return renderHeldList(query, ctx, member, fields);
    }
    return editScreen(
      query,
      ctx,
      cancelPackageConfirmScreen(member.language, held.recipientLabel, held.id),
      'package_cancel_confirm',
      { ...fields, language: member.language },
    );
  }

  if (parsed.key === 'pkg:cancelok') {
    const limit = await checkActionRateLimit('packageManage', member.id);
    if (!limit.allowed) {
      writeLog('package_cancel_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: 'rate_limited',
      });
      return renderHeldList(query, ctx, member, fields);
    }
    const result = await cancelWaitingPackage({
      packageId: parsed.id,
      telegramUserId: member.telegramUserId,
      now: new Date(),
    });
    if (result.kind !== 'cancelled') {
      writeLog('package_cancel_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: result.kind,
      });
      return renderHeldList(query, ctx, member, fields);
    }
    const removal = await removeWaitingPackageNotifications(result.package.id, { ctx });
    if (removal.attempted === 0 || removal.failed > 0) {
      const oldRecipients = await findPackageRecipientMembers(result.package);
      await notifyPackageNoLongerWaiting(oldRecipients, ctx);
    }
    writeLog('package_cancelled', {
      chat_type: 'private',
      language: member.language,
      outcome: 'cancelled',
    });
    return editScreen(
      query,
      ctx,
      holderPackageCancelledScreen(member.language),
      'package_cancelled',
      { ...fields, language: member.language },
    );
  }

  if (parsed.key === 'pkg:reassign') {
    const limit = await checkActionRateLimit('packageManage', member.id);
    if (!limit.allowed) {
      writeLog('package_reassign_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: 'rate_limited',
      });
      return renderHeldList(query, ctx, member, fields);
    }
    const context = await getSearchContext(telegramUserId);
    const editPackageId = context?.editPackageId;
    await clearSearchContext(telegramUserId);
    if (!Number.isSafeInteger(editPackageId)) {
      writeLog('package_reassign_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: 'no_target',
      });
      return renderHeldList(query, ctx, member, fields);
    }
    const result = await reassignWaitingPackage({
      packageId: editPackageId,
      telegramUserId: member.telegramUserId,
      aliasId: parsed.id,
      now: new Date(),
    });
    if (result.kind !== 'reassigned' && result.kind !== 'unchanged') {
      writeLog('package_reassign_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: result.kind,
      });
      return renderHeldList(query, ctx, member, fields);
    }
    if (result.kind === 'reassigned') {
      const removal = await removeWaitingPackageNotifications(result.package.id, { ctx });
      if (removal.attempted === 0 || removal.failed > 0) {
        const oldRecipients = await findPackageRecipientMembers(result.previous);
        await notifyPackageNoLongerWaiting(oldRecipients, ctx);
      }
      const holding = await getHoldingContext({
        buildingId: member.buildingId,
        householdId: member.householdId,
      });
      if (holding) {
        const holdingPickup = await getPickupInfo(holding.household.id);
        let holdingPlan = null;
        try {
          holdingPlan = await getHoldingPlanForHousehold({
            buildingId: member.buildingId,
            householdId: holding.household.id,
          });
        } catch (error) {
          writeLog('package_plan', {
            ...fields,
            language: member.language,
            outcome: 'failed',
            error_name: errorName(error),
          });
        }
        const recipients = result.resolved.member
          ? [result.resolved.member]
          : await findActiveUnpausedMembers(result.resolved.household.id);
        await notifyPackageWaiting({
          members: recipients,
          personName: result.package.recipientLabel,
          holderName: holding.holderName,
          holderFlat: holding.holderFlat,
          holderTimes: holdingPickup.times,
          holderNote: holdingPickup.note,
          packageId: result.package.id,
          plan: holdingPlan,
          ctx,
        });
      }
    }
    writeLog('package_reassigned', {
      chat_type: 'private',
      language: member.language,
      outcome: result.kind,
    });
    return editScreen(
      query,
      ctx,
      recipientUpdatedScreen(member.language),
      'package_reassigned',
      { ...fields, language: member.language },
    );
  }

  if (parsed.key === 'pkg:mine') {
    if (photoMessage) {
      return sendScreenMessage(query, ctx, await mineScreenFor(member), 'mine', {
        ...fields,
        language: member.language,
      });
    }
    return editMineScreen(query, ctx, member, fields);
  }

  if (parsed.key === 'pkg:plan') {
    return deliverPackagePlan(query, ctx, member, parsed.id, {
      ...fields,
      language: member.language,
    });
  }

  if (parsed.key === 'pkg:planback') {
    await deleteMessage(query, ctx, 'package_plan_back', {
      ...fields,
      language: member.language,
    });
    return sendScreenMessage(query, ctx, await mineScreenFor(member), 'mine', {
      ...fields,
      language: member.language,
    });
  }

  if (parsed.key === 'pkg:picked') {
    const fromMine = isMineScreenText(query.message?.text);
    const limit = await checkActionRateLimit('packagePickup', member.id);
    if (!limit.allowed) {
      await answer();
      writeLog('package_pickup_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: 'rate_limited',
      });
      if (fromMine) return editMineScreen(query, ctx, member, fields);
      return ctx?.update ? null : { ignored: true };
    }
    const result = await markPackagePickedUp({
      packageId: parsed.id,
      telegramUserId: member.telegramUserId,
      now: new Date(),
    });
    if (result.kind !== 'picked_up') {
      await answer();
      writeLog('package_pickup_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: result.kind,
      });
      if (fromMine) return editMineScreen(query, ctx, member, fields);
      return ctx?.update ? null : { ignored: true };
    }
    if (result.package) {
      await removeWaitingPackageNotifications(result.package.id, {
        ctx,
        exclude: fromMine ? null : {
          chatId: query.message?.chat?.id,
          messageId: query.message?.message_id,
        },
      });
    }
    if (result.changed) {
      const holders = await findActiveUnpausedMembers(result.package.holdingHouseholdId);
      await notifyPackagePickedUp(holders, result.package.recipientLabel, ctx);
    }
    let details = null;
    if (result.package) {
      try {
        const holding = await getHoldingContext({
          buildingId: result.package.buildingId,
          householdId: result.package.holdingHouseholdId,
        });
        if (holding) {
          details = {
            personName: result.package.recipientLabel,
            holderName: holding.holderName,
            holderFlat: holding.holderFlat,
          };
        }
      } catch (error) {
        writeLog('package_marked_detail', {
          ...fields,
          language: member.language,
          outcome: 'failed',
          error_name: errorName(error),
        });
      }
    }
    const marked = packageMarkedScreen(member.language, details);
    const markedToast = packageMarkedToastText(member.language, details);
    if (fromMine) {
      await answer(markedToast);
      return editMineScreen(query, ctx, member, fields);
    }
    const deleted = await deleteMessage(query, ctx, 'package_marked', {
      ...fields,
      language: member.language,
    });
    await answer(markedToast);
    if (deleted) return deleted;
    if (photoMessage) {
      return editPhotoCaption(query, ctx, marked, 'package_marked_fallback', {
        ...fields,
        language: member.language,
      });
    }
    return editScreen(query, ctx, marked, 'package_marked_fallback', {
      ...fields,
      language: member.language,
    });
  }

  if (parsed.key === 'pkg:for') {
    const limit = await checkActionRateLimit('packageCreate', member.id);
    if (!limit.allowed) {
      writeLog('package_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: 'rate_limited',
      });
      return resetToReceivedSearch(query, ctx, telegramUserId, member, fields);
    }
    const searchContext = await getSearchContext(telegramUserId);
    const searchResults = searchContext?.results ?? [];
    await clearSearchContext(telegramUserId);
    const resolved = await resolveRecipientAlias({
      buildingId: member.buildingId,
      aliasId: parsed.id,
    });
    if (!resolved || resolved.household.id === member.householdId) {
      writeLog('package_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: resolved ? 'self' : 'unavailable',
      });
      return resetToReceivedSearch(query, ctx, telegramUserId, member, fields);
    }

    const holding = await getHoldingContext({
      buildingId: member.buildingId,
      householdId: member.householdId,
    });
    if (!holding) {
      writeLog('package_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: 'holder_unavailable',
      });
      return resetToReceivedSearch(query, ctx, telegramUserId, member, fields);
    }

    const created = await createPackage(member, resolved.alias.id);
    if (!created) {
      writeLog('package_rejected', {
        chat_type: 'private',
        language: member.language,
        outcome: 'unavailable',
      });
      return resetToReceivedSearch(query, ctx, telegramUserId, member, fields);
    }
    const duplicate = searchResults.find((item) => item.id === parsed.id)?.showFlat ?? false;
    const holdingPickup = await getPickupInfo(holding.household.id);
    let holdingPlan = null;
    try {
      holdingPlan = await getHoldingPlanForHousehold({
        buildingId: member.buildingId,
        householdId: holding.household.id,
      });
    } catch (error) {
      writeLog('package_plan', {
        ...fields,
        language: member.language,
        outcome: 'failed',
        error_name: errorName(error),
      });
    }
    const recipients = resolved.member
      ? [resolved.member]
      : await findActiveUnpausedMembers(resolved.household.id);
    await notifyPackageWaiting({
      members: recipients,
      personName: created.recipientLabel,
      holderName: holding.holderName,
      holderFlat: holding.holderFlat,
      holderTimes: holdingPickup.times,
      holderNote: holdingPickup.note,
      packageId: created.id,
      plan: holdingPlan,
      ctx,
    });
    return editScreen(query, ctx, sentScreen(member.language, {
      name: created.recipientLabel,
      flat: duplicate ? resolved.flat : null,
    }), 'package_sent', {
      ...fields,
      language: member.language,
    });
  }

  writeLog('callback_unhandled', { ...fields, outcome: 'ignored' });
  return ctx?.update ? null : { ignored: true };
}

async function handleHistoryCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields) {
  const auth = await requireMember(telegramUserId);
  if (!auth.ok) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }
  const member = auth.member;
  const language = member.language;
  const memberFields = { ...fields, language };

  if (parsed.key === 'hist:open') {
    return editScreen(query, ctx, historyMenuScreen(language), 'history', memberFields);
  }

  const role = parsed.key === 'hist:held' ? 'holder' : 'recipient';
  const page = parsed.id ?? 1;
  const result = await listPackageHistory({
    buildingId: member.buildingId,
    householdId: member.householdId,
    role,
    page,
  });
  const items = result.items.map((row) => (role === 'holder'
    ? {
      recipientLabel: row.recipientLabel,
      pickedUpTime: formatHistoryTime(language, row.pickedUpAt),
    }
    : {
      holderName: row.holderName,
      holderFlat: row.holderFlat,
      pickedUpTime: formatHistoryTime(language, row.pickedUpAt),
    }));
  return editScreen(
    query,
    ctx,
    historyScreen(language, role === 'holder' ? 'held' : 'received', items, {
      page: result.page,
      hasMore: result.hasMore,
    }),
    role === 'holder' ? 'history_held' : 'history_received',
    memberFields,
  );
}

async function handleSupportCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields) {
  const auth = await requireMember(telegramUserId);
  if (!auth.ok) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }
  const member = auth.member;
  const language = member.language;
  const memberFields = { ...fields, language };
  const configured = (await getSupportGroupChatId()) !== null;

  const renderHelp = async (page) => {
    const result = await listSupportThreadsForMember({
      memberId: member.id,
      buildingId: member.buildingId,
      page,
      pageSize: SUPPORT_PAGE_SIZE,
    });
    const requests = result.items.map((thread) => supportRequestItem(language, thread));
    return editScreen(
      query,
      ctx,
      helpScreen(language, {
        configured,
        requests,
        page: result.page,
        hasMore: result.hasMore,
      }),
      page === 1 ? 'help' : 'support_list',
      memberFields,
    );
  };

  if (parsed.key === 'support:open') {
    return await renderHelp(1);
  }
  if (parsed.key === 'support:list') {
    return await renderHelp(parsed.id);
  }
  if (parsed.key === 'support:new') {
    if (!configured) {
      return editScreen(query, ctx, supportUnavailableScreen(language), 'support_unavailable', memberFields);
    }
    await setAwaiting(telegramUserId, { state: 'support_new' });
    return editScreen(query, ctx, supportPromptScreen(language), 'support_prompt', memberFields);
  }

  const thread = await getSupportThread(parsed.id);
  if (!thread || thread.memberId !== member.id || thread.buildingId !== member.buildingId) {
    return editScreen(query, ctx, supportUnavailableScreen(language), 'support_unavailable', memberFields);
  }
  if (parsed.key === 'support:view') {
    const result = await listSupportMessages({
      threadId: thread.id,
      page: parsed.page,
      pageSize: SUPPORT_PAGE_SIZE,
    });
    const messages = result.items.map((message) => supportMessageItem(language, message));
    return editScreen(
      query,
      ctx,
      supportThreadScreen(language, thread, messages, {
        page: parsed.page,
        hasOlder: result.hasOlder,
        configured,
      }),
      'support_thread',
      memberFields,
    );
  }
  if (parsed.key === 'support:reply') {
    if (!configured) {
      return editScreen(query, ctx, supportUnavailableScreen(language), 'support_unavailable', memberFields);
    }
    if (thread.status !== 'open') {
      return editScreen(query, ctx, supportClosedScreen(language), 'support_closed', memberFields);
    }
    await setAwaiting(telegramUserId, {
      state: `support_reply:${thread.id}`,
      threadId: thread.id,
    });
    return editScreen(
      query,
      ctx,
      supportPromptScreen(language, { reply: true }),
      'support_reply_prompt',
      memberFields,
    );
  }
  if (parsed.key === 'support:close') {
    const closed = await closeSupportThread(thread.id, 'resident', new Date());
    if (closed && ctx?.update) await clearSupportGroupTicketKeyboard(thread);
    return editScreen(query, ctx, supportClosedScreen(language), 'support_closed', memberFields);
  }

  writeLog('callback_unhandled', { ...memberFields, outcome: 'ignored' });
  return ctx?.update ? null : { ignored: true };
}

async function handleAccountCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields) {
  const auth = await requireMember(telegramUserId);
  const member = auth.ok ? auth.member : null;

  if (parsed.key === 'acct:delete:confirm') {
    if (!member) {
      return editScreen(query, ctx, accountDeletedScreen(fallbackLanguage), 'account_deleted', {
        ...fields,
        language: fallbackLanguage,
      });
    }
    const language = member.language;
    const result = await deleteMemberAccount({ member, now: new Date() });
    await closeSupportThreadsForMember(member.id, 'account_deleted', new Date());
    await clearAwaiting(telegramUserId);
    await clearPendingInvitation(telegramUserId);
    await clearSearchResults(telegramUserId);
    if (result.householdDeactivated) {
      for (const packageId of result.cancelledPackageIds ?? []) {
        await removeWaitingPackageNotifications(packageId, { ctx });
      }
      await notifyPackageCancelled(result.cancellationNotifyMembers, ctx);
    } else {
      await notifyAliasChange(member, ctx, 'member_left_notify', {});
    }
    return editScreen(query, ctx, accountDeletedScreen(language), 'account_deleted', {
      ...fields,
      language,
    });
  }

  if (!member) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }

  const language = member.language;
  const memberFields = { ...fields, language };
  if (parsed.key === 'acct:open') {
    return editScreen(query, ctx, accountScreen(language, {
      paused: member.notificationsPausedAt !== null,
    }), 'account', memberFields);
  }
  if (parsed.key === 'acct:pause' || parsed.key === 'acct:resume') {
    const shouldPause = parsed.key === 'acct:pause';
    const updated = await setMemberNotificationsPaused(member.id, shouldPause, new Date());
    const paused = updated
      ? updated.notificationsPausedAt !== null
      : member.notificationsPausedAt !== null;
    return editScreen(query, ctx, accountScreen(language, { paused }), 'account', memberFields);
  }
  if (parsed.key === 'acct:delete') {
    return editScreen(query, ctx, accountDeleteConfirmScreen(language), 'account_delete_confirm', memberFields);
  }

  writeLog('callback_unhandled', { ...memberFields, outcome: 'ignored' });
  return ctx?.update ? null : { ignored: true };
}

async function handleLegalCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields) {
  const auth = await requireMember(telegramUserId);
  if (!auth.ok) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }
  const language = auth.member.language;
  const privacyUrl = await getPrivacyPolicyUrl();
  return editScreen(query, ctx, legalScreen(language, privacyUrl), 'legal', {
    ...fields,
    language,
  });
}

async function handleConsent(query, ctx, telegramUserId, fallbackLanguage, fields) {
  const auth = await requireMember(telegramUserId);
  if (auth.ok) return showMemberMenu(query, ctx, auth.member, fallbackLanguage, fields);

  const pending = await getPendingInvitation(telegramUserId);
  if (!pending) {
    return editScreen(query, ctx, invitationInvalidScreen(fallbackLanguage), 'invitation_invalid', {
      ...fields,
      language: fallbackLanguage,
    });
  }

  const language = pending.language ?? fallbackLanguage;
  await recordConsent({
    telegramUserId,
    policyVersion: CONSENT_POLICY_VERSION,
    now: new Date(),
  });
  await setAwaiting(telegramUserId, {
    state: 'name',
    tokenDigest: pending.tokenDigest,
    householdId: pending.householdId,
    buildingId: pending.buildingId,
    apartmentId: pending.apartmentId,
    addressLabel: pending.addressLabel,
    addressLabels: pending.addressLabels,
    language,
  });
  return editScreen(query, ctx, nameScreen(language), 'name', {
    ...fields,
    language,
  });
}

export default async function handleCallbackQuery(query, ctx = {}) {
  const chatType = typeof query?.message?.chat?.type === 'string'
    ? query.message.chat.type
    : 'unknown';
  const fallbackLanguage = resolveLanguage(query?.from?.language_code);
  const fields = { chat_type: chatType, language: fallbackLanguage };
  const parsed = parseCallbackData(query?.data);
  const deferAnswer = parsed?.key === 'pkg:picked';
  let answered = query?.id === undefined;
  const answer = async (text = null) => {
    if (answered) return;
    answered = true;
    await answerCallback(query, ctx, fields, text);
  };
  if (!deferAnswer) await answer();
  if (ctx?.update?.update_id !== undefined && await isDuplicateUpdate(ctx.update.update_id)) {
    await answer();
    writeLog('update_duplicate', { chat_type: chatType, outcome: 'ignored' });
    return null;
  }

  if (chatType !== 'private') {
    if (parsed?.key === 'support:close') {
      await handleSupportGroupCloseCallback(query, parsed, ctx);
      await answer();
      return null;
    }
    await answer();
    writeLog('callback_ignored', { chat_type: chatType, outcome: 'ignored' });
    return null;
  }

  const chatId = query.message.chat.id;
  const messageId = query.message.message_id;
  const telegramUserId = query.from?.id;
  if (!Number.isSafeInteger(chatId)
    || !Number.isSafeInteger(messageId)
    || !Number.isSafeInteger(telegramUserId)) {
    await answer();
    writeLog('callback_ignored', { chat_type: chatType, outcome: 'ignored' });
    return null;
  }

  await clearPendingNotices(telegramUserId, ctx);

  if (!parsed) {
    await answer();
    writeLog('callback_invalid', { ...fields, outcome: 'ignored' });
    return ctx?.update ? null : { ignored: true };
  }

  if (parsed.area === 'adm') {
    return await handleAdminCallback(query, parsed, ctx);
  }

  await clearAdminState(telegramUserId);

  try {
    await clearAwaiting(telegramUserId);

    if (parsed.key === 'consent:yes') {
      return await handleConsent(query, ctx, telegramUserId, fallbackLanguage, fields);
    }
    if (parsed.key === 'onboarding:name:back') {
      return await handleOnboardingNameBack(query, ctx, telegramUserId, fallbackLanguage, fields);
    }
    if (parsed.key === 'onboarding:flat:confirm' || parsed.key === 'menu:main') {
      const auth = await requireMember(telegramUserId);
      return await showMemberMenu(query, ctx, auth.ok ? auth.member : null, fallbackLanguage, fields);
    }
    if (parsed.area === 'hh') {
      return await handleHouseholdCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields);
    }
    if (parsed.area === 'times') {
      return await handlePickupCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields);
    }
    if (parsed.area === 'pkg') {
      return await handlePackageCallback(
        parsed,
        query,
        ctx,
        telegramUserId,
        fallbackLanguage,
        fields,
        answer,
      );
    }
    if (parsed.area === 'hist') {
      return await handleHistoryCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields);
    }
    if (parsed.area === 'acct') {
      return await handleAccountCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields);
    }
    if (parsed.area === 'support') {
      return await handleSupportCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields);
    }
    if (parsed.area === 'legal') {
      return await handleLegalCallback(parsed, query, ctx, telegramUserId, fallbackLanguage, fields);
    }

    await answer();
    writeLog('callback_unhandled', { ...fields, outcome: 'ignored' });
    return ctx?.update ? null : { ignored: true };
  } catch (error) {
    await answer();
    writeLog('callback_failed', {
      ...fields,
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}
