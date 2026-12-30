import { api } from 'sdk';

import {
  ADMIN_PICKER_LIMIT,
  adminAliasCreatePrompt,
  adminAliasDeleteConfirmScreen,
  adminAliasMenuScreen,
  adminAliasResultScreen,
  adminApartmentsScreen,
  adminBuildingsScreen,
  adminCallbackErrorScreen,
  adminErrorText,
  adminHomeScreen,
  adminInvitationOutcomeText,
  adminInviteConfirmScreen,
  adminPlanOutcomeText,
  adminProvisionConfirmScreen,
  adminProvisionDiscardConfirmScreen,
  adminProvisionDraftScreen,
  adminProvisionOutcomeText,
  adminRevokeConfirmScreen,
  adminRevokeOutcomeText,
  adminSettingsInput,
  adminSettingsPrompt,
  adminSettingsScreen,
  adminTextPrompt,
  isAdminSender,
  parseAddressLabel,
  parseAddressLabelsText,
  parseAliasName,
  parseBuildingKey,
  parseFloor,
  parseHouseholdId,
} from './domain/admin.js';
import { OperatorError } from './domain/operator-error.js';
import { writeLog } from './log.js';
import { clearAdminState, getAdminState, setAdminState } from './store/adminState.js';
import { deleteProvisioningDraft, getProvisioningDraft, saveProvisioningDraft } from './store/provisioningDrafts.js';
import { getOrganizerTelegramUserId } from './store/operatorSettings.js';
import {
  configureContact,
  configureOrganizer,
  configurePolicyUrl,
  configureSupportGroup,
  readOperatorSettings,
} from './operator/settings.js';
import { provisionFromInput } from './operator/provisioning.js';
import { listAliases, runAliasAction } from './operator/aliases.js';
import { issueInvitations } from './operator/invitations.js';
import { listAdminBuildings } from './operator/overview.js';
import { storePlanFromInput } from './operator/plans.js';
import { revokeMemberFromInput } from './operator/revocation.js';

function errorName(error) {
  return typeof error?.name === 'string' ? error.name : 'Error';
}

async function adminOrganizerId() {
  try {
    return await getOrganizerTelegramUserId();
  } catch {
    return null;
  }
}

async function isOrganizer({ chatType, chatId, senderId }) {
  const organizerTelegramUserId = await adminOrganizerId();
  return isAdminSender({ chatType, chatId, senderId, organizerTelegramUserId });
}

function noticeScreen(screen, notice) {
  return { ...screen, text: `${notice}\n\n${screen.text}` };
}

function findBuilding(buildings, id) {
  return buildings.find((building) => building.id === id) ?? null;
}

function findApartment(building, id) {
  return building?.apartments.find((apartment) => apartment.id === id) ?? null;
}

function findAlias(aliases, id) {
  return aliases.find((row) => row.aliasId === id) ?? null;
}

function inviteApartmentsScreen(building, draft) {
  const selected = new Set(draft.apartmentIds);
  const shown = building.apartments.slice(0, ADMIN_PICKER_LIMIT);
  const lines = [
    `Choose apartments for ${draft.buildingKey}. Selected: ${draft.apartmentKeys.join(', ') || 'none'}`,
  ];
  if (building.apartments.length > shown.length) {
    lines.push(`Showing ${shown.length} of ${building.apartments.length} apartments.`);
  }
  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        ...shown.map((apartment) => [{
          text: `${selected.has(apartment.id) ? '[x]' : '[ ]'} ${apartment.apartmentKey}`,
          callback_data: `adm:apt:${apartment.id}`,
        }]),
        [{ text: 'Done', callback_data: 'adm:invdone' }],
        [{ text: 'Back', callback_data: 'adm:back' }, { text: 'Cancel', callback_data: 'adm:cancel' }],
      ],
    },
  };
}

function aliasListText(aliases) {
  if (aliases.length === 0) return 'No aliases.';
  const shown = aliases.slice(0, ADMIN_PICKER_LIMIT);
  const lines = shown.map((row) => [
    `${row.buildingKey}/${row.apartmentKey}`,
    `household ${row.householdId} (${row.householdStatus ?? 'unknown'})`,
    `${row.alias}${row.memberBacked ? ` [member ${row.telegramUserId ?? 'unknown'}]` : ' [non-Telegram]'}`,
  ].join(' | '));
  if (aliases.length > shown.length) {
    lines.push(`Showing ${shown.length} of ${aliases.length} aliases. Filter by choosing a building and apartment in Create, Rename, or Delete.`);
  }
  return ['Aliases', ...lines].join('\n');
}

function aliasRowsFor(aliases, buildingKey, apartmentKey) {
  return aliases.filter((row) => (
    row.buildingKey === buildingKey && row.apartmentKey === apartmentKey
  ));
}

function aliasPickScreen(title, rows) {
  if (rows.length === 0) {
    return {
      text: `${title}\nNo aliases in this apartment.`,
      reply_markup: {
        inline_keyboard: [[
          { text: 'Back', callback_data: 'adm:back' },
          { text: 'Cancel', callback_data: 'adm:cancel' },
        ]],
      },
    };
  }
  const shown = rows.slice(0, ADMIN_PICKER_LIMIT);
  const lines = [title];
  if (rows.length > shown.length) {
    lines.push(`Showing ${shown.length} of ${rows.length} aliases.`);
  }
  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        ...shown.map((row) => [{
          text: `${row.alias}${row.memberBacked ? ' (member)' : ''}`,
          callback_data: `adm:al:${row.aliasId}`,
        }]),
        [{ text: 'Back', callback_data: 'adm:back' }, { text: 'Cancel', callback_data: 'adm:cancel' }],
      ],
    },
  };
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
  if (!await isOrganizer({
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
  if (!await isOrganizer({
    chatType,
    chatId: command.chatId,
    senderId: command.telegramUserId,
  })) {
    return { handled: false, reply: null };
  }
  const state = await getAdminState(command.telegramUserId);
  if (!state) return { handled: false, reply: null };
  const screen = await cancelAdminFlow(command.telegramUserId);
  const reply = await sendAdminScreen(command.chatId, screen, 'admin_home', ctx);
  return { handled: true, reply };
}

async function loadProvisionDraft(telegramUserId) {
  const state = await getAdminState(telegramUserId);
  if (state?.flow === 'provision' && state.draft?.buildingKey) return state.draft;
  return getProvisioningDraft(telegramUserId);
}

function resumableProvisionDraft(draft) {
  return {
    buildingKey: draft.buildingKey,
    apartments: draft.apartments,
    current: null,
  };
}

async function cancelAdminFlow(telegramUserId) {
  const state = await getAdminState(telegramUserId);
  if (state?.flow === 'provision') {
    if (state.draft?.apartments?.length) {
      await setAdminState(telegramUserId, { ...state, step: 'provision_discard_confirm' });
      return adminProvisionDiscardConfirmScreen(state.draft);
    }
    await deleteProvisioningDraft(telegramUserId);
  }
  await clearAdminState(telegramUserId);
  return adminHomeScreen();
}

async function advanceSettingsText(telegramUserId, chatId, text, state, ctx) {
  const { fieldId } = state.draft;
  const input = adminSettingsInput(fieldId, text);
  if (fieldId === 1) {
    await configureContact(input);
  } else if (fieldId === 2) {
    await configurePolicyUrl(input);
  } else if (fieldId === 5) {
    await configureSupportGroup(input);
  } else {
    await configureOrganizer(input);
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
    await saveProvisioningDraft(telegramUserId, {
      buildingKey: draft.buildingKey,
      apartments: draft.apartments,
    });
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
    await saveProvisioningDraft(telegramUserId, {
      buildingKey: draft.buildingKey,
      apartments: draft.apartments,
    });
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

async function advanceAliasText(telegramUserId, chatId, text, state, ctx) {
  const { draft } = state;
  let nextState = state;
  let screen;
  if (state.step === 'alias_create_household') {
    draft.householdId = parseHouseholdId(text);
    nextState = { ...state, step: 'alias_create_name' };
    screen = adminTextPrompt('Send the new alias (1 to 50 characters).');
  } else if (state.step === 'alias_create_name') {
    draft.alias = parseAliasName(text);
    nextState = { ...state, step: 'alias_confirm' };
    screen = {
      text: `Create alias "${draft.alias}" for household ${draft.householdId} in ${draft.buildingKey}/${draft.apartmentKey}?`,
      reply_markup: {
        inline_keyboard: [
          [{ text: 'Confirm create', callback_data: 'adm:aliasconfirm' }],
          [{ text: 'Back', callback_data: 'adm:back' }, { text: 'Cancel', callback_data: 'adm:cancel' }],
        ],
      },
    };
  } else if (state.step === 'alias_rename_name') {
    draft.newAlias = parseAliasName(text);
    nextState = { ...state, step: 'alias_confirm' };
    screen = {
      text: `Rename "${draft.alias}" to "${draft.newAlias}" in ${draft.buildingKey}/${draft.apartmentKey}?`,
      reply_markup: {
        inline_keyboard: [
          [{ text: 'Confirm rename', callback_data: 'adm:aliasconfirm' }],
          [{ text: 'Back', callback_data: 'adm:back' }, { text: 'Cancel', callback_data: 'adm:cancel' }],
        ],
      },
    };
  } else {
    await clearAdminState(telegramUserId);
    const reply = await sendAdminScreen(chatId, adminHomeScreen(), 'admin_home', ctx);
    return { handled: true, reply };
  }
  await setAdminState(telegramUserId, nextState);
  const reply = await sendAdminScreen(chatId, screen, 'admin_alias', ctx);
  return { handled: true, reply };
}

export async function handleAdminText(message, chatType, ctx) {
  if (chatType !== 'private' || typeof message?.text !== 'string') {
    return { handled: false, reply: null };
  }
  const chatId = message.chat?.id;
  const senderId = message.from?.id;
  if (!await isOrganizer({ chatType, chatId, senderId })) {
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
      return await advanceAliasText(senderId, chatId, message.text, state, ctx);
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
  if (chatType !== 'private') return { handled: false, reply: null };
  const chatId = message.chat?.id;
  const senderId = message.from?.id;
  if (!await isOrganizer({ chatType, chatId, senderId })) {
    return { handled: false, reply: null };
  }
  const state = await getAdminState(senderId);
  if (state?.flow !== 'plan' || state.step !== 'plan_await_photo') {
    return { handled: false, reply: null };
  }
  try {
    const result = await storePlanFromInput({
      buildingKey: state.draft.buildingKey,
      apartmentKey: state.draft.apartmentKey,
      photo: message.photo,
    });
    await clearAdminState(senderId);
    const screen = noticeScreen(adminHomeScreen(), adminPlanOutcomeText(result.outcome));
    const reply = await sendAdminScreen(chatId, screen, 'admin_plan', ctx);
    return { handled: true, reply };
  } catch (error) {
    writeLog('admin_plan_failed', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
    const screen = adminTextPrompt(`${adminErrorText(error)}\n\nSend the photo again.`);
    const reply = await sendAdminScreen(chatId, screen, 'admin_plan', ctx);
    return { handled: true, reply };
  }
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
    if (state.step === 'apt_key' && draft.apartments.length) {
      await setAdminState(senderId, { ...state, step: 'provision_draft', draft: { ...draft, current: null } });
      return editAdminScreen(query, adminProvisionDraftScreen(draft), 'admin_provision', ctx);
    }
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
  if (state.flow === 'invite') {
    const buildings = await listAdminBuildings();
    if (state.step === 'invite_confirm') {
      const building = findBuilding(buildings, state.draft.buildingId);
      await setAdminState(senderId, { ...state, step: 'invite_pick_apartments' });
      return editAdminScreen(query, inviteApartmentsScreen(building, state.draft), 'admin_invite', ctx);
    }
    if (state.step === 'invite_pick_apartments') {
      await setAdminState(senderId, {
        ...state,
        step: 'invite_pick_building',
        draft: { ...state.draft, buildingId: null, buildingKey: null, apartmentIds: [], apartmentKeys: [] },
      });
      return editAdminScreen(query, adminBuildingsScreen('Choose a building for invitations.', buildings), 'admin_invite', ctx);
    }
    await clearAdminState(senderId);
    return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
  }
  if (state.flow === 'plan') {
    const buildings = await listAdminBuildings();
    if (state.step === 'plan_pick_apartment') {
      await setAdminState(senderId, {
        ...state,
        step: 'plan_pick_building',
        draft: { buildingId: null, buildingKey: null },
      });
      return editAdminScreen(query, adminBuildingsScreen('Choose a building for the floor plan.', buildings), 'admin_plan', ctx);
    }
    await clearAdminState(senderId);
    return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
  }
  if (state.flow === 'revoke') {
    const buildings = await listAdminBuildings();
    if (state.step === 'revoke_pick_apartment' || state.step === 'revoke_confirm') {
      await setAdminState(senderId, {
        ...state,
        step: 'revoke_pick_building',
        draft: { buildingId: null, buildingKey: null, apartmentId: null, apartmentKey: null, aliasRow: null },
      });
      return editAdminScreen(query, adminBuildingsScreen('Choose a building for revocation.', buildings), 'admin_revoke', ctx);
    }
    await clearAdminState(senderId);
    return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
  }
  if (state.flow === 'alias') {
    await clearAdminState(senderId);
    return editAdminScreen(query, adminAliasMenuScreen(), 'admin_alias', ctx);
  }
  await clearAdminState(senderId);
  return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
}

export async function handleAdminCallback(query, parsed, ctx) {
  const chatType = query?.message?.chat?.type;
  const chatId = query?.message?.chat?.id;
  const senderId = query?.from?.id;
  if (!await isOrganizer({ chatType, chatId, senderId })) {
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
    if (parsed.key === 'adm:home') {
      await clearAdminState(senderId);
      return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
    }
    if (parsed.key === 'adm:cancel') {
      const screen = await cancelAdminFlow(senderId);
      return editAdminScreen(query, screen, 'admin_home', ctx);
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
      const saved = await getProvisioningDraft(senderId);
      if (saved) {
        const draft = resumableProvisionDraft(saved);
        await setAdminState(senderId, { flow: 'provision', step: 'provision_draft', draft });
        return editAdminScreen(query, adminProvisionDraftScreen(draft), 'admin_provision', ctx);
      }
      await setAdminState(senderId, {
        flow: 'provision',
        step: 'building',
        draft: { buildingKey: null, apartments: [], current: null },
      });
      return editAdminScreen(query, adminTextPrompt('Send the building key.'), 'admin_provision', ctx);
    }
    if (parsed.key === 'adm:provadd') {
      const found = await loadProvisionDraft(senderId);
      if (!found?.buildingKey) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      const draft = resumableProvisionDraft(found);
      await setAdminState(senderId, { flow: 'provision', step: 'apt_key', draft });
      return editAdminScreen(query, adminTextPrompt('Send the apartment key.'), 'admin_provision', ctx);
    }
    if (parsed.key === 'adm:provreview') {
      const found = await loadProvisionDraft(senderId);
      if (!found?.apartments?.length) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      const draft = resumableProvisionDraft(found);
      await setAdminState(senderId, { flow: 'provision', step: 'provision_confirm', draft });
      return editAdminScreen(query, adminProvisionConfirmScreen(draft), 'admin_provision', ctx);
    }
    if (parsed.key === 'adm:provconfirm') {
      const found = await loadProvisionDraft(senderId);
      if (!found?.apartments?.length) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      const result = await provisionFromInput({
        buildingKey: found.buildingKey,
        apartments: found.apartments,
      });
      await deleteProvisioningDraft(senderId);
      await clearAdminState(senderId);
      const screen = noticeScreen(adminHomeScreen(), `Provisioned: ${adminProvisionOutcomeText(result)}.`);
      return editAdminScreen(query, screen, 'admin_provision', ctx);
    }
    if (parsed.key === 'adm:provdiscard') {
      const state = await getAdminState(senderId);
      if (state?.flow !== 'provision' || state?.step !== 'provision_discard_confirm') {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      await deleteProvisioningDraft(senderId);
      await clearAdminState(senderId);
      return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
    }
    if (parsed.key === 'adm:provkeep') {
      const found = await loadProvisionDraft(senderId);
      if (!found?.buildingKey) {
        await clearAdminState(senderId);
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      const draft = resumableProvisionDraft(found);
      await setAdminState(senderId, { flow: 'provision', step: 'provision_draft', draft });
      return editAdminScreen(query, adminProvisionDraftScreen(draft), 'admin_provision', ctx);
    }
    if (parsed.key === 'adm:invite') {
      const buildings = await listAdminBuildings();
      await setAdminState(senderId, {
        flow: 'invite',
        step: 'invite_pick_building',
        draft: {
          buildingId: null,
          buildingKey: null,
          apartmentIds: [],
          apartmentKeys: [],
          requestId: `adm-${Date.now()}-${senderId}`,
        },
      });
      return editAdminScreen(query, adminBuildingsScreen('Choose a building for invitations.', buildings), 'admin_invite', ctx);
    }
    if (parsed.key === 'adm:plan') {
      const buildings = await listAdminBuildings();
      await setAdminState(senderId, {
        flow: 'plan',
        step: 'plan_pick_building',
        draft: { buildingId: null, buildingKey: null, apartmentId: null, apartmentKey: null },
      });
      return editAdminScreen(query, adminBuildingsScreen('Choose a building for the floor plan.', buildings), 'admin_plan', ctx);
    }
    if (parsed.key === 'adm:revoke') {
      const buildings = await listAdminBuildings();
      await setAdminState(senderId, {
        flow: 'revoke',
        step: 'revoke_pick_building',
        draft: { buildingId: null, buildingKey: null, apartmentId: null, apartmentKey: null, aliasRow: null },
      });
      return editAdminScreen(query, adminBuildingsScreen('Choose a building for revocation.', buildings), 'admin_revoke', ctx);
    }
    if (parsed.key === 'adm:alias') {
      await clearAdminState(senderId);
      return editAdminScreen(query, adminAliasMenuScreen(), 'admin_alias', ctx);
    }
    if (parsed.key === 'adm:aliaslist') {
      const aliases = await listAliases();
      return editAdminScreen(query, {
        text: aliasListText(aliases),
        reply_markup: {
          inline_keyboard: [[
            { text: 'Back', callback_data: 'adm:alias' },
            { text: 'Cancel', callback_data: 'adm:cancel' },
          ]],
        },
      }, 'admin_alias', ctx);
    }
    if (parsed.key === 'adm:aliascreate') {
      const buildings = await listAdminBuildings();
      await setAdminState(senderId, {
        flow: 'alias',
        step: 'alias_pick_building',
        draft: { intent: 'create', buildingId: null, buildingKey: null, apartmentId: null, apartmentKey: null, aliasRow: null },
      });
      return editAdminScreen(query, adminBuildingsScreen('Choose a building for the new alias.', buildings), 'admin_alias', ctx);
    }
    if (parsed.key === 'adm:aliasrename' || parsed.key === 'adm:aliasdelete') {
      const buildings = await listAdminBuildings();
      await setAdminState(senderId, {
        flow: 'alias',
        step: 'alias_pick_building',
        draft: {
          intent: parsed.key === 'adm:aliasrename' ? 'rename' : 'delete',
          buildingId: null,
          buildingKey: null,
          apartmentId: null,
          apartmentKey: null,
          aliasRow: null,
        },
      });
      return editAdminScreen(
        query,
        adminBuildingsScreen(
          parsed.key === 'adm:aliasrename' ? 'Choose a building for the alias to rename.' : 'Choose a building for the alias to delete.',
          buildings,
        ),
        'admin_alias',
        ctx,
      );
    }
    if (parsed.key === 'adm:bld') {
      const state = await getAdminState(senderId);
      const buildings = await listAdminBuildings();
      const building = findBuilding(buildings, parsed.id);
      if (!state || !building) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      if (state.flow === 'invite') {
        const draft = {
          ...state.draft,
          buildingId: building.id,
          buildingKey: building.buildingKey,
          apartmentIds: [],
          apartmentKeys: [],
        };
        await setAdminState(senderId, { ...state, step: 'invite_pick_apartments', draft });
        return editAdminScreen(query, inviteApartmentsScreen(building, draft), 'admin_invite', ctx);
      }
      if (state.flow === 'plan') {
        await setAdminState(senderId, {
          ...state,
          step: 'plan_pick_apartment',
          draft: { ...state.draft, buildingId: building.id, buildingKey: building.buildingKey },
        });
        return editAdminScreen(query, adminApartmentsScreen('Choose an apartment for the floor plan.', building), 'admin_plan', ctx);
      }
      if (state.flow === 'revoke') {
        await setAdminState(senderId, {
          ...state,
          step: 'revoke_pick_apartment',
          draft: { ...state.draft, buildingId: building.id, buildingKey: building.buildingKey },
        });
        return editAdminScreen(query, adminApartmentsScreen('Choose an apartment for revocation.', building), 'admin_revoke', ctx);
      }
      if (state.flow === 'alias') {
        await setAdminState(senderId, {
          ...state,
          step: 'alias_pick_apartment',
          draft: { ...state.draft, buildingId: building.id, buildingKey: building.buildingKey },
        });
        return editAdminScreen(query, adminApartmentsScreen('Choose an apartment for alias management.', building), 'admin_alias', ctx);
      }
      return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
    }
    if (parsed.key === 'adm:apt') {
      const state = await getAdminState(senderId);
      const buildings = await listAdminBuildings();
      const building = findBuilding(buildings, state?.draft?.buildingId);
      const apartment = findApartment(building, parsed.id);
      if (!state || !building || !apartment) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      if (state.flow === 'invite') {
        const has = state.draft.apartmentIds.includes(apartment.id);
        const apartmentIds = has
          ? state.draft.apartmentIds.filter((id) => id !== apartment.id)
          : [...state.draft.apartmentIds, apartment.id];
        const apartmentKeys = building.apartments
          .filter((item) => apartmentIds.includes(item.id))
          .map((item) => item.apartmentKey);
        const draft = { ...state.draft, apartmentIds, apartmentKeys };
        await setAdminState(senderId, { ...state, draft });
        return editAdminScreen(query, inviteApartmentsScreen(building, draft), 'admin_invite', ctx);
      }
      if (state.flow === 'plan') {
        const draft = {
          ...state.draft,
          apartmentId: apartment.id,
          apartmentKey: apartment.apartmentKey,
        };
        await setAdminState(senderId, { ...state, step: 'plan_await_photo', draft });
        return editAdminScreen(query, adminTextPrompt(
          `Send the floor plan photo for ${building.buildingKey}/${apartment.apartmentKey}.`,
        ), 'admin_plan', ctx);
      }
      if (state.flow === 'revoke') {
        const aliases = await listAliases();
        const rows = aliasRowsFor(aliases, building.buildingKey, apartment.apartmentKey);
        const draft = { ...state.draft, apartmentId: apartment.id, apartmentKey: apartment.apartmentKey, aliasRow: null };
        await setAdminState(senderId, { ...state, step: 'revoke_pick_alias', draft });
        return editAdminScreen(query, aliasPickScreen('Choose the alias to revoke.', rows), 'admin_revoke', ctx);
      }
      if (state.flow === 'alias') {
        const draft = { ...state.draft, apartmentId: apartment.id, apartmentKey: apartment.apartmentKey, aliasRow: null };
        if (state.draft.intent === 'create') {
          await setAdminState(senderId, { ...state, step: 'alias_create_household', draft });
          return editAdminScreen(
            query,
            adminAliasCreatePrompt(building.buildingKey, apartment.apartmentKey, apartment.households),
            'admin_alias',
            ctx,
          );
        }
        const aliases = await listAliases();
        const rows = aliasRowsFor(aliases, building.buildingKey, apartment.apartmentKey);
        await setAdminState(senderId, { ...state, step: 'alias_pick_target', draft });
        return editAdminScreen(
          query,
          aliasPickScreen(state.draft.intent === 'rename' ? 'Choose the alias to rename.' : 'Choose the alias to delete.', rows),
          'admin_alias',
          ctx,
        );
      }
      return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
    }
    if (parsed.key === 'adm:invdone') {
      const state = await getAdminState(senderId);
      if (!state?.draft?.apartmentKeys?.length) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      await setAdminState(senderId, { ...state, step: 'invite_confirm' });
      return editAdminScreen(query, adminInviteConfirmScreen(state.draft), 'admin_invite', ctx);
    }
    if (parsed.key === 'adm:invissue' || parsed.key === 'adm:invreplace') {
      const state = await getAdminState(senderId);
      if (!state?.draft?.apartmentKeys?.length) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      let result;
      try {
        result = await issueInvitations({
          buildingKey: state.draft.buildingKey,
          requestId: state.draft.requestId,
          replace: parsed.key === 'adm:invreplace',
          apartmentKeys: state.draft.apartmentKeys,
        });
      } catch (error) {
        for (const printable of error?.printables ?? []) {
          await sendAdminScreen(chatId, { text: printable }, 'admin_printable', ctx);
        }
        throw error;
      }
      await clearAdminState(senderId);
      for (const printable of result.printables) {
        await sendAdminScreen(chatId, { text: printable }, 'admin_printable', ctx);
      }
      const screen = noticeScreen(adminHomeScreen(), adminInvitationOutcomeText(result.outcomes));
      return editAdminScreen(query, screen, 'admin_invite', ctx);
    }
    if (parsed.key === 'adm:al') {
      const state = await getAdminState(senderId);
      const aliases = await listAliases();
      const row = findAlias(aliases, parsed.id);
      if (!state || !row || !state.draft) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      const inScope = row.buildingKey === state.draft.buildingKey
        && row.apartmentKey === state.draft.apartmentKey;
      if (state.flow === 'revoke') {
        if (state.step !== 'revoke_pick_alias' || !inScope) {
          return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
        }
        const draft = { ...state.draft, aliasRow: row };
        await setAdminState(senderId, { ...state, step: 'revoke_confirm', draft });
        return editAdminScreen(query, adminRevokeConfirmScreen(row), 'admin_revoke', ctx);
      }
      if (state.flow === 'alias') {
        if (state.step !== 'alias_pick_target' || !inScope) {
          return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
        }
        if (state.draft.intent === 'rename') {
          const draft = { ...state.draft, aliasRow: row };
          await setAdminState(senderId, { ...state, step: 'alias_rename_name', draft });
          return editAdminScreen(query, adminTextPrompt(`Send the new name for "${row.alias}".`), 'admin_alias', ctx);
        }
        if (state.draft.intent === 'delete') {
          const draft = { ...state.draft, aliasRow: row };
          await setAdminState(senderId, { ...state, step: 'alias_confirm', draft });
          return editAdminScreen(query, adminAliasDeleteConfirmScreen(row), 'admin_alias', ctx);
        }
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
    }
    if (parsed.key === 'adm:revconfirm') {
      const state = await getAdminState(senderId);
      const row = state?.draft?.aliasRow;
      if (state?.flow !== 'revoke' || state?.step !== 'revoke_confirm' || !row) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      const result = await revokeMemberFromInput({
        buildingKey: row.buildingKey,
        apartmentKey: row.apartmentKey,
        alias: row.alias,
        ...(row.memberBacked && row.telegramUserId ? { telegramUserId: row.telegramUserId } : {}),
      });
      await clearAdminState(senderId);
      const screen = noticeScreen(adminHomeScreen(), adminRevokeOutcomeText(result));
      return editAdminScreen(query, screen, 'admin_revoke', ctx);
    }
    if (parsed.key === 'adm:aliasconfirm') {
      const state = await getAdminState(senderId);
      if (state?.flow !== 'alias' || state?.step !== 'alias_confirm' || !state?.draft) {
        return editAdminScreen(query, adminHomeScreen(), 'admin_home', ctx);
      }
      const draft = state.draft;
      let result;
      if (draft.intent === 'create') {
        result = await runAliasAction({
          action: 'create',
          buildingKey: draft.buildingKey,
          apartmentKey: draft.apartmentKey,
          householdId: draft.householdId,
          alias: draft.alias,
        });
      } else if (draft.intent === 'rename') {
        result = await runAliasAction({
          action: 'update',
          buildingKey: draft.buildingKey,
          apartmentKey: draft.apartmentKey,
          alias: draft.aliasRow.alias,
          newAlias: draft.newAlias,
        });
      } else {
        result = await runAliasAction({
          action: 'delete',
          buildingKey: draft.buildingKey,
          apartmentKey: draft.apartmentKey,
          alias: draft.aliasRow.alias,
        });
      }
      await clearAdminState(senderId);
      return editAdminScreen(query, adminAliasResultScreen(result), 'admin_alias', ctx);
    }
    writeLog('admin_callback_unhandled', { chat_type: 'private', outcome: 'ignored' });
    return null;
  } catch (error) {
    writeLog('admin_callback_failed', {
      chat_type: 'private',
      outcome: 'failed',
      error_name: errorName(error),
    });
    if (!(error instanceof OperatorError)) {
      await clearAdminState(senderId).catch(() => {});
      return editAdminScreen(
        query,
        noticeScreen(adminHomeScreen(), adminErrorText(error)),
        'admin_home',
        ctx,
      );
    }
    const state = await getAdminState(senderId).catch(() => null);
    if (!state) {
      return editAdminScreen(
        query,
        noticeScreen(adminHomeScreen(), adminErrorText(error)),
        'admin_home',
        ctx,
      );
    }
    return editAdminScreen(query, adminCallbackErrorScreen(error), 'admin_error', ctx);
  }
}
