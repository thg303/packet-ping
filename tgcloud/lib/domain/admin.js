import { SUPPORTED_LANGUAGES } from './i18n.js';
import { validateOperatorContactInput } from './operator-contact.js';
import { invalidInput } from './operator-error.js';
import { key, text } from './operator-input.js';
import { validateOrganizerInput } from './organizer.js';
import { validatePolicyUrlInput } from './policy-url.js';
import { parseSupportGroupChatIdText } from './support.js';

export function isAdminSender({
  chatType,
  chatId,
  senderId,
  organizerTelegramUserId,
}) {
  return chatType === 'private'
    && Number.isSafeInteger(organizerTelegramUserId)
    && organizerTelegramUserId > 0
    && Number.isSafeInteger(chatId)
    && Number.isSafeInteger(senderId)
    && chatId === organizerTelegramUserId
    && senderId === organizerTelegramUserId;
}

export function parseAdminCommand(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) return null;
  if (message.text.trim() !== '/admin') return null;
  return {
    chatId: message.chat.id,
    telegramUserId: message.from.id,
  };
}

export const SETTING_FIELDS = Object.freeze({
  1: 'organizerContact',
  2: 'privacyPolicyUrl',
  3: 'organizerTelegramUsername',
  4: 'organizerTelegramUserId',
  5: 'supportGroupChatId',
});

const FIELD_PROMPTS = {
  1: 'Send the organizer contact (1 to 200 characters).',
  2: 'Send the HTTPS privacy policy URL (up to 500 characters). Use /cancel to stop.',
  3: 'Send the organizer Telegram username (5 to 32 letters, digits, or underscores).',
  4: 'Send the organizer Telegram user ID as a positive integer.',
  5: 'Send the support group chat ID (negative integer), or 0 to clear.',
};

const ERROR_MESSAGES = {
  INVALID_INPUT: 'That value is not valid. Try again.',
  BUILDING_NOT_FOUND: 'Building not found.',
  APARTMENT_NOT_FOUND: 'Apartment not found.',
  APARTMENT_NOT_ACTIVE: 'Apartment is not active.',
  APARTMENT_INACTIVE: 'Apartment is not active.',
  HOUSEHOLD_NOT_FOUND: 'Household not found.',
  HOUSEHOLD_NOT_ACTIVE: 'Household is not active.',
  ALIAS_NOT_FOUND: 'Alias not found.',
  ALIAS_AMBIGUOUS: 'Alias is ambiguous. Pick it from the alias list.',
  ALIAS_DUPLICATE: 'Alias already exists in this apartment.',
  MEMBER_NOT_FOUND: 'Member not found.',
  MEMBER_REVOKE_RACE: 'Member state changed concurrently. Try again.',
  PROVISIONING_CONFLICT: 'Provisioning conflicts with existing immutable data.',
  PRIVACY_URL_MISSING: 'Privacy URL is not configured. Set it in Settings.',
  ORGANIZER_CONTACT_MISSING: 'Organizer contact is not configured. Set it in Settings.',
  ORGANIZER_USERNAME_MISSING: 'Organizer username is not configured. Set it in Settings.',
  BOT_USERNAME_UNAVAILABLE: 'Bot username is unavailable.',
  PLAN_UNAVAILABLE: 'The plan photo could not be stored. Try again.',
  HOUSEHOLD_LIMIT_REACHED: 'Household limit reached for this apartment or building.',
  INVITATION_RACE: 'Invitation state changed concurrently. Try again.',
  OPERATOR_STORE_FAILED: 'The operation failed. Try again.',
};

export const ADMIN_PICKER_LIMIT = 30;

function button(label, data) {
  return { text: label, callback_data: data };
}

function keyboard(rows) {
  return { inline_keyboard: rows };
}

function backCancel() {
  return [button('Back', 'adm:back'), button('Cancel', 'adm:cancel')];
}

export function adminErrorText(error) {
  const code = typeof error?.code === 'string' ? error.code : 'OPERATOR_STORE_FAILED';
  if (code === 'INVALID_INPUT' && typeof error?.field === 'string') {
    return `That value is not valid (${error.field}). Try again.`;
  }
  return ERROR_MESSAGES[code] ?? ERROR_MESSAGES.OPERATOR_STORE_FAILED;
}

export function adminHomeScreen() {
  return {
    text: 'Admin',
    reply_markup: keyboard([
      [button('Settings', 'adm:settings')],
      [button('Buildings and flats', 'adm:provision')],
      [button('Invitations', 'adm:invite')],
      [button('Floor plans', 'adm:plan')],
      [button('Revoke', 'adm:revoke')],
      [button('Aliases', 'adm:alias')],
      [button('Close', 'adm:close')],
    ]),
  };
}

export function adminSettingsScreen(settings) {
  const username = settings.organizerTelegramUsername
    ? `@${settings.organizerTelegramUsername}`
    : '(not set)';
  return {
    text: [
      'Settings',
      `Privacy URL: ${settings.privacyPolicyUrl ?? '(not set)'}`,
      `Organizer contact: ${settings.organizerContact ?? '(not set)'}`,
      `Organizer username: ${username}`,
      `Organizer user ID: ${settings.organizerTelegramUserId ?? '(not set)'}`,
      `Support group chat ID: ${settings.supportGroupChatId ?? '(not set)'}`,
    ].join('\n'),
    reply_markup: keyboard([
      [button('Organizer contact', 'adm:sfield:1')],
      [button('Privacy URL', 'adm:sfield:2')],
      [button('Organizer username', 'adm:sfield:3')],
      [button('Organizer user ID', 'adm:sfield:4')],
      [button('Support group', 'adm:sfield:5')],
      [button('Back', 'adm:home'), button('Close', 'adm:close')],
    ]),
  };
}

export function adminSettingsPrompt(fieldId) {
  return adminTextPrompt(FIELD_PROMPTS[fieldId] ?? 'Send the value.');
}

export function adminTextPrompt(prompt) {
  return {
    text: prompt,
    reply_markup: keyboard([
      backCancel(),
    ]),
  };
}

export function adminCallbackErrorScreen(error) {
  return {
    text: adminErrorText(error),
    reply_markup: keyboard([
      backCancel(),
    ]),
  };
}

export function adminAliasCreatePrompt(buildingKey, apartmentKey, households) {
  const lines = [`Send the target household ID for ${buildingKey}/${apartmentKey}.`];
  if (households.length === 0) {
    lines.push('This apartment has no households.');
    return adminTextPrompt(lines.join('\n'));
  }
  lines.push('Households:');
  const shown = households.slice(0, ADMIN_PICKER_LIMIT);
  for (const household of shown) {
    lines.push(`- Household ${household.id} (${household.status ?? 'unknown'})`);
  }
  if (households.length > shown.length) {
    lines.push(`Showing ${shown.length} of ${households.length} households.`);
  }
  return adminTextPrompt(lines.join('\n'));
}

export function adminSettingsInput(fieldId, rawText) {
  const id = Number(fieldId);
  if (!Object.hasOwn(SETTING_FIELDS, id)) throw invalidInput('field');
  if (id === 1) return validateOperatorContactInput({ organizerContact: rawText });
  if (id === 2) return validatePolicyUrlInput({ privacyPolicyUrl: rawText });
  if (id === 3) return validateOrganizerInput({ organizerTelegramUsername: rawText });
  if (id === 5) return parseSupportGroupChatIdText(rawText);
  const trimmed = typeof rawText === 'string' ? rawText.trim() : '';
  if (!/^[1-9][0-9]*$/.test(trimmed)) throw invalidInput('organizerTelegramUserId');
  return validateOrganizerInput({ organizerTelegramUserId: Number(trimmed) });
}

export function adminBuildingsScreen(title, buildings) {
  if (buildings.length === 0) {
    return {
      text: `${title}\nNo buildings are configured.`,
      reply_markup: keyboard([[button('Back', 'adm:back'), button('Cancel', 'adm:cancel')]]),
    };
  }
  const shown = buildings.slice(0, ADMIN_PICKER_LIMIT);
  const lines = [title];
  if (buildings.length > shown.length) {
    lines.push(`Showing ${shown.length} of ${buildings.length} buildings.`);
  }
  return {
    text: lines.join('\n'),
    reply_markup: keyboard([
      ...shown.map((building) => [
        button(`${building.buildingKey} (${building.apartments.length} flats)`, `adm:bld:${building.id}`),
      ]),
      [button('Back', 'adm:back'), button('Cancel', 'adm:cancel')],
    ]),
  };
}

export function adminApartmentsScreen(title, building) {
  if (building.apartments.length === 0) {
    return {
      text: `${title}\nThis building has no apartments.`,
      reply_markup: keyboard([[button('Back', 'adm:back'), button('Cancel', 'adm:cancel')]]),
    };
  }
  const shown = building.apartments.slice(0, ADMIN_PICKER_LIMIT);
  const lines = [title];
  if (building.apartments.length > shown.length) {
    lines.push(`Showing ${shown.length} of ${building.apartments.length} apartments.`);
  }
  return {
    text: lines.join('\n'),
    reply_markup: keyboard([
      ...shown.map((apartment) => [
        button(
          `${apartment.apartmentKey} / ${apartment.addressLabel} (${apartment.households.filter((item) => item.status === 'active').length} active households)`,
          `adm:apt:${apartment.id}`,
        ),
      ]),
      [button('Back', 'adm:back'), button('Cancel', 'adm:cancel')],
    ]),
  };
}

export function adminProvisionDraftScreen(draft) {
  const lines = [`Building: ${draft.buildingKey}`];
  for (const apartment of draft.apartments) {
    lines.push(`- ${apartment.key} / floor ${apartment.floor} / ${apartment.addressLabel}`);
  }
  return {
    text: ['Provisioning draft', ...lines].join('\n'),
    reply_markup: keyboard([
      [button('Add another apartment', 'adm:provadd')],
      [button('Review and provision', 'adm:provreview')],
      [button('Back', 'adm:back'), button('Cancel', 'adm:cancel')],
    ]),
  };
}

export function adminProvisionDiscardConfirmScreen(draft) {
  return {
    text: `Discard provisioning draft for ${draft.buildingKey} with ${draft.apartments.length} apartment(s)?`,
    reply_markup: keyboard([
      [button('Discard draft', 'adm:provdiscard')],
      [button('Keep draft', 'adm:provkeep')],
    ]),
  };
}

export function adminProvisionConfirmScreen(draft) {
  return {
    text: `Provision ${draft.buildingKey} with ${draft.apartments.length} apartment(s)?`,
    reply_markup: keyboard([
      [button('Confirm provision', 'adm:provconfirm')],
      [button('Back', 'adm:back'), button('Cancel', 'adm:cancel')],
    ]),
  };
}

export function adminInviteConfirmScreen(draft) {
  return {
    text: [
      'Issue apartment invitations?',
      `Building: ${draft.buildingKey}`,
      `Apartments: ${draft.apartmentKeys.join(', ')}`,
      'Choose Replace to revoke open invitations and issue fresh ones.',
    ].join('\n'),
    reply_markup: keyboard([
      [button('Confirm issue', 'adm:invissue')],
      [button('Replace and issue', 'adm:invreplace')],
      [button('Back', 'adm:back'), button('Cancel', 'adm:cancel')],
    ]),
  };
}

export function adminRevokeConfirmScreen(aliasRow) {
  const detail = aliasRow.memberBacked
    ? `This will revoke the member (Telegram user ID ${aliasRow.telegramUserId ?? 'unknown'}) and remove the alias "${aliasRow.alias}".`
    : `This will remove the non-Telegram alias "${aliasRow.alias}".`;
  return {
    text: [
      'Confirm revocation',
      `Building: ${aliasRow.buildingKey}`,
      `Apartment: ${aliasRow.apartmentKey}`,
      `Household: ${aliasRow.householdId} (${aliasRow.householdStatus ?? 'unknown'})`,
      detail,
    ].join('\n'),
    reply_markup: keyboard([
      [button('Confirm revoke', 'adm:revconfirm')],
      [button('Back', 'adm:back'), button('Cancel', 'adm:cancel')],
    ]),
  };
}

export function adminAliasMenuScreen() {
  return {
    text: 'Aliases',
    reply_markup: keyboard([
      [button('List aliases', 'adm:aliaslist')],
      [button('Create alias', 'adm:aliascreate')],
      [button('Rename alias', 'adm:aliasrename')],
      [button('Delete alias', 'adm:aliasdelete')],
      [button('Back', 'adm:home'), button('Cancel', 'adm:cancel')],
    ]),
  };
}

export function adminAliasDeleteConfirmScreen(aliasRow) {
  const detail = aliasRow.memberBacked
    ? `"${aliasRow.alias}" belongs to a member. Deleting it will revoke that member.`
    : `This will remove the non-Telegram alias "${aliasRow.alias}".`;
  return {
    text: [
      'Confirm alias deletion',
      `Building: ${aliasRow.buildingKey}`,
      `Apartment: ${aliasRow.apartmentKey}`,
      detail,
    ].join('\n'),
    reply_markup: keyboard([
      [button('Confirm delete', 'adm:aliasconfirm')],
      [button('Back', 'adm:back'), button('Cancel', 'adm:cancel')],
    ]),
  };
}

export function adminAliasResultScreen(result) {
  if (result.outcome === 'created') {
    return { text: `Created alias "${result.alias.alias}".`, reply_markup: adminAliasMenuScreen().reply_markup };
  }
  if (result.outcome === 'updated') {
    return { text: `Renamed alias to "${result.alias.alias}".`, reply_markup: adminAliasMenuScreen().reply_markup };
  }
  return {
    text: `Alias operation result: ${result.outcome}.`,
    reply_markup: adminAliasMenuScreen().reply_markup,
  };
}

export function parseBuildingKey(raw) {
  return key(String(raw).trim(), 'buildingKey');
}

export function parseFloor(raw) {
  return text(raw, 32, 'floor');
}

export function parseAddressLabel(raw) {
  return text(raw, 160, 'addressLabel');
}

export function parseAddressLabelsText(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (trimmed === '' || trimmed.toLowerCase() === 'skip' || trimmed === '-') return undefined;
  const labels = {};
  for (const part of trimmed.split(';')) {
    const segment = part.trim();
    if (segment === '') throw invalidInput('addressLabels');
    const separator = segment.indexOf('=');
    if (separator <= 0) throw invalidInput('addressLabels');
    const language = segment.slice(0, separator).trim();
    if (!SUPPORTED_LANGUAGES.includes(language)) throw invalidInput('addressLabels');
    labels[language] = text(segment.slice(separator + 1), 160, `addressLabels.${language}`);
  }
  return labels;
}

export function parseHouseholdId(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!/^[1-9][0-9]*$/.test(trimmed)) throw invalidInput('householdId');
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) throw invalidInput('householdId');
  return value;
}

export function parseAliasName(raw) {
  return text(raw, 50, 'alias');
}

export function adminProvisionOutcomeText(result) {
  return [
    `created ${result.created.buildings} building(s), ${result.created.apartments} flat(s)`,
    `existing ${result.existing.buildings} building(s), ${result.existing.apartments} flat(s)`,
    `updated ${result.updated.apartments} flat(s)`,
  ].join('; ');
}

export function adminInvitationOutcomeText(outcomes) {
  return `Invitation outcomes: ${outcomes.join(', ')}`;
}

export function adminRevokeOutcomeText(result) {
  if (result.outcome === 'revoked_deactivated') {
    return 'Member revoked and the household was deactivated.';
  }
  if (result.outcome === 'revoked') return 'Member revoked.';
  if (result.outcome === 'alias_removed') return 'Alias removed.';
  if (result.outcome === 'already_revoked') return 'Member was already revoked.';
  return `Revocation result: ${result.outcome}.`;
}

export function adminAliasOutcomeText(result) {
  if (result.outcome === 'created') return `Created alias "${result.alias.alias}".`;
  if (result.outcome === 'updated') return `Renamed alias to "${result.alias.alias}".`;
  return `Alias operation result: ${result.outcome}.`;
}

export function adminPlanOutcomeText(outcome) {
  if (outcome === 'stored') return 'Floor plan stored.';
  if (outcome === 'replaced') return 'Floor plan replaced.';
  if (outcome === 'unchanged') return 'Floor plan unchanged.';
  return `Floor plan result: ${outcome}.`;
}
