import { api } from 'sdk';

import {
  adminApartmentsScreen,
  adminBuildingsScreen,
  adminErrorText,
  adminHomeScreen,
  adminProvisionConfirmScreen,
  adminProvisionDraftScreen,
  adminProvisionOutcomeText,
  adminSettingsInput,
  adminSettingsPrompt,
  adminSettingsScreen,
  adminTextPrompt,
  isAdminSender,
  parseAddressLabel,
  parseAddressLabelsText,
  parseBuildingKey,
  parseFloor,
} from './domain/admin.js';
import { writeLog } from './log.js';
import { clearAdminState, getAdminState, setAdminState } from './store/adminState.js';
import { getOwnerTelegramUserId } from './store/operatorSettings.js';
import { configureContact, configureOwner, configurePolicyUrl, readOperatorSettings } from './operator/settings.js';
import { provisionFromInput } from './operator/provisioning.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
}

async function adminOwnerId() {
  try {
    return await getOwnerTelegramUserId();
  } catch {
    return null;
  }
}

async function isOwner({ chatType, chatId, senderId }) {
  const ownerTelegramUserId = await adminOwnerId();
  return isAdminSender({ chatType, chatId, senderId, ownerTelegramUserId });
}

function noticeScreen(screen, notice) {
  return { ...screen, text: `${notice}\n\n${screen.text}` };
}

async function sendAdminScreen(chatId, screen, event, ctx) {
  const payload = {
    chat_id: chatId,
    text: screen.text,
    reply_markup: screen.reply_markup ?? { inline_keyboard: [] },
  };
  if (!ctx?.update) {
    writeLog(`${event}_previewed`, { chat_type: 'private', outcome: 'preview' });
    return payload;
  }
  try {
    await api.sendMessage(payload);
    writeLog(`${event}_sent`, { chat_type: 'private', outcome: 'sent' });
    return payload;
  } catch (error) {
    writeLog(`${event}_failed`, {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}

async function editAdminScreen(query, screen, event, ctx) {
  const payload = {
    chat_id: query.message.chat.id,
    message_id: query.message.message_id,
    text: screen.text,
    reply_markup: screen.reply_markup ?? { inline_keyboard: [] },
  };
  if (!ctx?.update) {
    writeLog(`${event}_previewed`, { chat_type: 'private', outcome: 'preview' });
    return payload;
  }
  try {
    await api.editMessageText(payload);
    writeLog(`${event}_sent`, { chat_type: 'private', outcome: 'edited' });
    return payload;
  } catch (error) {
    writeLog(`${event}_failed`, {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
    return null;
  }
}

export async function handleAdminCommand(adminCommand, chatType, ctx) {
  if (!await isOwner({
    chatType,
    chatId: adminCommand.chatId,
    senderId: adminCommand.telegramUserId,
  })) {
    return { handled: false, reply: null };
  }
  await clearAdminState(adminCommand.telegramUserId);
  const reply = await sendAdminScreen(
    adminCommand.chatId,
    adminHomeScreen(),
    'admin_home',
    ctx,
  );
  return { handled: true, reply };
}

export async function handleAdminCancel(command, chatType, ctx) {
  if (!await isOwner({
    chatType,
    chatId: command.chatId,
    senderId: command.telegramUserId,
  })) {
    return { handled: false, reply: null };
  }
  const state = await getAdminState(command.telegramUserId);
  if (!state) return { handled: false, reply: null };
  await clearAdminState(command.telegramUserId);
  const reply = await sendAdminScreen(command.chatId, adminHomeScreen(), 'admin_home', ctx);
  return { handled: true, reply };
}

async function advanceSettingsText(telegramUserId, chatId, text, state, ctx) {
  const { fieldId } = state.draft;
  const input = adminSettingsInput(fieldId, text);
  if (fieldId === 1) {
    await configureContact(input);
  } else if (fieldId === 2) {
    await configurePolicyUrl(input);
  } else {
    await configureOwner(input);
  }
  await clearAdminState(telegramUserId);
  const screen = noticeScreen(
    adminSettingsScreen(await readOperatorSettings()),
    'Settings saved.',
  );
  const reply = await sendAdminScreen(chatId, screen, 'admin_settings', ctx);
  return { handled: true, reply };
}

async function advanceProvisionText(telegramUserId, chatId, text, state, ctx) {
  const { draft } = state;
  let nextState = state;
  let screen;

  if (state.step === 'building') {
    draft.buildingKey = parseBuildingKey(text);
    nextState = { ...state, step: 'apt_key' };
    screen = adminTextPrompt('Send the apartment key.');
  } else if (state.step === 'apt_key') {
    draft.current = { key: parseBuildingKey(text) };
    nextState = { ...state, step: 'apt_floor' };
    screen = adminTextPrompt('Send the apartment floor (1 to 32 characters).');
  } else if (state.step === 'apt_floor') {
    draft.current.floor = parseFloor(text);
    nextState = { ...state, step: 'apt_label' };
    screen = adminTextPrompt('Send the canonical address label (1 to 160 characters).');
  } else if (state.step === 'apt_label') {
    draft.current.addressLabel = parseAddressLabel(text);
    nextState = { ...state, step: 'apt_labels' };
    screen = adminTextPrompt(
      'Send per-language labels as de=Wohnung 1; en=Flat 1, or send skip.',
    );
  } else if (state.step === 'apt_labels') {
    const labels = parseAddressLabelsText(text);
    if (labels !== undefined) draft.current.addressLabels = labels;
    draft.apartments.push(draft.current);
    draft.current = null;
    nextState = { ...state, step: 'provision_draft' };
    screen = adminProvisionDraftScreen(draft);
  } else {
    await clearAdminState(telegramUserId);
    const reply = await sendAdminScreen(chatId, adminHomeScreen(), 'admin_home', ctx);
    return { handled: true, reply };
  }

  await setAdminState(telegramUserId, nextState);
  const reply = await sendAdminScreen(chatId, screen, 'admin_provision', ctx);
  return { handled: true, reply };
}

export async function handleAdminText(message, chatType, ctx) {
  if (chatType !== 'private' || typeof message?.text !== 'string') {
    return { handled: false, reply: null };
  }
  const chatId = message.chat?.id;
  const senderId = message.from?.id;
  if (!await isOwner({ chatType, chatId, senderId })) {
    return { handled: false, reply: null };
  }
  const state = await getAdminState(senderId);
  if (!state) return { handled: false, reply: null };

  try {
    if (state.flow === 'settings') {
      return await advanceSettingsText(senderId, chatId, message.text, state, ctx);
    }
    if (state.flow === 'provision') {
      return await advanceProvisionText(senderId, chatId, message.text, state, ctx);
    }
    if (state.flow === 'alias') {
      // Added in Task 7.
      return { handled: false, reply: null };
    }
    await clearAdminState(senderId);
    const reply = await sendAdminScreen(chatId, adminHomeScreen(), 'admin_home', ctx);
    return { handled: true, reply };
  } catch (error) {
    writeLog('admin_input_invalid', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
    const prompt = adminTextPrompt(`${adminErrorText(error)}\n\nSend the value again.`);
    const reply = await sendAdminScreen(chatId, prompt, 'admin_input_invalid', ctx);
    return { handled: true, reply };
  }
}

export async function handleAdminPhoto(message, chatType, ctx) {
  // Task 7 replaces this stub with the plan photo flow.
  return { handled: false, reply: null };
}

async function handleAdminBack(query, senderId, state, ctx) {
  if (!state) {
    await clearAdminState(senderId);
    return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
  }
  if (state.flow === 'settings') {
    await clearAdminState(senderId);
    const screen = adminSettingsScreen(await readOperatorSettings());
    return editAdminScreen(query, screen, 'admin_settings', ctx);
  }
  if (state.flow === 'provision') {
    const draft = state.draft;
    const steps = {
      apt_key: {
        step: 'building',
        prompt: 'Send the building key.',
      },
      apt_floor: {
        step: 'apt_key',
        prompt: 'Send the apartment key.',
      },
      apt_label: {
        step: 'apt_floor',
        prompt: 'Send the apartment floor (1 to 32 characters).',
      },
      apt_labels: {
        step: 'apt_label',
        prompt: 'Send the canonical address label (1 to 160 characters).',
      },
      provision_draft: {
        step: 'apt_key',
        prompt: 'Send the apartment key.',
      },
      provision_confirm: {
        step: 'provision_draft',
        screen: adminProvisionDraftScreen(draft),
      },
    };
    const target = steps[state.step];
    if (!target?.screen && state.step === 'apt_key' && !draft.apartments.length) {
      const next = { ...state, step: 'building' };
      await setAdminState(senderId, next);
      return editAdminScreen(query, adminTextPrompt('Send the building key.'), 'admin_provision', ctx);
    }
    if (target?.screen) {
      await setAdminState(senderId, { ...state, step: target.step });
      return editAdminScreen(query, target.screen, 'admin_provision', ctx);
    }
    if (target) {
      await setAdminState(senderId, { ...state, step: target.step });
      return editAdminScreen(query, adminTextPrompt(target.prompt), 'admin_provision', ctx);
    }
    await clearAdminState(senderId);
    return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
  }
  if (state.flow === 'invite' || state.flow === 'plan' || state.flow === 'revoke' || state.flow === 'alias') {
    // Added in Task 7.
    await clearAdminState(senderId);
    return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
  }
  await clearAdminState(senderId);
  return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
}

export async function handleAdminCallback(query, parsed, ctx) {
  const chatType = query?.message?.chat?.type;
  const chatId = query?.message?.chat?.id;
  const senderId = query?.from?.id;
  if (!await isOwner({ chatType, chatId, senderId })) {
    writeLog('admin_callback_ignored', {
      chat_type: chatType ?? 'unknown',
      outcome: 'ignored',
    });
    return null;
  }

  try {
    if (parsed.key === 'adm:close') {
      await clearAdminState(senderId);
      return editAdminScreen(query, { text: 'Admin closed.', reply_markup: { inline_keyboard: [] } }, 'admin_close', ctx);
    }
    if (parsed.key === 'adm:home' || parsed.key === 'adm:cancel') {
      await clearAdminState(senderId);
      return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
    }
    if (parsed.key === 'adm:back') {
      const state = await getAdminState(senderId);
      return handleAdminBack(query, senderId, state, ctx);
    }
    if (parsed.key === 'adm:settings') {
      await setAdminState(senderId, { flow: 'settings', step: 'settings_menu', draft: {} });
      const screen = adminSettingsScreen(await readOperatorSettings());
      return editAdminScreen(query, screen, 'admin_settings', ctx);
    }
    if (parsed.key === 'adm:sfield') {
      await setAdminState(senderId, {
        flow: 'settings',
        step: 'settings_field',
        draft: { fieldId: parsed.id },
      });
      return editAdminScreen(query, adminSettingsPrompt(parsed.id), 'admin_settings', ctx);
    }
    if (parsed.key === 'adm:provision') {
      await setAdminState(senderId, {
        flow: 'provision',
        step: 'building',
        draft: { buildingKey: null, apartments: [], current: null },
      });
      return editAdminScreen(query, adminTextPrompt('Send the building key.'), 'admin_provision', ctx);
    }
    if (parsed.key === 'adm:provadd') {
      const state = await getAdminState(senderId);
      if (!state?.draft?.buildingKey) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      await setAdminState(senderId, { ...state, step: 'apt_key', draft: { ...state.draft, current: null } });
      return editAdminScreen(query, adminTextPrompt('Send the apartment key.'), 'admin_provision', ctx);
    }
    if (parsed.key === 'adm:provreview') {
      const state = await getAdminState(senderId);
      if (!state?.draft?.apartments?.length) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      await setAdminState(senderId, { ...state, step: 'provision_confirm' });
      return editAdminScreen(query, adminProvisionConfirmScreen(state.draft), 'admin_provision', ctx);
    }
    if (parsed.key === 'adm:provconfirm') {
      const state = await getAdminState(senderId);
      if (!state?.draft?.apartments?.length) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      const result = await provisionFromInput({
        buildingKey: state.draft.buildingKey,
        apartments: state.draft.apartments,
      });
      await clearAdminState(senderId);
      const screen = noticeScreen(adminHomeScreen(), `Provisioned: ${adminProvisionOutcomeText(result)}.`);
      return editAdminScreen(query, screen, 'admin_provision', ctx);
    }
    // Added in Task 7: adm:invite, adm:plan, adm:revoke, adm:alias, and their actions.
    writeLog('admin_callback_unhandled', { chat_type: 'private', outcome: 'ignored' });
    return null;
  } catch (error) {
    writeLog('admin_callback_failed', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
    const state = await getAdminState(senderId).catch(() => null);
    if (!state) {
      return editAdminScreen(
        query,
        noticeScreen(adminHomeScreen(), adminErrorText(error)),
        'admin_home',
        ctx,
      );
    }
    const screen = adminTextPrompt(`${adminErrorText(error)}\n\nSend the value again.`);
    return editAdminScreen(query, screen, 'admin_error', ctx);
  }
}
