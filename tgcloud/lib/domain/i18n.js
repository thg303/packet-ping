export const DEFAULT_LANGUAGE = 'de';

export const translations = {
  de: {
    welcome: 'Willkommen bei PaketPing!',
    invitation_invalid: 'Dieser Einladungslink ist ungültig oder nicht mehr verfügbar.',
    joined: 'Deine Teilnahme ist bestätigt.',
    language_changed: 'Sprache auf Deutsch geändert.',
    language_options: 'Sprachen: /language de, /language en, /language ru, /language uk, /language tr, /language ar',
  },
  en: {
    welcome: 'Welcome to PaketPing!',
    invitation_invalid: 'This invitation link is invalid or no longer available.',
    joined: 'Your membership is confirmed.',
    language_changed: 'Language changed to English.',
    language_options: 'Languages: /language de, /language en, /language ru, /language uk, /language tr, /language ar',
  },
  ru: {
    welcome: 'Добро пожаловать в PaketPing!',
    invitation_invalid: 'Эта ссылка-приглашение недействительна или больше не доступна.',
    joined: 'Ваше участие подтверждено.',
    language_changed: 'Язык изменён на русский.',
    language_options: 'Языки: /language de, /language en, /language ru, /language uk, /language tr, /language ar',
  },
  uk: {
    welcome: 'Ласкаво просимо до PaketPing!',
    invitation_invalid: 'Це посилання-запрошення недійсне або більше недоступне.',
    joined: 'Вашу участь підтверджено.',
    language_changed: 'Мову змінено на українську.',
    language_options: 'Мови: /language de, /language en, /language ru, /language uk, /language tr, /language ar',
  },
  tr: {
    welcome: "PaketPing'e hoş geldiniz!",
    invitation_invalid: 'Bu davet bağlantısı geçersiz veya artık kullanılamıyor.',
    joined: 'Katılımınız onaylandı.',
    language_changed: 'Dil Türkçe olarak değiştirildi.',
    language_options: 'Diller: /language de, /language en, /language ru, /language uk, /language tr, /language ar',
  },
  ar: {
    welcome: 'مرحبًا بك في PaketPing!',
    invitation_invalid: 'رابط الدعوة هذا غير صالح أو لم يعد متاحًا.',
    joined: 'تم تأكيد عضويتك.',
    language_changed: 'تم تغيير اللغة إلى العربية.',
    language_options: 'اللغات: /language de, /language en, /language ru, /language uk, /language tr, /language ar',
  },
};

function baseLanguageCode(languageCode) {
  if (typeof languageCode !== 'string') return null;
  return languageCode.trim().toLowerCase().replaceAll('_', '-').split('-')[0];
}

export function isSupportedLanguage(languageCode) {
  return typeof languageCode === 'string' && Object.hasOwn(translations, languageCode);
}

export function resolveLanguage(languageCode) {
  const base = baseLanguageCode(languageCode);
  return isSupportedLanguage(base) ? base : DEFAULT_LANGUAGE;
}

export function translate(languageCode, key, table = translations) {
  const language = resolveLanguage(languageCode);
  return table[language]?.[key] ?? table[DEFAULT_LANGUAGE]?.[key] ?? key;
}
