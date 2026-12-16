import test from 'node:test';
import assert from 'node:assert/strict';

import { isSupportedLanguage, resolveLanguage, translate, translations } from '../tgcloud/lib/domain/i18n.js';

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

test('ships redemption and language strings in all six languages', () => {
  const keys = ['invitation_invalid', 'joined', 'language_changed', 'language_options'];
  for (const [language, strings] of Object.entries(translations)) {
    for (const key of keys) {
      assert.equal(typeof translate(language, key), 'string', `${language}.${key}`);
      assert.ok(translate(language, key).length > 0, `${language}.${key}`);
      assert.equal(strings[key], translate(language, key));
    }
  }
});

test('recognises only supported explicit language codes', () => {
  for (const language of ['de', 'en', 'ru', 'uk', 'tr', 'ar']) {
    assert.equal(isSupportedLanguage(language), true);
  }
  for (const value of [undefined, null, '', 'pt', 'de-DE', 42]) {
    assert.equal(isSupportedLanguage(value), false);
  }
});
