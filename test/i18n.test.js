import test from 'node:test';
import assert from 'node:assert/strict';

import {
  escapeHtml,
  htmlText,
  isRtlLanguage,
  isSupportedLanguage,
  isolateMixedDirection,
  rawHtml,
  resolveLanguage,
  translate,
  translateHtml,
  translations,
} from '../tgcloud/lib/domain/i18n.js';

const welcome = {
  de: 'Willkommen bei PaketPing!',
  en: 'Welcome to PaketPing!',
  ru: 'Добро пожаловать в PaketPing!',
  uk: 'Ласкаво просимо до PaketPing!',
  tr: "PaketPing'e hoş geldiniz!",
  ar: 'مرحبًا بك في PaketPing!',
};

test('resolves supported base and regional Telegram language codes', () => {
  for (const language of Object.keys(welcome)) {
    assert.equal(resolveLanguage(language), language);
    assert.equal(resolveLanguage(`${language}-DE`), language);
    assert.equal(resolveLanguage(`${language}_DE`), language);
  }
});

test('falls back to German for absent and unsupported language codes', () => {
  for (const value of [undefined, null, '', 'pt-BR', 'zz', 42]) {
    assert.equal(resolveLanguage(value), 'de');
  }
});

test('ships the welcome string in all six languages', () => {
  for (const [language, expected] of Object.entries(welcome)) {
    assert.equal(translate(language, 'welcome'), expected);
  }
});

test('uses the German value for a missing localized key', () => {
  const table = { de: { welcome: 'Hallo' }, en: {} };
  assert.equal(translate('en', 'welcome', table), 'Hallo');
});

test('ships aligned alias and pickup strings in all six languages', () => {
  const keys = [
    'invitation_invalid',
    'joined',
    'language_changed',
    'language_options',
    'consent_text',
    'consent_privacy_button',
    'consent_agree_button',
    'name_text',
    'name_error_empty',
    'name_error_too_long',
    'name_duplicate',
    'name_retry',
    'search_rate_limited',
    'flat_confirm_heading',
    'flat_confirm_plan_note',
    'flat_confirm_wrong',
    'flat_confirm_wrong_contact',
    'flat_confirm_button',
    'flat_confirm_back_button',
    'main_menu_text',
    'main_menu_text_fallback',
    'main_menu_text_with_flat',
    'main_menu_text_fallback_with_flat',
    'menu_received_button',
    'menu_mine_button',
    'menu_packages_button',
    'packages_hub_text',
    'menu_household_button',
    'menu_pickup_button',
    'menu_account_button',
    'menu_legal_button',
    'menu_history_button',
    'menu_held_button',
    'history_text',
    'history_received_button',
    'history_held_button',
    'history_back_button',
    'history_received_header',
    'history_received_line',
    'history_received_empty',
    'history_held_header',
    'history_held_line',
    'history_held_empty',
    'history_prev_button',
    'history_next_button',
    'held_header',
    'held_line',
    'held_empty',
    'held_edit_button',
    'held_cancel_button',
    'held_back_button',
    'cancel_confirm_text',
    'cancel_confirm_button',
    'holder_cancelled_text',
    'recipient_updated_text',
    'legal_text',
    'legal_privacy_button',
    'legal_terms_button',
    'legal_back_button',
    'fallback_text',
    'fallback_menu_button',
    'household_text',
    'household_alias_you',
    'household_alias_telegram',
    'household_add_button',
    'household_rename_button',
    'household_remove_button',
    'household_back_button',
    'household_add_text',
    'household_cancel_button',
    'household_rename_text',
    'household_edit_text',
    'household_remove_text',
    'household_remove_empty_text',
    'invite_text',
    'invite_forward_text',
    'invite_failed',
    'received_text',
    'received_back_button',
    'results_pick_text',
    'results_no_match_text',
    'results_label_with_flat',
    'results_search_again_button',
    'results_back_button',
    'sent_notified_text',
    'sent_name_with_flat',
    'sent_times_heading',
    'sent_note_heading',
    'package_plan_button',
    'sent_back_button',
    'package_notification_text',
    'package_picked_up_button',
    'package_mine_button',
    'package_marked_text',
    'package_marked_detail_text',
    'mine_header',
    'mine_package_line',
    'mine_plan_button',
    'mine_empty_text',
    'picked_up_from_button',
    'mine_back_button',
    'account_text',
    'account_paused_text',
    'account_pause_button',
    'account_resume_button',
    'account_delete_button',
    'account_back_button',
    'account_delete_confirm_text',
    'account_delete_confirm_button',
    'account_cancel_button',
    'account_deleted_text',
    'member_left_notify',
    'member_joined_notify',
    'member_revoked_notify',
    'package_cancelled_text',
    'package_no_longer_waiting_text',
    'package_picked_up_notify',
    'search_too_short',
    'search_too_long',
    'alias_not_found',
    'alias_notify_added',
    'alias_notify_updated',
    'alias_notify_removed',
    'pickup_header',
    'pickup_times_label',
    'pickup_note_label',
    'pickup_times_unset',
    'pickup_note_unset',
    'pickup_screen_footer',
    'pickup_edit_times_button',
    'pickup_edit_note_button',
    'pickup_remove_note_button',
    'pickup_back_button',
    'pickup_cancel_button',
    'pickup_times_edit_text',
    'pickup_times_current',
    'pickup_note_edit_text',
    'pickup_note_current',
    'pickup_note_example',
    'pickup_note_warning',
    'pickup_times_empty',
    'pickup_note_empty',
    'pickup_too_long',
  ];
  for (const [language, strings] of Object.entries(translations)) {
    for (const key of keys) {
      assert.equal(typeof translate(language, key), 'string', `${language}.${key}`);
      assert.ok(translate(language, key).length > 0, `${language}.${key}`);
      assert.equal(strings[key], translate(language, key));
    }
  }
  for (const strings of Object.values(translations)) {
    assert.ok(strings.main_menu_text.includes('{name}'));
    assert.ok(strings.main_menu_text_with_flat.includes('<b>{name}</b>'));
    assert.ok(strings.main_menu_text_with_flat.includes('<i>{flat}</i>'));
    assert.ok(strings.main_menu_text_fallback_with_flat.includes('<i>{flat}</i>'));
    assert.ok(strings.flat_confirm_wrong_contact.includes('{organizer_contact}'));
    assert.ok(strings.household_text.includes('{aliases}'));
    assert.ok(strings.household_alias_you.includes('{name}'));
    assert.ok(strings.household_alias_telegram.includes('{name}'));
    assert.ok(strings.household_edit_text.includes('{current_name}'));
    assert.ok(strings.pickup_times_current.includes('{times}'));
    assert.ok(strings.pickup_note_current.includes('{note}'));
    assert.ok(strings.results_no_match_text.includes('{query}'));
    assert.ok(strings.results_label_with_flat.includes('{name}'));
    assert.ok(strings.results_label_with_flat.includes('{flat}'));
    assert.ok(strings.sent_name_with_flat.includes('{name}'));
    assert.ok(strings.sent_name_with_flat.includes('{flat}'));
    assert.ok(strings.sent_note_heading.includes('{name}'));
    assert.ok(strings.package_notification_text.includes('{person_name}'));
    assert.ok(strings.package_notification_text.includes('{holder_name}'));
    assert.ok(strings.package_notification_text.includes('{holder_flat}'));
    assert.ok(strings.package_picked_up_notify.includes('{person_name}'));
    assert.ok(strings.package_marked_detail_text.includes('{person_name}'));
    assert.ok(strings.package_marked_detail_text.includes('{holder_name}'));
    assert.ok(strings.package_marked_detail_text.includes('{holder_flat}'));
    assert.ok(strings.mine_package_line.includes('{holder_name}'));
    assert.ok(strings.mine_package_line.includes('{holder_flat}'));
    assert.ok(strings.mine_package_line.includes('{time}'));
    assert.ok(strings.mine_plan_button.includes('{holder_name}'));
    assert.ok(strings.picked_up_from_button.includes('{holder_name}'));
    assert.ok(strings.history_received_line.includes('{holder_name}'));
    assert.ok(strings.history_received_line.includes('{holder_flat}'));
    assert.ok(strings.history_received_line.includes('{time}'));
    assert.ok(strings.history_held_line.includes('{recipient_label}'));
    assert.ok(strings.history_held_line.includes('{time}'));
    assert.ok(strings.held_line.includes('{recipient_label}'));
    assert.ok(strings.held_line.includes('{time}'));
    assert.ok(strings.cancel_confirm_text.includes('{recipient_label}'));
    assert.ok(strings.invite_forward_text.includes('{link}'));
    for (const removed of [
      'visibility_published',
      'visibility_unpublished',
      'alias_published',
      'alias_unpublished',
      'alias_notify_published',
      'alias_notify_unpublished',
      'pickup_unset',
      'pickup_current',
      'pickup_set',
      'pickup_cleared',
      'onboarding',
      'alias_usage',
      'alias_list_empty',
      'alias_list_header',
      'alias_list_item',
      'alias_added',
      'alias_updated',
      'alias_removed',
      'alias_member_protected',
      'alias_invalid',
      'pickup_usage',
      'pickup_times_set',
      'pickup_times_cleared',
      'pickup_note_set',
      'pickup_note_removed',
      'pickup_invalid',
    ]) {
      assert.equal(removed in strings, false, removed);
    }
  }
});

test('ships aligned support history strings in all six languages', () => {
  const keys = [
    'support_requests_heading',
    'support_request_button',
    'support_status_open',
    'support_status_closed',
    'support_thread_heading',
    'support_thread_you',
    'support_thread_support',
    'support_thread_photo',
    'support_thread_empty',
    'support_older_button',
    'support_newer_button',
  ];
  for (const [language, strings] of Object.entries(translations)) {
    for (const key of keys) {
      assert.equal(typeof strings[key], 'string', `${language}.${key}`);
      assert.ok(strings[key].length > 0, `${language}.${key}`);
    }
    assert.ok(strings.support_request_button.includes('{date}'));
    assert.ok(strings.support_request_button.includes('{status}'));
  }
});

test('package notification captions fit within 1024 characters in every language', () => {
  for (const strings of Object.values(translations)) {
    const text = strings.package_notification_text
      .replace('{person_name}', 'x'.repeat(50))
      .replace('{holder_name}', 'x'.repeat(50))
      .replace('{holder_flat}', 'x'.repeat(160))
      + '\n\n' + strings.sent_times_heading + '\n' + 'x'.repeat(200)
      + '\n\n' + strings.sent_note_heading.replace('{name}', 'x'.repeat(50))
      + '\n' + 'x'.repeat(200);
    assert.ok(text.length <= 1024, `caption length ${text.length}`);
  }
});

test('flat confirmation photo captions fit within 1024 characters in every language', () => {
  for (const strings of Object.values(translations)) {
    const text = [
      strings.flat_confirm_heading,
      'x'.repeat(160),
      strings.flat_confirm_plan_note,
      strings.flat_confirm_wrong_contact.replace('{organizer_contact}', 'x'.repeat(200)),
    ].join('\n\n');
    assert.ok(text.length <= 1024, `caption length ${text.length}`);
  }
});

test('ships the same complete key set in all six languages with preserved placeholders and emoji', () => {
  const languages = ['de', 'en', 'ru', 'uk', 'tr', 'ar'];
  assert.deepEqual(Object.keys(translations).sort(), [...languages].sort());
  const keys = Object.keys(translations.en).sort();
  const placeholders = (value) => [...value.matchAll(/\{[A-Za-z0-9_]+\}/g)]
    .map((match) => match[0])
    .sort();
  const emoji = (value) => [...value.matchAll(/\p{Extended_Pictographic}\uFE0F?/gu)]
    .map((match) => match[0])
    .sort();
  for (const language of languages) {
    assert.deepEqual(Object.keys(translations[language]).sort(), keys, `${language} keys`);
    for (const key of keys) {
      const value = translations[language][key];
      assert.equal(typeof value, 'string', `${language}.${key}`);
      assert.ok(value.length > 0, `${language}.${key}`);
      assert.deepEqual(placeholders(value), placeholders(translations.en[key]), `${language}.${key} placeholders`);
      assert.deepEqual(emoji(value), emoji(translations.en[key]), `${language}.${key} emoji`);
    }
  }
});

test('keeps button labels short and single-line across all six languages', () => {
  for (const [language, strings] of Object.entries(translations)) {
    for (const [key, template] of Object.entries(strings)) {
      if (!key.endsWith('_button')) continue;
      assert.equal(template.includes('\n'), false, `${language}.${key}`);
      const label = template.replace(/\{[A-Za-z0-9_]+\}/g, 'X');
      assert.ok([...label].length <= 32, `${language}.${key} is ${[...label].length}`);
    }
  }
});

test('keeps household and pickup labels aligned across all languages', () => {
  for (const [language, strings] of Object.entries(translations)) {
    for (const key of [
      'alias_notify_added',
      'alias_notify_updated',
      'alias_notify_removed',
      'pickup_header',
      'pickup_times_label',
      'pickup_note_label',
      'pickup_times_unset',
      'pickup_note_unset',
    ]) {
      assert.ok(strings[key].length > 0, `${language}.${key}`);
    }
  }
});

test('interpolates named parameters while preserving fallback behavior', () => {
  assert.equal(
    translate('en', 'alias_notify_added', undefined, { label: 'ACME' }),
    'Delivery alias added: ACME.',
  );
  assert.equal(
    translate('de', 'missing_key', { de: {}, en: {} }),
    'missing_key',
  );
});

test('isolates mixed-direction values for Arabic while leaving other languages unchanged', () => {
  assert.equal(isRtlLanguage('ar'), true);
  assert.equal(isRtlLanguage('ar-EG'), true);
  for (const language of ['de', 'en', 'ru', 'uk', 'tr', 'pt-BR', undefined]) {
    assert.equal(isRtlLanguage(language), false);
  }
  assert.equal(isolateMixedDirection('en', 'Ada'), 'Ada');
  assert.equal(isolateMixedDirection('ar', 'Ada'), '\u2068Ada\u2069');
  assert.equal(
    translate('ar', 'main_menu_text', undefined, { name: 'Ada' }),
    'مرحبًا \u2068Ada\u2069! ماذا تريد أن تفعل؟',
  );
  assert.equal(
    translate('ar', 'results_label_with_flat', undefined, { name: 'Müller', flat: '3B' }),
    '\u2068Müller\u2069 · شقة \u20683B\u2069',
  );
  assert.equal(
    translate('en', 'main_menu_text', undefined, { name: 'Ada' }),
    'Hi Ada! What would you like to do?',
  );
});

test('escapes HTML in interpolated values exactly once', () => {
  assert.equal(escapeHtml('<b>Ada & Bo</b>'), '&lt;b&gt;Ada &amp; Bo&lt;/b&gt;');
  assert.equal(escapeHtml('&lt;already&gt;'), '&amp;lt;already&amp;gt;');
  assert.equal(
    translateHtml('en', 'household_alias_you', translations, { name: '<b>Ada & Bo</b>' }),
    '&lt;b&gt;Ada &amp; Bo&lt;/b&gt; (you)',
  );
  assert.equal(
    translateHtml('ar', 'household_alias_you', translations, { name: '<b>Ada</b>' }),
    '\u2068&lt;b&gt;Ada&lt;/b&gt;\u2069 (أنت)',
  );
  assert.equal(htmlText('en', '<tag>'), '&lt;tag&gt;');
  assert.equal(
    translateHtml('en', 'household_text', translations, { aliases: rawHtml('<b>Ada</b>') }),
    '<b>Your household:</b>\n\n<b>Ada</b>\n\n<i>Neighbours can find everyone listed here by name. Every active member receives notifications in their own chat.</i>',
  );
});

test('recognises only supported explicit language codes', () => {
  for (const language of ['de', 'en', 'ru', 'uk', 'tr', 'ar']) {
    assert.equal(isSupportedLanguage(language), true);
  }
  for (const value of [undefined, null, '', 'pt', 'de-DE', 42]) {
    assert.equal(isSupportedLanguage(value), false);
  }
});
