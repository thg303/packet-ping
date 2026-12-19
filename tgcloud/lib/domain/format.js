const LOCALES = {
  de: 'de-DE',
  en: 'en-GB',
  ru: 'ru-RU',
  uk: 'uk-UA',
  tr: 'tr-TR',
  ar: 'ar-EG',
};

export function formatReceivedTime(language, date) {
  const locale = LOCALES[language] ?? LOCALES.de;
  const parts = new Intl.DateTimeFormat(locale, {
    timeZone: 'Europe/Berlin',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    numberingSystem: 'latn',
  }).formatToParts(date);
  const weekday = parts.find((part) => part.type === 'weekday')?.value ?? '';
  const hour = parts.find((part) => part.type === 'hour')?.value.padStart(2, '0') ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value.padStart(2, '0') ?? '00';
  return `${weekday} ${hour}:${minute}`;
}
