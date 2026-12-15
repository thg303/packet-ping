export const DEFAULT_LANGUAGE = 'de';

export const translations = {
  de: { welcome: 'Willkommen bei PaketPing!' },
  en: { welcome: 'Welcome to PaketPing!' },
  ru: { welcome: 'Добро пожаловать в PaketPing!' },
  uk: { welcome: 'Ласкаво просимо до PaketPing!' },
  tr: { welcome: "PaketPing'e hoş geldiniz!" },
  ar: { welcome: 'مرحبًا بك في PaketPing!' },
};

export function resolveLanguage(languageCode) {
  if (typeof languageCode !== 'string') return DEFAULT_LANGUAGE;
  const base = languageCode.trim().toLowerCase().replaceAll('_', '-').split('-')[0];
  return Object.hasOwn(translations, base) ? base : DEFAULT_LANGUAGE;
}

export function translate(languageCode, key, table = translations) {
  const language = resolveLanguage(languageCode);
  return table[language]?.[key] ?? table[DEFAULT_LANGUAGE]?.[key] ?? key;
}
