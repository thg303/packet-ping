import { translate, translations } from './i18n.js';

function button(language, key, callbackData) {
  return { text: translate(language, key, translations), callback_data: callbackData };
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
