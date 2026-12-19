import { formatCallbackData } from './callbacks.js';
import { translate, translations } from './i18n.js';

function button(language, key, callbackData) {
  return { text: translate(language, key, translations), callback_data: callbackData };
}

function householdAliasLabel(language, alias, currentMemberId) {
  if (alias.memberId === currentMemberId) {
    return translate(language, 'household_alias_you', translations, { name: alias.displayLabel });
  }
  return alias.displayLabel;
}

function keyboard(rows) {
  return { inline_keyboard: rows };
}

export function consentScreen(language, privacyUrl) {
  return {
    text: translate(language, 'consent_text', translations),
    reply_markup: keyboard([
      [{ text: translate(language, 'consent_privacy_button', translations), url: privacyUrl }],
      [button(language, 'consent_agree_button', 'consent:yes')],
    ]),
  };
}

export function nameScreen(language) {
  return { text: translate(language, 'name_text', translations) };
}

export function flatConfirmScreen(language, flat) {
  return {
    text: translate(language, 'flat_confirm_text', translations, { flat }),
    reply_markup: keyboard([
      [button(language, 'flat_confirm_button', 'onboarding:flat:confirm')],
    ]),
  };
}

export function mainMenuScreen(language, name) {
  const text = name
    ? translate(language, 'main_menu_text', translations, { name })
    : translate(language, 'main_menu_text_fallback', translations);
  return {
    text,
    reply_markup: keyboard([
      [
        button(language, 'menu_received_button', 'pkg:new'),
        button(language, 'menu_mine_button', 'pkg:mine'),
      ],
      [
        button(language, 'menu_household_button', 'hh:open'),
        button(language, 'menu_pickup_button', 'times:open'),
      ],
      [
        button(language, 'menu_account_button', 'acct:open'),
        button(language, 'menu_legal_button', 'legal:open'),
      ],
    ]),
  };
}

export function fallbackScreen(language) {
  return {
    text: translate(language, 'fallback_text', translations),
    reply_markup: keyboard([
      [button(language, 'fallback_menu_button', 'menu:main')],
    ]),
  };
}

export function invitationInvalidScreen(language) {
  return { text: translate(language, 'invitation_invalid', translations) };
}

export function householdScreen(language, aliases, currentMemberId) {
  const lines = aliases
    .map((alias) => householdAliasLabel(language, alias, currentMemberId))
    .join('\n');
  return {
    text: translate(language, 'household_text', translations, { aliases: lines }),
    reply_markup: keyboard([
      [
        button(language, 'household_add_button', 'hh:add'),
        button(language, 'household_rename_button', 'hh:edit'),
      ],
      [button(language, 'household_remove_button', 'hh:remove')],
      [button(language, 'household_back_button', 'menu:main')],
    ]),
  };
}

export function householdAddScreen(language) {
  return {
    text: translate(language, 'household_add_text', translations),
    reply_markup: keyboard([
      [button(language, 'household_cancel_button', 'hh:open')],
    ]),
  };
}

export function householdRenameScreen(language, aliases, currentMemberId) {
  return {
    text: translate(language, 'household_rename_text', translations),
    reply_markup: keyboard([
      ...aliases.map((alias) => [{
        text: householdAliasLabel(language, alias, currentMemberId),
        callback_data: formatCallbackData('hh:edit', alias.id),
      }]),
      [button(language, 'household_back_button', 'hh:open')],
    ]),
  };
}

export function householdEditScreen(language, currentLabel) {
  return {
    text: translate(language, 'household_edit_text', translations, { current_name: currentLabel }),
    reply_markup: keyboard([
      [button(language, 'household_cancel_button', 'hh:open')],
    ]),
  };
}

export function householdRemoveScreen(language, removableAliases) {
  const textKey = removableAliases.length > 0
    ? 'household_remove_text'
    : 'household_remove_empty_text';
  return {
    text: translate(language, textKey, translations),
    reply_markup: keyboard([
      ...removableAliases.map((alias) => [{
        text: alias.displayLabel,
        callback_data: formatCallbackData('hh:rm', alias.id),
      }]),
      [button(language, 'household_back_button', 'hh:open')],
    ]),
  };
}
